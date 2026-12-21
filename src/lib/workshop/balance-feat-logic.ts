import { featGrantSpec } from "@/lib/srd/feat-grant-text";
import { averageOf } from "@/lib/srd/odds";
import { translate } from "@/lib/messages-logic";
import { barFor, shown, spreadOf, verdictOf, type BalanceAdvice, type BalanceFactor, type Spread } from "@/lib/workshop/balance-stats-logic";
import { actionsWorth, readActions } from "@/lib/workshop/balance-action-logic";
import type { SpellBaselines } from "@/lib/workshop/balance-spell-logic";
import type { FeatureAction } from "@/lib/srd/feature-actions";

// The balance advisor for a workshop feat, in the one unit every feat is
// measured against: the ability score increase a character gives up to
// take it (+2 to one score, or +1 to two). A feat worth about one of those
// is an ordinary feat; one worth two is a feat few tables would allow.
//
// It is read from what the table runs (the ability score and the
// proficiencies its text grants, as the character builder reads them
// (src/lib/srd/feat-grant-text.ts), its standing effects and its limited
// uses from the form), with a lighter weight on the benefits its words name
// that the engine plays by text (advantage, a bonus action, extra damage).
// The comparison set is the content pack's feats, SRD 5.1's own among them
// (src/lib/workshop/balance-baselines.json). Advice only. Pure.

type Data = Record<string, unknown>;
type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);

export type FeatPart = { id: string; worth: number; count: number };

const COUNT_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, a: 1, an: 1 };
const counted = (word: string) => COUNT_WORDS[word.toLowerCase()] ?? (Number(word) || 0);

// "Increase your Strength or Dexterity by 1", "increase one ability score
// of your choice by 2", "your Constitution score increases by 1".
const ASI = /\bincrease (?:your|one) (?:[a-z]+ (?:or [a-z]+ )?)?(?:score |ability score (?:of your choice )?)?by (\d|one|two)\b|\b(?:strength|dexterity|constitution|intelligence|wisdom|charisma) score increases by (\d|one|two)\b/gi;

// The benefits a feat's words name that the table plays by its text: each
// sentence that gives the character something ("you can", "you gain",
// "you have advantage") is about a third of an ability score increase,
// since a feat is usually +1 to a score and two such benefits, or three of
// them. A sentence that only raises a score or grants a proficiency is
// already counted above.
const GRANTS = /\b(?:you (?:can|gain|have|learn|ignore|add|regain|deal|are|may|count|don't|do not|aren't|automatically|take|know|choose|treat|reroll)|you're|gives? you|your [a-z' ]{1,30}(?:increases|is|are|becomes|counts|deals|doesn't|ignores?)|creatures? (?:have|has|can't|cannot)|(?:attacks?|rolls?) against you|(?:it|the attack|that attack) deals)\b/i;
const ALREADY = /\b(?:increase (?:your|one)|score increases by|proficiency (?:with|in)|you learn (?:one|two|three|a|an)? ?(?:language|tool))\b/i;
export const WORDS_WORTH = 0.32;
const WORDS_MAX = 4;

function wordBenefits(desc: string): number {
  return Math.min(
    WORDS_MAX,
    desc
      // A condensed write-up runs several benefits into one sentence ("You
      // ignore loading, being within 5 feet gives you no disadvantage, and
      // when you attack..."): each clause is its own.
      .split(/(?<=[.!?])\s+|\n+|;\s*|,\s+(?:and\s+)?(?=(?:you|when|while|if|being|creatures?|once|attacks?|whenever)\b)/i)
      .filter((clause) => GRANTS.test(clause) && !ALREADY.test(clause)).length,
  );
}

