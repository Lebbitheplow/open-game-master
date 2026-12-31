// The door to the engine's lines that are read back in the reader's language
// (issue #1499). The engine writes them in English, which the model reads;
// the tables that know them (line-tables.ts) weigh on no page: a reader in
// English needs none of them, so they arrive with another language's catalog
// (catalog-loader.ts, and the server's own imports). Until then, and in
// English, a line shows as the engine wrote it.
import type { SpokenLine } from "@/lib/dm/speech";
import type { Locale, TranslateVars } from "@/lib/i18n/translate";

export type LineT = ((english: string, vars?: TranslateVars) => string) & { locale?: Locale };

export type LineReaders = {
  // A whole note of the chat, or null when it is not one the tables know.
  // `rest` reads what a note carries of another table's (the lines after
  // "The monsters act:").
  note: (t: LineT, raw: string, rest: (raw: string) => string) => string | null;
  // The sentences the tables know inside a longer note, the rest as it was.
  clauses: (t: LineT, raw: string) => string;
  // What landed of a blow, by its types and what a defense did to them
  // ("3 fire (resistant to fire damage: halved)").
  landed: (t: LineT, detail: string) => string;
  // Why a sheet changed, under its row in the log.
  audit: (t: LineT, reason: string) => string;
  // A milestone of a character's chronicle.
  chronicle: (t: LineT, summary: string) => string;
  // A fact or a piece of news the world keeps.
  fact: (t: LineT, fact: string) => string;
  // A name a roll keeps with no key, by the kind of thing it is.
  rollName: (t: LineT, kind: string, name: string) => string;
  // A companion's set speech, with the spoken lines that carry it.
  speech: <Shown extends { text: string; lines?: readonly SpokenLine[] }>(t: LineT, shown: Shown) => Shown;
};

let installed: LineReaders | null = null;

export function installLineReaders(readers: LineReaders): void {
  installed = readers;
}

const reads = (t: LineT) => (t.locale && t.locale !== "en" ? installed : null);

export const noteLine = (t: LineT, raw: string, rest: (raw: string) => string): string | null => reads(t)?.note(t, raw, rest) ?? null;
export const noteClauses = (t: LineT, raw: string): string => reads(t)?.clauses(t, raw) ?? raw;
export const landedWords = (t: LineT, detail: string): string => reads(t)?.landed(t, detail) ?? detail;
export const auditReasonWords = (t: LineT, reason: string): string => reads(t)?.audit(t, reason) ?? reason;
export const chronicleWords = (t: LineT, summary: string): string => reads(t)?.chronicle(t, summary) ?? summary;
export const factWords = (t: LineT, fact: string): string => reads(t)?.fact(t, fact) ?? fact;
export const rollNameWords = (t: LineT, kind: string, name: string): string => reads(t)?.rollName(t, kind, name) ?? name;
export const companionSpeechWords = <Shown extends { text: string; lines?: readonly SpokenLine[] }>(t: LineT, shown: Shown): Shown =>
  reads(t)?.speech(t, shown) ?? shown;
