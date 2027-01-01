// The readers that show the engine's English notes in another language
// (fight-lines.ts, story-lines.ts, returned-lines.ts,
// battlemap/zone-note-words.ts) are about
// 12 KiB gzip of sentence tables that an English screen never uses. So they
// are installed beside a catalog (line-readers-install.ts) instead of riding in
// the table page's first load: on the server at start, in a browser with the
// reader's language (catalog-loader.ts). Until they are in, and for English,
// a note reads as the engine wrote it. The store sits on globalThis for the
// reason translate.ts gives.
import type { WordsT } from "@/lib/battlemap/zone-words";

export type LineReaders = {
  fightLine: (t: WordsT, raw: string) => string | null;
  fightClauses: (t: WordsT, raw: string) => string;
  storyLine: (t: WordsT, raw: string) => string | null;
  storyClauses: (t: WordsT, raw: string) => string;
  pactLine: (t: WordsT, raw: string) => string;
  returnedLine: (t: WordsT, raw: string) => string | null;
  translateZoneNote: (t: WordsT, raw: string, fromStart?: boolean) => string;
};

const STORE = "__odmLineReaders";

export function installLineReaders(readers: LineReaders): void {
  (globalThis as typeof globalThis & { [STORE]?: LineReaders })[STORE] = readers;
}

const readers = (): LineReaders | undefined => (globalThis as typeof globalThis & { [STORE]?: LineReaders })[STORE];

export const fightLine: LineReaders["fightLine"] = (t, raw) => readers()?.fightLine(t, raw) ?? null;
export const fightClauses: LineReaders["fightClauses"] = (t, raw) => readers()?.fightClauses(t, raw) ?? raw;
export const storyLine: LineReaders["storyLine"] = (t, raw) => readers()?.storyLine(t, raw) ?? null;
export const storyClauses: LineReaders["storyClauses"] = (t, raw) => readers()?.storyClauses(t, raw) ?? raw;
export const pactLine: LineReaders["pactLine"] = (t, raw) => readers()?.pactLine(t, raw) ?? raw;
export const returnedLine: LineReaders["returnedLine"] = (t, raw) => readers()?.returnedLine(t, raw) ?? null;
export const translateZoneNote: LineReaders["translateZoneNote"] = (t, raw, fromStart) => readers()?.translateZoneNote(t, raw, fromStart) ?? raw;
