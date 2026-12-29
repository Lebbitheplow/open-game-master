// The traits the engine reads off a foe's stat block, asked of a character
// in another form or a summoned creature on its own sheet: each door that
// asks a foe asks here too, so a wolf hunts the same on either side of the
// fight. Pure; a pet's own are party-traits.ts, whose block may be the
// table's workshop monster.

import { keenSensesOf } from "@/lib/bestiary/enemy-numbers";
import { hasTrait, type TraitFlag } from "@/lib/dm/monster-abilities";
import { regenerationOf, type Regeneration } from "@/lib/dm/regeneration-text";
import { findShapeForm } from "@/lib/srd/beast-forms";
import { traitSentences, type BlockWearer } from "@/lib/srd/block-traits";

// The block's traits, each whole as it is printed.
export function blockTraitLines(sheet: BlockWearer): string[] {
  if (sheet.wildShape) {
    return (sheet.wildShape.form ? findShapeForm(sheet.wildShape.form)?.traitLines : null) ?? [];
  }
  // Both: the table's lines are whole, the record's hold what its spell added.
  return sheet.summon ? [...(findShapeForm(sheet.summon.form)?.traitLines ?? []), ...traitSentences(sheet.summon.traits)] : [];
}

export function partyTrait(sheet: BlockWearer, flag: TraitFlag): boolean {
  return hasTrait({ traits: blockTraitLines(sheet) }, flag);
}

export function partyRegeneration(sheet: BlockWearer): Regeneration | null {
  return regenerationOf({ traits: blockTraitLines(sheet) });
}

// The note of a Keen trait on a Perception check, or null when its senses are
// not the one the check relies on. A check that names no sense takes any: a
// creature with a keen nose uses it.
export function keenNote(traits: string[], by: string | undefined): string | null {
  const keen: string[] = keenSensesOf({ traits });
  return keen.length && (!by || keen.includes(by)) ? `Keen ${keen.join(", ")}: advantage on Perception` : null;
}

export const partyKeen = (sheet: BlockWearer, by?: string) => keenNote(blockTraitLines(sheet), by);
