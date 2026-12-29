import { campaignLanguage } from "@/lib/db/campaigns";
import { listHomebrew, tableAuthors, type HomebrewEntry } from "@/lib/db/homebrew";
import { fencedLanguages, withFences } from "@/lib/dm/lore-fences-logic";
import { readDictionary } from "@/lib/homebrew/language-data";
import { languageWriter, parseDictionary, type DictionaryWord } from "@/lib/language/dictionary-logic";
import { stemWord, withoutLeadingStopWords } from "@/lib/language/language";
import { textKey } from "@/lib/language/text-logic";

// The dictionaries of a table's own languages (issue #1609), read for the
// people at it and by nothing that writes a prompt: a dictionary runs to
// thousands of tokens, and the GM is told of a language in one line
// (src/lib/dm/table-languages.ts). scripts/test-language-dictionary.mjs
// keeps it so.

// The languages the shelves that count here hold, each name once.
export function languagesOnShelves(authors: readonly string[]): HomebrewEntry[] {
  const seen = new Set<string>();
  return authors
    .flatMap((author) => listHomebrew(author, "language"))
    .filter((entry) => !seen.has(textKey(entry.name)) && Boolean(seen.add(textKey(entry.name))));
}

export type LanguageBook = { name: string; words: DictionaryWord[]; guide: string };

// What the reader may look up: the dictionary and the notes of each language
// `reads` answers for. One its author wrote neither for is not a book.
export function languageBooks(campaignId: string, reads: (language: string) => boolean): LanguageBook[] {
  return languagesOnShelves(tableAuthors(campaignId)).flatMap((entry) => {
    const { dictionary, guide } = readDictionary(entry.data);
    if ((!dictionary && !guide) || !reads(entry.name)) return [];
    return [{ name: entry.name, words: parseDictionary(dictionary).words, guide }];
  });
}

// A passage as it stands on the page, in the language it is written in, or ""
// for a language with no dictionary. The shelf is read once, and only when a
// page has a passage.
export function writtenIn(campaignId: string): (language: string, text: string) => string {
  let shelf: HomebrewEntry[] | null = null;
  const writers = new Map<string, ((text: string) => string) | null>();
  return (language, text) => {
    const key = textKey(language);
    let write = writers.get(key);
    if (write === undefined) {
      shelf ??= languagesOnShelves(tableAuthors(campaignId));
      const entry = shelf.find((candidate) => textKey(candidate.name) === key);
      const spoken = campaignLanguage(campaignId);
      write = entry
        ? languageWriter(readDictionary(entry.data).dictionary, { stem: (word) => stemWord(word, spoken), bare: (name) => withoutLeadingStopWords(name, spoken) })
        : null;
      writers.set(key, write);
    }
    // A passage inside this one keeps its own reader: it is left out, never
    // written over into words that look like this language.
    return write ? write(withFences(text, { secret: () => "", original: () => "", language: () => "" })).trim() : "";
  };
}

// Whether any of a body's passages can be shown as written.
export function hasWriting(body: string, written: ReturnType<typeof writtenIn>): boolean {
  return fencedLanguages(body).some((language) => written(language, "a") !== "");
}
