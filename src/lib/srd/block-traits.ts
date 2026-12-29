// What a party creature is by the block it stands as: the form a character
// wears (Wild Shape, Polymorph), or the creature a spell made of a sheet
// (Conjure Animals, Find Steed). SRD 5.1, Wild Shape: "Your game statistics
// are replaced by the statistics of the beast", its traits and its size with
// them. They were read off the character alone, so conjured dire wolves and a
// druid in wolf shape bit beside an ally with one d20 while the same wolf on
// the other side had Pack Tactics.
//
// Pure, and read off the sheet's own record: the sheet, the builder and the
// Hand run in the browser, which must not carry the whole bestiary to know a
// trait's name. The engine reads the block's full lines
// (src/lib/dm/party-traits-logic.ts).

export type BlockWearer = {
  // A view of the sheet may carry only what kind of form it is.
  wildShape?: { form?: string; kind?: string; size?: string; traitNames?: string[] } | null;
  summon?: { form: string; size?: string; traits?: string } | null;
};

// A summon's record keeps its traits as one line ("Flyby. Keen Sight: ...
// Also: Magic Resistance; Shielding Wings.", srd-creatures.ts traitLine).
export const traitSentences = (text: string | undefined) => (text ?? "").replace(/\bAlso: /, "").split(/(?<=[.;])\s+/).filter(Boolean);

export function blockHasTrait(sheet: BlockWearer, name: RegExp): boolean {
  const lines = sheet.wildShape ? (sheet.wildShape.traitNames ?? []) : traitSentences(sheet.summon?.traits);
  return lines.some((line) => name.test(line.trim()));
}

// The size of that block, or null for a character in their own body.
export const blockSize = (sheet: BlockWearer): string | null => (sheet.wildShape ? sheet.wildShape.size : sheet.summon?.size) || null;
