// The readers that show the engine's English in another language
// (fight-lines.ts, story-lines.ts, returned-lines.ts, turn-note-lines.ts,
// table-note-lines.ts, roll-note-lines.ts, audit-lines.ts, chronicle-lines.ts,
// world-fact-lines.ts, battlemap/zone-note-words.ts,
// battlemap/cast-refusal-words.ts) are tens of KiB gzip of sentence tables
// that an English screen never uses. So they are installed beside a catalog
// (line-readers-install.ts) instead of riding with the table page and with
// every chunk that draws the chat: on the server at start, in a browser with
// the reader's language (catalog-loader.ts). Until they are in, and for
// English, a line reads as the engine wrote it. The store sits on globalThis
// for the reason translate.ts gives.
import type { WordsT } from "@/lib/battlemap/zone-words";
import type { SpokenLine } from "@/lib/dm/speech";
import type { Locale, TranslateVars } from "@/lib/i18n/translate";

export type LineT = ((english: string, vars?: TranslateVars) => string) & { locale?: Locale };

export type LineReaders = {
  castRefusalLine: (error: string, t: (key: string, vars?: Record<string, string | number>) => string, locale: Locale) => string;
  fightLine: (t: WordsT, raw: string) => string | null;
  fightClauses: (t: WordsT, raw: string) => string;
  storyLine: (t: WordsT, raw: string) => string | null;
  storyClauses: (t: WordsT, raw: string) => string;
  pactLine: (t: WordsT, raw: string) => string;
  returnedLine: (t: WordsT, raw: string) => string | null;
  translateZoneNote: (t: WordsT, raw: string, fromStart?: boolean) => string;
  // The chat's other notes, or null when the line is not one the tables know.
  // `rest` reads what a note carries of another table's (the lines after
  // "The monsters act:").
  noteLine: (t: LineT, raw: string, rest: (raw: string) => string) => string | null;
  // The sentences those tables know inside a longer note, the rest as it was.
  noteClauses: (t: LineT, raw: string) => string;
  // What landed of a blow, by its types and what a defense did to them
  // ("3 fire (resistant to fire damage: halved)").
  landedWords: (t: LineT, detail: string) => string;
  // Why a sheet changed, under its row in the log.
  auditReasonWords: (t: LineT, reason: string) => string;
  // A milestone of a character's chronicle.
  chronicleWords: (t: LineT, summary: string) => string;
  // A fact or a piece of news the world keeps.
  factWords: (t: LineT, fact: string) => string;
  // A name a roll keeps with no key, by the kind of thing it is.
  rollNameWords: (t: LineT, kind: string, name: string) => string;
  // A companion's set speech, with the spoken lines that carry it.
  companionSpeechWords: <Shown extends { text: string; lines?: readonly SpokenLine[] }>(t: LineT, shown: Shown) => Shown;
};

const STORE = "__odmLineReaders";

export function installLineReaders(readers: LineReaders): void {
  (globalThis as typeof globalThis & { [STORE]?: LineReaders })[STORE] = readers;
}

const readers = (): LineReaders | undefined => (globalThis as typeof globalThis & { [STORE]?: LineReaders })[STORE];
// The readers of the notes below leave English to this door.
const reads = (t: LineT): LineReaders | undefined => (t.locale && t.locale !== "en" ? readers() : undefined);

export const castRefusalLine: LineReaders["castRefusalLine"] = (error, t, locale) => readers()?.castRefusalLine(error, t, locale) ?? error;
export const fightLine: LineReaders["fightLine"] = (t, raw) => readers()?.fightLine(t, raw) ?? null;
export const fightClauses: LineReaders["fightClauses"] = (t, raw) => readers()?.fightClauses(t, raw) ?? raw;
export const storyLine: LineReaders["storyLine"] = (t, raw) => readers()?.storyLine(t, raw) ?? null;
export const storyClauses: LineReaders["storyClauses"] = (t, raw) => readers()?.storyClauses(t, raw) ?? raw;
export const pactLine: LineReaders["pactLine"] = (t, raw) => readers()?.pactLine(t, raw) ?? raw;
export const returnedLine: LineReaders["returnedLine"] = (t, raw) => readers()?.returnedLine(t, raw) ?? null;
export const translateZoneNote: LineReaders["translateZoneNote"] = (t, raw, fromStart) => readers()?.translateZoneNote(t, raw, fromStart) ?? raw;
export const noteLine: LineReaders["noteLine"] = (t, raw, rest) => reads(t)?.noteLine(t, raw, rest) ?? null;
export const noteClauses: LineReaders["noteClauses"] = (t, raw) => reads(t)?.noteClauses(t, raw) ?? raw;
export const landedWords: LineReaders["landedWords"] = (t, detail) => reads(t)?.landedWords(t, detail) ?? detail;
export const auditReasonWords: LineReaders["auditReasonWords"] = (t, reason) => reads(t)?.auditReasonWords(t, reason) ?? reason;
export const chronicleWords: LineReaders["chronicleWords"] = (t, summary) => reads(t)?.chronicleWords(t, summary) ?? summary;
export const factWords: LineReaders["factWords"] = (t, fact) => reads(t)?.factWords(t, fact) ?? fact;
export const rollNameWords: LineReaders["rollNameWords"] = (t, kind, name) => reads(t)?.rollNameWords(t, kind, name) ?? name;
export const companionSpeechWords: LineReaders["companionSpeechWords"] = (t, shown) => reads(t)?.companionSpeechWords(t, shown) ?? shown;
