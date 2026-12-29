// The dictionary of a language made in the workshop (issue #1609), and the
// language written with it. All of it is code: no model is ever sent a
// dictionary or asked for a translation, so it costs a turn nothing.
//
// The author keeps the list as text, a word to a line, so a list kept
// elsewhere pastes in whole:
//
//   sela = water, river (SEH-lah)
//
// `languageWriter` turns a passage into the language word by word, in the order the
// passage has them: a meaning in the dictionary by its word, its other forms
// too ("gates" finds "gate"), and everything else by a word made from the
// dictionary's own sounds, the same one every time. Names and numbers are
// written over like the rest, since a name left standing would tell a player
// who the letter is about; an author who wants one read lists it as itself
// ("Voss = Voss"). Pure, with relative imports, for the scripts and the
// browser.
import { splitWords, textKey } from "./text-logic.ts";

export type DictionaryWord = { word: string; meaning: string; said: string };

export const DICTIONARY_LIMITS = {
  // Some 1,500 words with their meanings.
  dictionary: 40_000,
  // How it is pronounced and put together, for the people who read it.
  guide: 4_000,
} as const;

const SAID = /^(.*\S)\s*(?:\(([^()]+)\)|\[([^[\]]+)\]|\/([^/]+)\/)$/u;
// "sela = water", "sela: water", "sela - water": the first mark parts them,
// a dash only with a space each side, as a word may hold one.
const PAIR = /^(.+?)(?:\s*[=:]\s*|\s+[-\u2013\u2014]\s+)(.+)$/u;

function withoutSaid(text: string): { text: string; said: string } {
  const found = SAID.exec(text);
  return found ? { text: found[1], said: (found[2] ?? found[3] ?? found[4]).trim() } : { text, said: "" };
}

// The words of a list, in its order, and the lines that say no meaning, for
// the editor to point at. A list copied from a spreadsheet has tabs: word,
// meaning, how it is said.
export function parseDictionary(text: string): { words: DictionaryWord[]; unread: string[] } {
  const words: DictionaryWord[] = [];
  const unread: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    // Blanks in a row are one, or a line of them took seconds to read.
    const line = raw.trim().replace(/[^\S\t]+/gu, " ");
    if (!line) continue;
    const columns = line.split("\t").map((column) => column.trim());
    const pair = columns.length > 1 ? columns : (PAIR.exec(line)?.slice(1) ?? []);
    const word = withoutSaid((pair[0] ?? "").trim());
    const meaning = pair[2] ? { text: pair[1], said: pair[2] } : withoutSaid((pair[1] ?? "").trim());
    if (!textKey(word.text) || !textKey(meaning.text)) {
      unread.push(line);
      continue;
    }
    words.push({ word: word.text, meaning: meaning.text, said: meaning.said || word.said });
  }
  return { words, unread };
}

// ---- finding a dictionary's entries in a text ----

type Phrases<T> = { byKey: Map<string, T>; longest: number };

function phrases<T>(rows: Iterable<readonly [string, T]>): Phrases<T> {
  const byKey = new Map<string, T>();
  let longest = 1;
  for (const [name, value] of rows) {
    const keys = splitWords(name).filter((_, at) => at % 2 === 1).map(textKey);
    const key = keys.join(" ");
    if (!key || byKey.has(key)) continue;
    byKey.set(key, value);
    longest = Math.max(longest, keys.length);
  }
  return { byKey, longest };
}

// The longest entry that starts at the word `at`, its words one space apart.
function phraseAt<T>(pieces: string[], at: number, known: Phrases<T>): { value: T; end: number } | null {
  let key = "";
  let found: { value: T; end: number } | null = null;
  for (let count = 0, end = at; count < known.longest && end < pieces.length; count += 1, end += 2) {
    if (count && !/^\s+$/u.test(pieces[end - 1])) break;
    key = count ? `${key} ${textKey(pieces[end])}` : textKey(pieces[end]);
    const value = known.byKey.get(key);
    if (value !== undefined) found = { value, end };
  }
  return found;
}

// A dictionary to look words of the language up in as a page is read. One
// spelling may have several meanings, so each find is a list.
export type WordFinder<T extends DictionaryWord = DictionaryWord> = Phrases<T[]>;

export function wordFinder<T extends DictionaryWord>(words: readonly T[]): WordFinder<T> {
  const bySpelling = new Map<string, T[]>();
  for (const entry of words) {
    const key = textKey(entry.word);
    // A word of one or two letters is as often one of the story's own ("so",
    // "an"); it is in the dictionary's page, and not marked in the text.
    if (key.length < 3) continue;
    bySpelling.set(key, [...(bySpelling.get(key) ?? []), entry]);
  }
  return phrases([...bySpelling.values()].map((entries) => [entries[0].word, entries] as const));
}

// The text cut where a word of the language stands, whole words only.
export function markWords<T extends DictionaryWord>(text: string, finder: WordFinder<T>): Array<string | { text: string; entries: T[] }> {
  const pieces = splitWords(text);
  const out: Array<string | { text: string; entries: T[] }> = [];
  let plain = "";
  for (let at = 0; at < pieces.length; at += 1) {
    const found = at % 2 === 1 ? phraseAt(pieces, at, finder) : null;
    if (!found) {
      plain += pieces[at];
      continue;
    }
    if (plain) out.push(plain);
    plain = "";
    out.push({ text: pieces.slice(at, found.end + 1).join(""), entries: found.value });
    at = found.end;
  }
  if (plain) out.push(plain);
  return out;
}

// ---- the sounds of a language ----

const VOWEL = /[aeiouyæœøıаеиоуыэюяіεαηιουω]/u;
const isVowel = (letter: string) => VOWEL.test(letter.normalize("NFD"));

