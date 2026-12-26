import { tableAuthors } from "@/lib/db/homebrew";
import { listSheets } from "@/lib/db/sheets";
import { languagesNamedIn } from "@/lib/homebrew/language-data";
import { mayHoldSpoken, sealSpoken, shownLine, spokenStream, wordsOf, type SpokenWords } from "@/lib/language/spoken-logic";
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

// The narration's stream, its lines sealed as they are written.
export function sealedStream(campaignId: string) {
  const { languageOf, seal } = sealerFor(campaignId);
  return spokenStream(languageOf, seal);
}
