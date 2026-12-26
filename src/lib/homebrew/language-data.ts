import { text, type Raw } from "@/lib/homebrew/coerce";
import { LANGUAGE_NAME_MAX } from "@/lib/schemas/sheet";
import { DICTIONARY_LIMITS } from "@/lib/language/dictionary-logic";
import { compareNames, namesPattern, textKey } from "@/lib/language/text-logic";
import { LANGUAGES } from "@/lib/workshop/pickers";

// A language made in the workshop (issue #1609): its name, who speaks it,
// what players read about it, and how it sounds. Sheets, species and stat
// blocks hold a language by its name, as they hold the SRD's, so the name is
// all a pick needs; the rest is for the people at the table and, in a few
// words and only when the language comes up, for the GM
// (src/lib/dm/table-languages-logic.ts). Its dictionary and the notes on
// speaking it are for the people alone: readLanguage, which every prompt and
// picker goes through, leaves them out. Pure.

export const LANGUAGE_LIMITS = {
  speakers: 80,
  // A sound and a few sample words. The GM reads it, so it is short.
  sound: 120,
} as const;

export type LanguageDef = { speakers: string; sound: string; desc: string };

// A stat block prints its languages as one line cut at commas, and a line
// break ends it, so neither can be part of a name.
const BREAKS_A_LIST = /[,;:\n]/;

export type LanguageNameProblem = { key: string; vars: Record<string, string> };

// Why a language cannot be called this, or null. A published language's name
// is refused elsewhere, with every other published name (published-names.ts).
export function languageNameProblem(name: string): LanguageNameProblem | null {
  const trimmed = name.trim();
  if (trimmed.length > LANGUAGE_NAME_MAX) {
    return {
      key: "A language's name keeps {maximum} letters at most, and this one has {length}.",
      vars: { maximum: String(LANGUAGE_NAME_MAX), length: String(trimmed.length) },
    };
  }
  if (BREAKS_A_LIST.test(trimmed)) {
    return { key: "A language's name cannot hold a comma, a semicolon or a colon: a stat block lists its languages with them.", vars: {} };
  }
  return null;
}

export function normalizeLanguageData(raw: unknown, name: string): { data: Raw & { desc: string } } | { error: string } {
  const problem = languageNameProblem(name);
  if (problem) {
    return { error: problem.key.replace(/\{(\w+)\}/g, (whole, key: string) => problem.vars[key] ?? whole) };
  }
  const source = (raw ?? {}) as Raw;
  const speakers = text(source.speakers, LANGUAGE_LIMITS.speakers);
  const sound = text(source.sound, LANGUAGE_LIMITS.sound);
  const { dictionary, guide } = readDictionary(source);
  return {
    data: {
      desc: text(source.desc, 20_000),
      ...(speakers ? { speakers } : {}),
      ...(sound ? { sound } : {}),
      ...(dictionary ? { dictionary } : {}),
      ...(guide ? { guide } : {}),
    },
  };
}

export function readLanguage(data: Raw): LanguageDef {
  return {
    speakers: text(data.speakers, LANGUAGE_LIMITS.speakers),
    sound: text(data.sound, LANGUAGE_LIMITS.sound),
    desc: text(data.desc, 20_000),
  };
}

export function readDictionary(data: Raw): { dictionary: string; guide: string } {
  return { dictionary: text(data.dictionary, DICTIONARY_LIMITS.dictionary), guide: text(data.guide, DICTIONARY_LIMITS.guide) };
}

// The languages a picker offers: the published list, then the table's own in
// alphabetical order, each name once.
export function withTableLanguages(published: readonly string[], own: readonly string[]): string[] {
  const seen = new Set(published.map(textKey));
  const added = own.filter((name) => {
    const key = textKey(name);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return [...published, ...added.sort(compareNames)];
}

export function isPublishedLanguage(name: string): boolean {
  const wanted = textKey(name);
  return LANGUAGES.some((entry) => textKey(entry) === wanted);
}

// The names of `known` a line of text holds, each as whole words: a stat
// block's "Common, Reedspeech, telepathy 60 ft", or what a player just said.
export function languagesNamedIn(line: string, known: readonly string[]): string[] {
  const words = ` ${textKey(line)} `;
  return known.filter((name) => {
    const key = textKey(name);
    return key !== "" && words.includes(` ${key} `);
  });
}

// A stat block's language line with each renamed language under its new
// name. One pass, the longest name first, so a name that holds another is
// read whole and a new name is never renamed again.
export function renameInLanguageLine(line: string, renames: ReadonlyArray<{ from: string; to: string }>): string {
  const wanted = renames.filter((rename) => rename.from.trim());
  if (!wanted.length) return line;
  const pattern = namesPattern(wanted.map((rename) => rename.from.trim()), "giu");
  return line.replace(pattern, (found) => wanted.find((rename) => textKey(rename.from) === textKey(found))?.to ?? found);
}
