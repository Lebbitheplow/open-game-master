// The traits of the block a party creature fights as: the form a character
// wears (Wild Shape, Polymorph), or the creature a spell made of a sheet
// (Conjure Animals, Find Steed). SRD 5.1, Wild Shape: "Your game statistics
// are replaced by the statistics of the beast", its traits with them. They
// were read off the character's own features alone, so conjured dire wolves
// and a druid in wolf shape bit beside an ally with one d20 while the same
// wolf on the other side had Pack Tactics.
//
// Pure, for the sheet's own rules (trait-rules.ts) and the Hand's questions
// (bonus-routes.ts) as much as for the engine (src/lib/dm/party-traits.ts).

import { findShapeForm } from "@/lib/srd/beast-forms";

export type BlockWearer = {
  // A view of the sheet may carry only what kind of form it is.
  wildShape?: { form?: string; kind?: string } | null;
  summon?: { form: string; traits?: string } | null;
};

// A summoned creature the table does not list keeps its traits as one line
// of text ("Flyby. Keen Sight: ..."), read sentence by sentence.
const sentences = (text: string | undefined) => (text ?? "").split(/(?<=[.;])\s+/).filter(Boolean);

export function blockTraitLines(sheet: BlockWearer): string[] {
  if (sheet.wildShape) {
    return (sheet.wildShape.form ? findShapeForm(sheet.wildShape.form)?.traitLines : null) ?? [];
  }
  if (!sheet.summon) {
    return [];
  }
  // Both: the table's lines are whole, the record's hold what its spell added.
  return [...(findShapeForm(sheet.summon.form)?.traitLines ?? []), ...sentences(sheet.summon.traits)];
}

export const blockHasTrait = (sheet: BlockWearer, name: RegExp): boolean => blockTraitLines(sheet).some((line) => name.test(line.trim()));
