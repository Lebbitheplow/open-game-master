import { getDatabase, parseJson } from "@/lib/db/core";
import { textKey } from "@/lib/language/text-logic";
import { readSlice, type WorldLink } from "@/lib/worldforge/model";

// How many letters of a word the stored text is searched for: every casing
// of four letters is sixteen needles, and tells "ruled by" from nearly every
// other link word.
const STEM = 4;

// Every casing of a word's first letters, as a link's label opens in the
// stored document ("label":"Rule...). An author may write a word in any
// case, and SQLite's own casing is weaker than textKey, so the search asks
// for each spelling and folds nothing.
function needles(word: string): string[] {
  let spellings = [""];
  for (const letter of word.slice(0, STEM)) {
    const cases = [...new Set([letter, letter.toUpperCase()])];
    spellings = spellings.flatMap((start) => cases.map((next) => start + next));
  }
  return spellings.map((start) => `"label":${JSON.stringify(start).slice(0, -1)}`);
}

// The World links worded one of `words` (given as textKey makes them), for a
// reader on the turn's path (who rules here, src/lib/world/ruler.ts). The
// stored document is searched as text first and read only when a link's word
// opens like one of them: a big world with no such link costs a scan, never
// a parse of every entry. Apart from src/lib/db/world-forge.ts, which reads
// the whole document and the rows it describes, so that module can ask this
// one's readers.
export function worldLinksWorded(campaignId: string, words: readonly string[]): WorldLink[] {
  const starts = [...new Set(words.flatMap(needles))];
  if (!starts.length) return [];
  const row = getDatabase()
    .prepare(`SELECT doc_json FROM world_forge WHERE campaign_id = ? AND (${starts.map(() => "instr(doc_json, ?) > 0").join(" OR ")})`)
    .get(campaignId, ...starts) as { doc_json: string } | undefined;
  if (!row) return [];
  return readSlice("links", parseJson<{ links?: unknown }>(row.doc_json, {}).links).filter((link) => words.includes(textKey(link.label)));
}
