import { getDatabase, parseJson } from "@/lib/db/core";
import { tableAuthors } from "@/lib/db/homebrew";
import { listSheets } from "@/lib/db/sheets";
import { languagesNamedIn } from "@/lib/homebrew/language-data";
import { hear, heardLine, mayHoldSpoken, openQuote, sealSpoken, shownLine, spillsWords, spokenStream, wordsOf, type SpokenWords } from "@/lib/language/spoken-logic";
import { languagesOnShelves, writtenIn } from "@/lib/language/table-dictionaries";
import { textKey } from "@/lib/language/text-logic";
import { followsLanguage } from "@/lib/language/understands-logic";

// The lines a passage says in one of the table's own languages
// (spoken-logic.ts), sealed with this table's dictionaries and heroes. The
// shelf is read only once a passage has a bracket that could be one.
function sealerFor(campaignId: string) {
  let names: Map<string, string> | null = null;
  const written = writtenIn(campaignId);
  const known = new Map<string, string[]>();
  return {
    languageOf: (label: string): string | null => {
      names ??= new Map([...namesSpokenBefore(campaignId), ...languagesOnShelves(tableAuthors(campaignId)).map((entry) => [entry.name, entry.name] as const)]);
      // "Old Attic" is said to be that, not Attic.
      const [named] = languagesNamedIn(label, [...names.keys()]).sort((a, b) => b.length - a.length);
      return named === undefined ? null : (names.get(named) ?? null);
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

// The languages this table's story has been told in, by the name each line
// was given then. A language taken off the shelf or renamed there is still in
// the GM's own passages under the old one, and the GM goes on writing it so:
// known only by the shelf, those lines went out to everybody in plain words.
function namesSpokenBefore(campaignId: string): Array<readonly [string, string]> {
  const rows = getDatabase().prepare(`SELECT spoken_json FROM campaign_messages WHERE campaign_id = ? AND spoken_json IS NOT NULL`).all(campaignId) as Array<{ spoken_json: string }>;
  return rows
    .flatMap((row) => parseJson<SpokenWords[]>(row.spoken_json, []))
    .flatMap(({ language, shown }) => {
      const then = /^\*\(([^()\n*]+)\)\*/u.exec(shown)?.[1];
      return [[language, language] as const, ...(then && then !== language ? [[then, language] as const] : [])];
    });
}

// A language renamed on its author's shelf, in the lines already said in it:
// the GM reads them under the new name, and whoever knows it follows a new
// line written under either. The story keeps the name it was told with.
export function renameSpokenLanguage(campaignId: string, from: string, to: string): void {
  const db = getDatabase();
  const rows = db.prepare(`SELECT id, spoken_json FROM campaign_messages WHERE campaign_id = ? AND spoken_json IS NOT NULL`).all(campaignId) as Array<{ id: string; spoken_json: string }>;
  for (const row of rows) {
    const spoken = parseJson<SpokenWords[]>(row.spoken_json, []);
    if (spoken.some((entry) => textKey(entry.language) === textKey(from))) {
      const renamed = spoken.map((entry) => (textKey(entry.language) === textKey(from) ? { ...entry, language: to, mark: `[${to}: ${wordsOf(entry.mark)}]` } : entry));
      db.prepare(`UPDATE campaign_messages SET spoken_json = ? WHERE id = ?`).run(JSON.stringify(renamed), row.id);
    }
  }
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