const EFFECT_WORTH: Record<string, (effect: Data) => number> = {
  ac_bonus: (effect) => 0.7 * Number(effect.amount ?? 1),
  ac_unarmored: (effect) => 0.5 * Number(effect.amount ?? 1),
  save_bonus: (effect) => 0.5 * Number(effect.amount ?? 1),
  resistance: (effect) => 0.35 * (Array.isArray(effect.types) ? effect.types.length : 1),
  immunity: (effect) => 0.6 * (Array.isArray(effect.types) ? effect.types.length : 1),
  condition_immunity: (effect) => 0.4 * (Array.isArray(effect.conditions) ? effect.conditions.length : 1),
  speed: (effect) => (effect.mode === "fly" ? 1 : 0.3),
  spell_attack_bonus: (effect) => 0.6 * (Number(effect.amount) || 1),
  spell_dc_bonus: (effect) => 0.6 * Number(effect.amount ?? 1),
  spell_save_advantage: () => 0.8,
  weapon_rider: (effect) => 0.3 * (Number(effect.damage) || 0) + 0.3 * (Number(effect.attack) || 0),
};

function limitedUseWorth(use: Data): number {
  const effect = (use.effect ?? {}) as Data;
  const dice = typeof effect.dice === "string" ? averageOf(effect.dice) : 0;
  const per = effect.kind === "damage" ? 0.2 + dice / 12 : effect.kind === "condition" ? 0.45 : effect.kind && effect.kind !== "none" ? 0.15 + dice / 15 : 0.2;
  const count = Math.max(1, Math.min(3, Number(use.count ?? 1)));
  return per * count * (use.recharge === "short" ? 1.5 : 1);
}

// `spells`: the spell advisor's comparison set, which reads a feature
// action (src/lib/srd/feature-actions.ts) as the spell it plays as; left
// out (the content pack's feats, which hold none), actions weigh nothing.
export function readFeat(data: Data, spells?: SpellBaselines): FeatPart[] {
  const desc = String(data.desc ?? "");
  const parts: FeatPart[] = [];
  const add = (id: string, worth: number, count = 1) => {
    if (worth <= 0) return;
    const held = parts.find((part) => part.id === id);
    if (held) {
      held.worth += worth;
      held.count += count;
    } else parts.push({ id, worth, count });
  };
  for (const match of desc.matchAll(ASI)) add("ability", counted(match[1] ?? match[2] ?? "1") / 2, counted(match[1] ?? match[2] ?? "1"));
  const spec = featGrantSpec(desc);
  add("skills", 0.25 * (spec.skills + spec.fixedSkills.length + spec.any), spec.skills + spec.fixedSkills.length + spec.any);
  add("expertise", 0.35 * (spec.expertise + spec.fixedExpertise.length), spec.expertise + spec.fixedExpertise.length);
  add("tools", 0.12 * (spec.tools + spec.fixedTools.length + spec.languages + spec.fixedLanguages.length), spec.tools + spec.fixedTools.length + spec.languages + spec.fixedLanguages.length);
  add("weapons", Math.min(0.4, 0.08 * (spec.weapons + spec.fixedWeapons.length)), spec.weapons + spec.fixedWeapons.length);
  add("armor", spec.armor.reduce((sum, armor) => sum + (/heavy/i.test(armor) ? 0.5 : /medium/i.test(armor) ? 0.4 : /shield/i.test(armor) ? 0.2 : 0.3), 0), spec.armor.length);
  const taught = spec.taught;
  add("spells", 0.25 * (taught.cantrips + taught.fixedCantrips.length) + 0.3 * Math.max(1, taught.spellLevel) * (taught.spells + taught.fixedSpells.length), taught.cantrips + taught.fixedCantrips.length + taught.spells + taught.fixedSpells.length);
  for (const effect of Array.isArray(data.effects) ? (data.effects as Data[]) : []) {
    const worth = EFFECT_WORTH[String(effect.kind)];
    if (worth) add("effects", worth(effect));
  }
  const uses = data.uses && typeof data.uses === "object" ? [data.uses as Data] : [];
  for (const use of uses) add("uses", limitedUseWorth(use));
  const actions = Array.isArray(data.actions) ? (data.actions as FeatureAction[]) : [];
  if (spells && actions.length) {
    const use = uses[0];
    add("actions", actionsWorth(readActions(actions, spells), use ? { count: Number(use.count ?? 1), short: use.recharge === "short" } : null), actions.length);
  }
  const words = wordBenefits(desc);
  add("words", WORDS_WORTH * words, words);
  return parts.map((part) => ({ ...part, worth: Math.round(part.worth * 100) / 100 }));
}