type Sounds = { starts: string[]; middles: string[]; ends: string[] };

// The runs of consonants and vowels its words are made of. A list written in
// a script with no vowels read here gives its letters.
function soundsOf(words: readonly DictionaryWord[]): Sounds {
  const starts = new Set<string>();
  const middles = new Set<string>();
  const ends = new Set<string>();
  const letters = new Set<string>();
  for (const { word } of words) {
    for (const part of word.normalize("NFC").toLowerCase().split(/[\s\p{N}]+/u)) {
      const spelled = [...part].filter((letter) => /[\p{L}\p{M}'’ʼ-]/u.test(letter));
      if (!spelled.length) continue;
      spelled.forEach((letter) => letters.add(letter));
      let run = "";
      let vowel = false;
      let first = true;
      const flush = (last: boolean) => {
        if (vowel) {
          if (first) starts.add("");
          middles.add(run);
          if (last) ends.add("");
        } else if (run) {
          (last && !first ? ends : starts).add(run);
        }
        first = false;
      };
      spelled.forEach((letter, at) => {
        const now = isVowel(letter);
        if (at && now !== vowel) {
          flush(false);
          run = "";
        }
        vowel = now;
        run += letter;
      });
      flush(true);
    }
  }
  if (!middles.size) return { starts: [""], middles: [...letters], ends: [""] };
  if (!starts.size) starts.add("");
  if (!ends.size) ends.add("");
  return { starts: [...starts], middles: [...middles], ends: [...ends] };
}

function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let at = 0; at < text.length; at += 1) {
    value = Math.imul(value ^ text.charCodeAt(at), 0x01000193);
  }
  // The last letters weigh as much as the first.
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return (value ^ (value >>> 16)) >>> 0;
}

// The choice for a place in a word: whichever sound scores highest for it.
// A word added to the dictionary brings a sound or two, and only the made
// words those win are spelled anew; an index into the list would have
// respelled them all.
function choose(options: readonly string[], place: string): string {
  let best = options[0];
  let score = -1;
  for (const option of options) {
    const value = hash(`${place}|${option}`);
    if (value > score || (value === score && option < best)) {
      best = option;
      score = value;
    }
  }
  return best;
}

function coined(key: string, sounds: Sounds, taken: ReadonlySet<string>): string {
  const length = [...key].length;
  const least = length <= 3 ? 1 : length <= 7 ? 2 : 3;
  let made = "";
  for (let syllables = least; syllables < least + 4; syllables += 1) {
    made = "";
    for (let at = 0; at < syllables; at += 1) {
      made += choose(sounds.starts, `${key}|${at}|start`) + choose(sounds.middles, `${key}|${at}|middle`);
    }
    made += choose(sounds.ends, `${key}|end`);
    // Never a word the dictionary gives another meaning, nor the word itself.
    if (!taken.has(textKey(made)) && textKey(made) !== key) break;
  }
  return made;
}

// ---- writing in it ----

// Reading the passage's own language, which the browser does not load
// (src/lib/language/language.ts): a word's stem, and a name without its
// leading article ("to speak", "the moon").
export type PassageLanguage = { stem: (word: string) => string; bare: (key: string) => string };

const LINE_MARK = /^(\s*(?:#{1,3}\s+|[-*]\s+|\d+[.)]\s+)?)([^\n]*)$/u;

const capital = (word: string) => /^\p{Lu}/u.test(word);
const capitalized = (word: string) => word.replace(/^\P{L}*\p{L}/u, (start) => start.toUpperCase());

// A writer of the language, or null for one with no dictionary: there is
// nothing to write it with, and its passages stay sealed.
export function languageWriter(dictionary: string, passage: PassageLanguage): ((text: string) => string) | null {
  const { words } = parseDictionary(dictionary);
  if (!words.length) return null;
  // "water, river" is two meanings, each found on its own.
  const meanings = words.flatMap((entry) => entry.meaning.split(/[,;/]/u).map((meaning) => [meaning.trim(), entry.word] as const)).filter(([meaning]) => textKey(meaning));
  const known = phrases([...meanings, ...meanings.map(([meaning, word]) => [passage.bare(textKey(meaning)), word] as const)]);
  const byStem = new Map<string, string>();
  for (const [key, word] of known.byKey) {
    const stem = key.includes(" ") ? "" : passage.stem(key);
    if (stem && !byStem.has(stem)) byStem.set(stem, word);
  }
  const sounds = soundsOf(words);
  const taken = new Set(words.map((entry) => textKey(entry.word)));
  const made = new Map<string, string>();
  const inLanguage = (word: string) => {
    const stem = textKey(passage.stem(word)) || textKey(word);
    const own = byStem.get(stem);
    if (own) return own;
    let spelling = made.get(stem);
    if (spelling === undefined) {
      spelling = coined(stem, sounds, taken);
      made.set(stem, spelling);
    }
    return spelling;
  };
  const line = (text: string) => {
    const pieces = splitWords(text);
    let out = "";
    for (let at = 0; at < pieces.length; at += 1) {
      if (at % 2 === 0) {
        out += pieces[at];
        continue;
      }
      const found = phraseAt(pieces, at, known);
      const written = found?.value ?? inLanguage(pieces[at]);
      out += capital(pieces[at]) ? capitalized(written) : written;
      if (found) at = found.end;
    }
    return out;
  };
  return (text) =>
    text
      // A link's or a die's brackets mean nothing round a word nobody can follow.
      .replace(/\[\[|\]\]/g, "")
      .split("\n")
      .map((row) => {
        const [, mark, rest] = LINE_MARK.exec(row) as RegExpExecArray;
        return mark + line(rest);
      })
      .join("\n");
}
