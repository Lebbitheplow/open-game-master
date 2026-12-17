import { applyHalfDragon, DRAGON_COLORS, type DragonColor } from "@/lib/bestiary/half-dragon";
import { lineName } from "@/lib/bestiary/block-sections";
import { addTrait, formatTerms, parseTerms } from "@/lib/bestiary/kit";
import type { MonsterDraft } from "@/lib/bestiary/monster-draft";
import { scaleAttackDamage } from "@/lib/bestiary/scale-dice-logic";
import type { EnemyAttack, EnemyStats } from "@/lib/bestiary/statblock";
import { CREATURE_TYPES, creatureTypeOf, type CreatureType } from "@/lib/bestiary/creature-type";
import { containsPhrase, textKey } from "@/lib/language/text-logic";

// The two adjustments that change what a creature IS rather than how strong
// it is: a theme laid over it, and one damage type played as another. Every
// line a theme adds is one the SRD prints on its own creatures of that kind
// (the zombie's Undead Fortitude, the golems' immunities, the swarms'
// resistances), so the fights already run it. Pure.

export const THEME_IDS = ["undead", "fiend", "celestial", "construct", "swarm", "half-dragon"] as const;
export type ThemeId = (typeof THEME_IDS)[number];
export type Theme = { id: ThemeId; color?: DragonColor };

type ThemeParts = {
  type?: CreatureType;
  immune?: string[];
  resist?: string[];
  conditionImmune?: string[];
  darkvision?: number;
  traits: string[];
  // A swarm bites half as hard at half its hit points or fewer.
  thins?: boolean;
};

const THEMES: Record<Exclude<ThemeId, "half-dragon">, ThemeParts> = {
  undead: {
    type: "undead",
    immune: ["poison"],
    conditionImmune: ["exhaustion", "poisoned"],
    darkvision: 60,
    traits: [
      "Undead Fortitude: If damage reduces the creature to 0 hit points, it must make a Constitution saving throw with a DC of 5 + the damage taken, unless the damage is radiant or from a critical hit. On a success, the creature drops to 1 hit point instead.",
    ],
  },
  fiend: {
    type: "fiend",
    resist: ["cold", "fire", "lightning"],
    immune: ["poison"],
    conditionImmune: ["poisoned"],
    darkvision: 120,
    traits: ["Magic Resistance: The creature has advantage on saving throws against spells and other magical effects."],
  },
  celestial: {
    type: "celestial",
    resist: ["radiant"],
    conditionImmune: ["charmed", "exhaustion", "frightened"],
    darkvision: 120,
    traits: ["Magic Resistance: The creature has advantage on saving throws against spells and other magical effects."],
  },
  construct: {
    type: "construct",
    immune: ["poison", "psychic"],
    conditionImmune: ["charmed", "exhaustion", "frightened", "paralyzed", "petrified", "poisoned"],
    darkvision: 60,
    traits: ["Immutable Form: The creature is immune to any spell or effect that would alter its form."],
  },
  swarm: {
    resist: ["bludgeoning", "piercing", "slashing"],
    conditionImmune: ["charmed", "frightened", "grappled", "paralyzed", "petrified", "prone", "restrained", "stunned"],
    traits: [
      "Swarm: The swarm can occupy another creature's space and vice versa, and it can move through any opening large enough for a Tiny creature. The swarm can't regain hit points or gain temporary hit points.",
    ],
    thins: true,
  },
};

const without = (text: string, terms: string[]) => formatTerms(parseTerms(text).filter((term) => !terms.some((other) => textKey(other) === textKey(term))));

// Which creatures the SRD lets the half-dragon template be laid over.
const HALF_DRAGON_TYPES = ["beast", "humanoid", "giant", "monstrosity"];

// Why a theme changes nothing on this creature, or null when it fits.
export function themeRefused(stats: EnemyStats, theme: ThemeId): boolean {
  return theme === "half-dragon" && !HALF_DRAGON_TYPES.includes(creatureTypeOf(stats));
}

export function applyTheme(draft: MonsterDraft, theme: Theme): MonsterDraft {
  if (theme.id === "half-dragon") {
    const made = applyHalfDragon(draft, theme.color ?? DRAGON_COLORS[0]);
    return "draft" in made ? made.draft : draft;
  }
  const parts = THEMES[theme.id];
  const stats = draft.stats;
  const immune = formatTerms([...parseTerms(stats.immune), ...(parts.immune ?? [])]);
  // A type it is now immune to is no longer one it only resists or fears.
  const resist = without(formatTerms([...parseTerms(stats.resist), ...(parts.resist ?? [])]), parseTerms(immune));
  const senses = parts.darkvision ? { ...(stats.senses ?? {}), darkvision: Math.max(stats.senses?.darkvision ?? 0, parts.darkvision) } : stats.senses;
  const thin = (attack: EnemyAttack): EnemyAttack => {
    if (attack.alternatives?.some((entry) => entry.when === "bloodied")) {
      return attack;
    }
    const half = scaleAttackDamage({ damage: attack.damage, ...(attack.riders?.length ? { riders: attack.riders } : {}) }, 0.5);
    return { ...attack, alternatives: [...(attack.alternatives ?? []), { when: "bloodied", damage: half.damage, type: attack.type, ...(half.riders?.length ? { riders: half.riders } : {}) }] };
  };
  const next: MonsterDraft = {
    ...draft,
    stats: {
      ...stats,
      ...(parts.type && CREATURE_TYPES.includes(parts.type) ? { type: parts.type } : {}),
      immune,
      resist,
      vulnerable: without(stats.vulnerable, [...parseTerms(immune), ...(parts.resist ?? [])]),
      conditionImmune: formatTerms([...parseTerms(stats.conditionImmune), ...(parts.conditionImmune ?? [])]),
      ...(senses ? { senses } : {}),
      ...(parts.thins ? { attacks: stats.attacks.map(thin) } : {}),
    },
  };
  return parts.traits.reduce((current, line) => {
    const name = textKey(lineName(line));
    return current.stats.traits.some((trait) => textKey(lineName(trait)) === name) ? current : addTrait(current, line);
  }, next);
}