export const featWorth = (parts: FeatPart[]) => Math.round(parts.reduce((sum, part) => sum + part.worth, 0) * 100) / 100;

// ---- the comparison set ----

export type FeatBaselines = { source: string; worth: Spread; srd: Array<{ name: string; worth: number }> };

export function buildFeatBaselines(rows: Array<{ name: string; data: Data; srd: boolean }>, source: string): FeatBaselines {
  const worths = rows.map((row) => ({ name: row.name, worth: featWorth(readFeat(row.data)), srd: row.srd }));
  return { source, worth: spreadOf(worths.map((entry) => entry.worth)), srd: worths.filter((entry) => entry.srd).map(({ name, worth }) => ({ name, worth })) };
}

// ---- the readout ----

const PART_LABEL = (t: T): Record<string, string> => ({
  ability: t("Ability score increase"),
  skills: t("Skill proficiencies"),
  expertise: t("Expertise"),
  tools: t("Tools and languages"),
  weapons: t("Weapon proficiencies"),
  armor: t("Armour training"),
  spells: t("Spells it teaches"),
  effects: t("Standing effects"),
  uses: t("A limited use"),
  actions: t("Actions it gives"),
  words: t("Other benefits its words grant"),
});

export function adviseFeat(data: Data, baselines: FeatBaselines, t: T = enT, spells?: SpellBaselines): BalanceAdvice {
  const parts = readFeat(data, spells);
  const worth = featWorth(parts);
  const labels = PART_LABEL(t);
  const factors: BalanceFactor[] = parts.map((part) => ({
    id: part.id,
    label: labels[part.id] ?? part.id,
    value: part.count > 1 ? t("{count} of them", { count: part.count }) : t("yes"),
    median: "",
    range: "",
    verdict: "typical",
    push: part.worth,
  }));
  factors.push({
    id: "worth",
    label: t("In ability score increases"),
    value: shown(worth),
    median: baselines.worth.n ? shown(baselines.worth.median) : "",
    range: baselines.worth.n >= 3 ? `${shown(baselines.worth.low)} - ${shown(baselines.worth.high)}` : "",
    verdict: verdictOf(worth, baselines.worth),
    ...(baselines.worth.n >= 3 ? { bar: barFor(worth, baselines.worth) } : {}),
  });
  const srd = baselines.srd.map((entry) => t("{name} is worth {worth}", { name: entry.name, worth: shown(entry.worth) })).join("; ");
  const basis = srd
    ? t("The {count} feats in {source}. Of SRD 5.1's own: {list}.", { count: baselines.worth.n, source: baselines.source, list: srd })
    : t("The {count} feats in {source}.", { count: baselines.worth.n, source: baselines.source });
  const suggestions: string[] = [];
  if (!parts.length) {
    return {
      read: t("Nothing here grants a score, a proficiency, an effect or a use the table weighs, so it reads as worth nothing yet. Give it one, or write what it grants in its text."),
      tone: "unread",
      basis,
      factors,
      suggestions: [t("Most feats grant about one ability score increase's worth: +1 to a score and one benefit, or two or three benefits.")],
    };
  }
  if (worth > 1.6) {
    suggestions.push(t("Take one benefit away, or split it into two feats: most feats are worth about one ability score increase."));
    const top = [...parts].sort((a, b) => b.worth - a.worth)[0];
    suggestions.push(t("The biggest part is {part}, about {worth} of an increase on its own.", { part: labels[top.id] ?? top.id, worth: shown(top.worth) }));
  } else if (worth < 0.45) {
    suggestions.push(t("Add +1 to an ability score, or a second benefit: a character gives up +2 to a score to take it."));
  }
  const tone = worth > 1.6 ? "over" : worth > 1.2 ? "strong" : worth < 0.45 ? "under" : "typical";
  const read =
    worth > 1.6
      ? t("Worth about {count} ability score increases: more than a feat usually gives.", { count: shown(worth) })
      : worth < 0.45
        ? t("Worth less than half an ability score increase: lighter than most feats.")
        : worth > 1.2
          ? t("Worth a little more than one ability score increase: a strong feat.")
          : t("Worth about one ability score increase, as most feats are.");
  return { read, tone, basis, factors, suggestions };
}
