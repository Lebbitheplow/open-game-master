// The marks Spell Thief leaves (Arcane Trickster 17, src/lib/dm/spell-thief.ts)
// and the one reader of the rogue's: "you steal it: for 8 hours you know it
// and can cast it with your spell slots". The mark is a timed condition, so
// the spell is the rogue's while it lasts and no longer; the cast check
// (src/lib/dm/cast-rules.ts spellHeldProblem) and the Hand's spell cards
// (src/lib/battlemap/hand-spell-names.ts) both ask here. Before this the
// theft said the rogue knew the spell and every cast of it was refused.

import { isConditionNamed, isNamed } from "@/lib/srd/feature-names";

// On the rogue, the spell they know for 8 hours; on the caster, the spell it
// cannot cast until then (enemy-casting.ts and casting-answered.ts refuse it).
export const STOLEN_SPELL = "stolen spell";
export const SPELL_STOLEN = "spell stolen";

// The spells a sheet's conditions say it has stolen, as the theft named them:
// the mark is the theft's own, "stolen spell (Burning Hands)", found by its
// whole name and read for its bracket note.
export function stolenSpellsOf(conditions: readonly string[] | undefined): string[] {
  return bracketed(conditions, STOLEN_SPELL);
}

// Whether a creature's conditions say this spell, by any of its names, was
// stolen from it: "the creature can't cast it" until the 8 hours are up.
export function spellWasStolen(conditions: readonly string[] | undefined, names: readonly string[]): boolean {
  return bracketed(conditions, SPELL_STOLEN).some((spell) => isNamed(spell, ...names));
}

function bracketed(conditions: readonly string[] | undefined, mark: string): string[] {
  return (conditions ?? []).filter((entry) => isConditionNamed(entry, mark)).flatMap((entry) => {
    const spell = /\(([^()]*)\)\s*$/.exec(entry)?.[1]?.trim();
    return spell ? [spell] : [];
  });
}