// ---- one damage type played as another ----

const WEAPON_TYPES = ["bludgeoning", "piercing", "slashing"];

const typesIn = (type: string | undefined) => (type ?? "").split("/").map((part) => part.trim()).filter(Boolean);

// The damage types the creature deals, the rarest first: a hell hound is
// offered "fire" before the "piercing" of its teeth.
export function dealtTypes(stats: EnemyStats): string[] {
  const found = new Set<string>();
  for (const attack of [...stats.attacks, ...(stats.legendaryAttacks ?? [])]) {
    for (const type of [...typesIn(attack.type), ...(attack.riders ?? []).map((rider) => rider.type), attack.onHit?.damageType ?? ""]) {
      if (type && type !== "untyped") found.add(type);
    }
  }
  for (const ability of stats.specials ?? []) {
    for (const type of typesIn(ability.damageType)) found.add(type);
  }
  const all = [...found];
  return [...all.filter((type) => !WEAPON_TYPES.includes(type)), ...all.filter((type) => WEAPON_TYPES.includes(type))];
}

export function swapDamage(draft: MonsterDraft, from: string, to: string): MonsterDraft {
  if (!from || !to || from === to) {
    return draft;
  }
  const stats = draft.stats;
  const weapon = WEAPON_TYPES.includes(from);
  const typed = (type: string) => [...new Set(typesIn(type).map((part) => (part === from ? to : part)))].join("/");
  const one = (type: string) => (type === from ? to : type);
  // "Fire" in a name and "fire" in a sentence, each in its own case.
  const word = new RegExp(`\\b${from}\\b`, "gi");
  const reword = (line: string) => line.replace(word, (found) => (found[0] === found[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to));
  // "Slashing" is how a claw wounds, not what it is called after.
  const rename = (name: string) => (weapon ? name : reword(name));

  const attack = (row: EnemyAttack): EnemyAttack => ({
    ...row,
    name: rename(row.name),
    type: typed(row.type),
    ...(row.riders ? { riders: row.riders.map((rider) => ({ ...rider, type: one(rider.type) })) } : {}),
    ...(row.onHit?.damageType ? { onHit: { ...row.onHit, damageType: one(row.onHit.damageType) } } : {}),
    ...(row.alternatives
      ? { alternatives: row.alternatives.map((entry) => ({ ...entry, type: typed(entry.type), ...(entry.riders ? { riders: entry.riders.map((rider) => ({ ...rider, type: one(rider.type) })) } : {}) })) }
      : {}),
  });
  const renamed = [...stats.attacks, ...(stats.specials ?? [])].map((row) => row.name).filter((name) => rename(name) !== name);
  // Only the lines that speak of that damage, or of something renamed: a
  // trait about lighting a campfire keeps its fire.
  const speaks = (line: string) => new RegExp(`\\b${from} dam`, "i").test(line) || renamed.some((name) => containsPhrase(line, name));
  const reline = (line: string) => (speaks(line) ? reword(line) : line);
  const relines = (lines: string[] | undefined) => lines?.map(reline);
  // What it shrugs off and what hurts it trade places with the new type, so
  // a frost hound is immune to cold and no longer harmed by it.
  const trade = (text: string) => (weapon ? text : formatTerms(parseTerms(text).map((term) => (textKey(term) === textKey(from) ? to : textKey(term) === textKey(to) ? from : term))));
  const printed = stats.printed;
  const entries = <T extends { name: string; desc: string }>(rows: T[]) => rows.map((row) => (speaks(`${row.name}. ${row.desc}`) ? { ...row, name: rename(row.name), desc: reword(row.desc) } : row));

  return {
    ...draft,
    stats: {
      ...stats,
      attacks: stats.attacks.map(attack),
      ...(stats.legendaryAttacks ? { legendaryAttacks: stats.legendaryAttacks.map(attack) } : {}),
      ...(stats.specials
        ? { specials: stats.specials.map((row) => ({ ...row, name: rename(row.name), ...(row.damageType ? { damageType: typed(row.damageType) } : {}), ...(row.group ? { group: rename(row.group) } : {}), ...(row.partOf ? { partOf: rename(row.partOf) } : {}) })) }
        : {}),
      ...(stats.routines ? { routines: stats.routines.map((steps) => steps.map((step) => ({ ...step, attack: rename(step.attack) }))) } : {}),
      traits: stats.traits.map(reline),
      ...(stats.fullTraits ? { fullTraits: relines(stats.fullTraits) } : {}),
      ...(stats.fullLegendary ? { fullLegendary: relines(stats.fullLegendary) } : {}),
      ...(stats.lairOptions ? { lairOptions: relines(stats.lairOptions) } : {}),
      ...(stats.regeneration && !weapon
        ? { regeneration: { ...stats.regeneration, stoppedBy: stats.regeneration.stoppedBy.map((type) => (type === from ? to : type === to ? from : type)) } }
        : {}),
      ...(printed
        ? {
            printed: {
              ...printed,
              traits: entries(printed.traits),
              actions: entries(printed.actions),
              ...(printed.bonus ? { bonus: entries(printed.bonus) } : {}),
              reactions: entries(printed.reactions),
              legendary: entries(printed.legendary),
            },
          }
        : {}),
      resist: trade(stats.resist),
      immune: trade(stats.immune),
      vulnerable: trade(stats.vulnerable),
    },
  };
}
