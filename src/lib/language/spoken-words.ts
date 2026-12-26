import { tableAuthors } from "@/lib/db/homebrew";
import { listSheets } from "@/lib/db/sheets";
import { languagesNamedIn } from "@/lib/homebrew/language-data";
import { hear, heardLine, mayHoldSpoken, openQuote, sealSpoken, shownLine, spillsWords, spokenStream, wordsOf, type SpokenWords } from "@/lib/language/spoken-logic";
import { languagesOnShelves, writtenIn } from "@/lib/language/table-dictionaries";
import { followsLanguage } from "@/lib/language/understands-logic";

// The lines a passage says in one of the table's own languages
// (spoken-logic.ts), sealed with this table's dictionaries and heroes. The
// shelf is read only once a passage has a bracket that could be one.
function sealerFor(campaignId: string) {
  let names: string[] | null = null;
  const written = writtenIn(campaignId);
  const known = new Map<string, string[]>();
  return {
    languageOf: (label: string): string | null => {
      names ??= languagesOnShelves(tableAuthors(campaignId)).map((entry) => entry.name);
      // "Old Attic" is said to be that, not Attic.
      return languagesNamedIn(label, names).sort((a, b) => b.length - a.length)[0] ?? null;
    },
    seal: (language: string, mark: string): SpokenWords => {
      let by = known.get(language);
      if (!by) {
        by = listSheets(campaignId).filter((sheet) => !sheet.isCompanion && followsLanguage(sheet, language)).map((sheet) => sheet.id);
        known.set(language, by);
      }
      return { language, mark, shown: shownLine(language, mark, written(language, wordsOf(mark))), by };
    },
  };
}

// `shown` is the take the table reads, when a message holds several.
export type SealedTakes = { texts: string[]; spoken: SpokenWords[]; shown?: number };

// The takes of a message, sealed. `before` is the message as it stood: a take
// it already held keeps its lines, and a changed one keeps those still in it.
export function sealTakes(campaignId: string, takes: readonly string[], before: SealedTakes = { texts: [], spoken: [] }): SealedTakes {
  if (!before.spoken.length && !takes.some(mayHoldSpoken)) {
    return { texts: [...takes], spoken: [] };
  }
  const { languageOf, seal } = sealerFor(campaignId);
  const linesOf = (take: number) => before.spoken.filter((entry) => (entry.take ?? 0) === take);
  const sealed = takes.map((take, index) => {
    const same = before.texts[index] === take ? index : before.texts.indexOf(take);
    // A changed take began as the one that is shown.
    const from = before.shown ?? 0;
    const result = same >= 0 ? { text: take, spoken: linesOf(same) } : sealSpoken(take, languageOf, seal, linesOf(from), before.texts[from]);
    return { text: result.text, spoken: result.spoken.map((entry) => ({ ...entry, take: index })) };
  });
  return { texts: sealed.map((take) => take.text), spoken: sealed.flatMap((take) => take.spoken) };
}

// A private note as each hero's player reads it: a line in a language that hero
// does not follow is only its sound to them, as it is in the story. No sheet
// is the GM's own copy.
export function noteFor(campaignId: string, note: string): (sheetId: string) => string {
  const { texts, spoken } = sealTakes(campaignId, [note]);
  return (sheetId) => hear(texts[0], spoken.filter((entry) => !sheetId || entry.by.includes(sheetId)).map(heardLine));
}

// What the reader quoted from a narration, for the records it is copied into
// (a bond's memory, which every seat reads): no line's words with it.
export function withOpenQuotes<T extends { quote: string }>(campaignId: string, told: string, claims: readonly T[]): T[] {
  const { spoken } = claims.length ? sealTakes(campaignId, [told]) : { spoken: [] };
  return spoken.length ? claims.map((claim) => ({ ...claim, quote: openQuote(claim.quote, spoken) })) : [...claims];
}

// Whether a model's rewrite of a narration let go of a bracket and tells the
// line in plain prose. `translated`: the words are other words now, so only
// the lines can be counted.
export function lostBrackets(campaignId: string, before: string, after: string, translated = false): boolean {
  const was = sealTakes(campaignId, [before]);
  if (!was.spoken.length) {
    return false;
  }
  const now = sealTakes(campaignId, [after]);
  return translated ? now.spoken.length < was.spoken.length : spillsWords(now.texts[0], was.texts[0], was.spoken);
}

// The narration's stream, its lines sealed as they are written.
export function sealedStream(campaignId: string) {
  const { languageOf, seal } = sealerFor(campaignId);
  return spokenStream(languageOf, seal);
}
