// A spell whose dice follow its target (issue 1539): Toll the Dead rolls
// d8s at a creature at full hit points and d12s at one that has lost any,
// Grave Call the d12s only at one below half, and Rive adds psychic dice
// against a creature that is not native to the plane. The dice a spell rolls
// were read from its row and its text with no target in hand, so every cast
// path rolled the plain ones. The rule is read from the spell's own words, so
// a table's homebrew spell worded the same way follows it too. Pure, no
// database.
import { CREATURE_TYPES, normalizeCreatureType, type CreatureType } from "@/lib/bestiary/creature-type";

// When the other die is rolled: at any lost hit point, or only below half.
export type WoundedAt = "missing" | "half";

// The die the spell's text names, and the one it rolls at a wounded target.
export type WoundedDie = { from: number; to: number; at: WoundedAt };

// Who the dice are rolled at. Temporary hit points are not part of either
// number, so a creature at its maximum behind a ward is not wounded. The
// slug and the block are what an encounter's creature carries; a caller with
// a character gives its type in the same shape.
export type DiceTarget = {
  currentHp: number;
  maxHp: number;
  slug?: string;
  stats?: { type?: string; traits?: string[] };
};

const WOUNDED =
  /\b(?:missing (?:any (?:of its )?)?(?:of its )?hit points|lost any (?:of its )?hit points|below its hit point maximum|is (?:already )?(?:wounded|injured))\b/i;
const BELOW_HALF = /\b(?:below|under|(?:less|fewer) than) half (?:of )?(?:its|their) (?:maximum |total )?hit points?\b/i;
const SWAPS = /\b(?:instead|rather than|(?:increases?|changes?) to|becomes?)\b/i;
const DICE = /(\d+)d(\d+)/g;

// Whether the creature is hurt enough for the swap.
export function woundedEnough(target: DiceTarget | null | undefined, at: WoundedAt): boolean {
  if (!target) {
    return false;
  }
  return at === "half" ? target.currentHp * 2 < target.maxHp : target.currentHp < target.maxHp;
}

// The die swap a spell's text states for a hurt target, or null. Only a swap
// of the same number of dice counts ("1d8 ..., or 1d12 instead if it has
// already lost any hit points"): extra dice against a wounded creature are
// another rule, and this reads none into them.
export function woundedDieOf(desc: string): WoundedDie | null {
  const first = new RegExp(DICE.source).exec(desc);
  if (!first) {
    return null;
  }
  const from = Number(first[2]);
  for (const sentence of sentencesOf(desc)) {
    const at: WoundedAt | null = BELOW_HALF.test(sentence) ? "half" : WOUNDED.test(sentence) ? "missing" : null;
    if (!at || !SWAPS.test(sentence)) {
      continue;
    }
    for (const term of sentence.matchAll(DICE)) {
      const to = Number(term[2]);
      if (term[1] === first[1] && to !== from) {
        return { from, to, at };
      }
    }
  }
  return null;
}

const sentencesOf = (desc: string) => desc.split(/(?<=[.!?])\s+/);

// The dice with the swap made: every die of the spell's own size, at every
// cantrip tier or slot level the dice have grown to.
export function woundedDice(dice: string, swap: Pick<WoundedDie, "from" | "to">): string {
  return dice.replace(new RegExp(`(\\d+)d${swap.from}\\b`, "g"), `$1d${swap.to}`);
}

// ---- more dice against some creatures ----

// The dice a spell adds against the creatures its text names: a fiend or an
// undead (Divine Retribution), one not native to the plane (Rive), a plant or
// a creature made mostly of water (Salt Lash). `type` is the damage type the
// text gives those dice, which may be another than the spell's own.
export type TargetBonus = { dice: string; type: string | null; types: CreatureType[]; water: boolean; foreign: boolean };

// The types whose home is another plane, as Divine Word sends them back to it
// (SRD 5.1).
const FOREIGN: readonly CreatureType[] = ["celestial", "elemental", "fey", "fiend"];
const TYPE_WORDS = CREATURE_TYPES.join("|");

// The bonus a spell's text states, or null. One clause must hold the whole
// rule: the creatures, then "an extra 1d8 radiant damage".
export function targetBonusOf(desc: string): TargetBonus | null {
  for (const clause of sentencesOf(desc).flatMap((sentence) => sentence.split(/;\s+/))) {
    const extra = /\btakes?\s+(?:an?\s+)?(?:extra|additional)\s+(\d+d\d+)(?:\s+([a-z]+))?\s+damage\b/i.exec(clause);
    if (!extra) {
      continue;
    }
    // "such as water elementals" gives examples, not a type of its own.
    const who = clause.slice(0, extra.index).replace(/,\s*(?:such as|like)\b[^,]*(?:,|$)/gi, " ");
    const foreign = /\b(?:isn['’]t|is not|not) native to (?:the|this|your) (?:current )?plane\b/i.test(who);
    const water = /\b(?:made|composed) (?:mostly|entirely|largely) of water\b/i.test(who);
    // "If the attacker is a fiend or undead, it takes", "plants and ... take".
    const named = /\bif (?:the |that )?(?:target|attacker|creature|it) is (?:an? )?(.*)$/i.exec(who)?.[1] ?? (/^\s*(?:an? )?([a-z]+)/i.exec(who)?.[0] ?? "");
    const types = [...named.matchAll(new RegExp(`\\b(${TYPE_WORDS})s?\\b`, "gi"))]
      .map((match) => normalizeCreatureType(match[1]))
      .filter((type): type is CreatureType => type !== null);
    if (foreign || water || types.length) {
      return { dice: extra[1], type: extra[2]?.toLowerCase() ?? null, types, water, foreign };
    }
  }
  return null;
}

// Whether the creature the dice are rolled at is one the bonus is for.
export function bonusApplies(bonus: TargetBonus, target: DiceTarget | null | undefined): boolean {
  const type = normalizeCreatureType(target?.stats?.type);
  if (!type) {
    return false;
  }
  return (
    bonus.types.includes(type) ||
    (bonus.foreign && FOREIGN.includes(type)) ||
    (bonus.water && type === "elemental" && (/(?:^|-)water(?:-|$)/.test(target?.slug ?? "") || Boolean(target?.stats?.traits?.some((line) => /^water form\b/i.test(line)))))
  );
}
