// The spells that help a willing creature and may be cast at an unwilling
// one, with the save it makes. Pure: the Hand offers both sides for them
// (hand-spells.ts), and the cast rolls the save (src/lib/dm/hostile-buffs.ts).

import type { SaveAbility } from "@/lib/bestiary/statblock";
import { textKey } from "@/lib/language/text-logic";
import type { SpellMech } from "@/lib/srd/spell-mech-types";

// The save each such spell's text gives an unwilling target, by the spell's
// rule (a workshop copy runs as its published spell).
const UNWILLING_SAVES: Record<string, SaveAbility> = {
  polymorph: "wis",
  "true polymorph": "wis",
  "enlarge/reduce": "con",
  levitate: "con",
  "resilient sphere": "dex",
};

const BY_KEY = new Map(Object.entries(UNWILLING_SAVES).map(([name, ability]) => [textKey(name), ability]));

// What such a spell does to a creature it is meant to harm, where its card
// carries a choice: the one the card starts on when it is aimed at a foe.
const FOE_CHOICE = new Map([[textKey("enlarge/reduce"), "reduced"]]);

export function unwillingChoiceFor(engine: string): string | null {
  return FOE_CHOICE.get(textKey(engine)) ?? null;
}

export function unwillingSaveFor(engine: string): SaveAbility | null {
  return BY_KEY.get(textKey(engine)) ?? null;
}

// Levitate and Resilient Sphere are written as the save an unwilling creature
// makes ("An unwilling creature that succeeds on a Constitution saving throw
// is unaffected"); a willing one makes none. This is the same spell as a
// willing creature takes it: the effect that save guards against, laid by
// cast_buff with the caster's concentration behind it. Null for every other
// spell, which a friend cannot choose to fail for (Hold Person) or which is
// a buff already (Polymorph).
export function asTakenWillingly(engine: string, mech: SpellMech): SpellMech | null {
  if (mech.resolution !== "save" || !mech.condition?.rounds || !unwillingSaveFor(engine)) {
    return null;
  }
  return { ...mech, resolution: "buff", buff: { condition: mech.condition.name, target: "ally", rounds: mech.condition.rounds } };
}
