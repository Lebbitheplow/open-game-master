// A line somebody says in a language of the world (issue #1609). The GM
// writes it where it is said, in brackets with the language's name:
//
//   Issa leans in. [Reedspeech: "The boat leaves at dusk."]
//
// The words are taken out before the passage is stored, so what the table
// keeps is only what everyone at it may read: the line as it sounds, in the
// words the language's dictionary gives it, or that it was said at all. A seat
// whose hero follows the language is sent the words beside it
// (src/lib/table-delivery.ts) and reads them in their place. No reader of the
// transcript that forgets the rule can leak what it never holds.
//
// Pure, with relative imports, for the scripts and the browser. The table's
// own languages and who follows them: src/lib/language/spoken-words.ts.
import { QUOTE, quotedText } from "../dm/quote-logic.ts";
import { textKey } from "./text-logic.ts";

export type SpokenWords = {
  language: string;
  // As the GM wrote it, brackets and all: what the GM is shown of it again.
  mark: string;
  // What stands in the stored passage.
  shown: string;
  // The heroes (sheet ids) who followed it when it was said.
  by: string[];
  // Which of the message's takes it is in.
  take?: number;
};

// What a seat that follows a line is sent: the words, for what is shown.
export type HeardWords = { shown: string; words: string };

// The table's language a label names ("Reedspeech", "In Reedspeech, low").
export type LanguageOf = (label: string) => string | null;

const LABEL_MAX = 60;
// The colon after the name, as a Chinese table's narrator writes it too.
const COLON = "[:\uFF1A]";
const LABEL_TEXT = `[^\\[\\]\\n:\uFF1A]{1,${LABEL_MAX}}`;
const LABEL = new RegExp(`^\\[(${LABEL_TEXT})(${COLON}?)`, "u");

// Whether a text can hold a line at all, asked before any shelf is read.
export function mayHoldSpoken(text: string): boolean {
  return new RegExp(`\\[(?!roll:)${LABEL_TEXT}${COLON}`, "u").test(text);
}

function labelAt(text: string, at: number, languageOf: LanguageOf): { language: string | null; after: number; whole: boolean } {
  const found = LABEL.exec(text.slice(at, at + LABEL_MAX + 3));
  if (!found) {
    return { language: null, after: at + 1, whole: text.length > at + 1 };
  }
  const after = at + found[0].length;
  if (!found[2]) {
    return { language: null, after, whole: after < text.length || found[1].length >= LABEL_MAX };
  }
  return { language: languageOf(found[1]), after, whole: true };
}

// The line that opens at `at`, or why there is none to read yet: "text" for a
// bracket that is no line, "more" when what follows decides (a passage still
// being written). One never closed runs to the end of its paragraph: a
// bracket forgotten must hide too much, never too little.
function lineAt(text: string, at: number, languageOf: LanguageOf, ended: boolean): { language: string; end: number } | "text" | "more" {
  const { language, after, whole } = labelAt(text, at, languageOf);
  if (!language) {
    return whole || ended ? "text" : "more";
  }
  const paragraph = () => {
    // Two steps, not one pattern: a run of blanks was read again from each.
    const stop = /\n[^\S\n]*\n/u.exec(text.slice(after));
    return stop ? after + text.slice(after, after + stop.index).trimEnd().length : text.length;
  };
  let depth = 1;
  for (let index = after; index < text.length; index += 1) {
    if (text[index] === "[") {
      if (labelAt(text, index, languageOf).language) {
        return { language, end: Math.min(paragraph(), index) };
      }
      depth += 1;
    } else if (text[index] === "]") {
      depth -= 1;
      if (!depth) {
        return { language, end: index + 1 };
      }
    }
  }
  return ended ? { language, end: paragraph() } : "more";
}

type Found = { start: number; end: number; language: string };

function spokenLines(text: string, languageOf: LanguageOf): Found[] {
  const found: Found[] = [];
  for (let at = text.indexOf("["); at >= 0; at = text.indexOf("[", at)) {
    const line = lineAt(text, at, languageOf, true);
    if (typeof line === "string") {
      at += 1;
      continue;
    }
    found.push({ start: at, ...line });
    at = Math.max(line.end, at + 1);
  }
  return found;
}

const quotesIn = (text: string) => [...text.matchAll(QUOTE)].map(quotedText);

// The words of a line, in quotation marks: the marks it was written with, or
// the keyboard's.
export function wordsOf(mark: string): string {
  const said = mark.slice(mark.search(/[:\uFF1A]/u) + 1).replace(/\]$/u, "").trim();
  return !said || quotesIn(said).length || /[“”"«»„]/u.test(said) ? said : `"${said}"`;
}

const labelled = (language: string, words: string) => `*(${language})* ${words}`;

// What stands in the quotation marks of a line no dictionary can write. Any
// number of lines read so, whoever says them.
export const UNWRITTEN = "...";

// What everyone reads of a line: `written` is the line in the language
// itself, "" for one with no dictionary to write it with.
export function shownLine(language: string, mark: string, written: string): string {
  return labelled(language, written || quotesIn(wordsOf(mark)).map(() => `"${UNWRITTEN}"`).join(" ") || `"${UNWRITTEN}"`);
}

export const heardLine = ({ language, mark, shown }: SpokenWords): HeardWords => ({ shown, words: labelled(language, wordsOf(mark)) });

// Where each of `pieces` stands in a text, in order, no two in one place. One
// that is not there is left out.
function placesOf(text: string, pieces: readonly string[]): Array<{ start: number; end: number; index: number }> {
  const taken: Array<{ start: number; end: number; index: number }> = [];
  pieces.forEach((piece, index) => {
    let start = piece ? text.indexOf(piece) : -1;
    while (start >= 0) {
      const from = start;
      const end = from + piece.length;
      if (!taken.some((place) => from < place.end && end > place.start)) {
        taken.push({ start, end, index });
        return;
      }
      start = text.indexOf(piece, from + 1);
    }
  });
  return taken.sort((a, b) => a.start - b.start);
}

function swapped(text: string, pairs: ReadonlyArray<{ from: string; to: string }>): string {
  let out = "";
  let cursor = 0;
  for (const place of placesOf(text, pairs.map((pair) => pair.from))) {
    out += text.slice(cursor, place.start) + pairs[place.index].to;
    cursor = place.end;
  }
  return out + text.slice(cursor);
}

// A passage with the words a seat follows in their places.
export function hear(text: string, heard: readonly HeardWords[] | undefined): string {
  return heard?.length ? swapped(text, heard.map(({ shown, words }) => ({ from: shown, to: words }))) : text;
}

// The passage as the GM told it.
export function asTold(text: string, spoken: readonly SpokenWords[]): string {
  return spoken.length ? swapped(text, spoken.map(({ shown, mark }) => ({ from: shown, to: mark }))) : text;
}

type Held = { start: number; end: number; entry: SpokenWords };

const heldIn = (text: string, lines: readonly SpokenWords[]): Held[] =>
  placesOf(text, lines.map((entry) => entry.shown)).map(({ start, end, index }) => ({ start, end, entry: lines[index] }));

// Where the lines a passage held stand in what it became. Lines in a language
// with no dictionary all read the same, so a line is known by its place: what
// stands before the change and after it is still the line it was. Taken in
// order alone, one line cut from a passage gave every later one the words of
// the line before it.
function stillHeld(text: string, was: string, lines: readonly SpokenWords[]): Held[] {
  let same = 0;
  while (same < Math.min(text.length, was.length) && text[same] === was[same]) same += 1;
  let tail = 0;
  while (tail < Math.min(text.length, was.length) - same && text[text.length - 1 - tail] === was[was.length - 1 - tail]) tail += 1;
  const stood = heldIn(was, lines);
  const before = stood.filter((place) => place.end <= same);
  const after = stood.filter((place) => place.start >= was.length - tail);
  const from = before.at(-1)?.end ?? 0;
  const shift = text.length - was.length;
  const to = after.length ? after[0].start + shift : text.length;
  const between = heldIn(text.slice(from, to), stood.filter((place) => !before.includes(place) && !after.includes(place)).map((place) => place.entry));
  return [
    ...before,
    ...between.map((place) => ({ ...place, start: place.start + from, end: place.end + from })),
    ...after.map((place) => ({ ...place, start: place.start + shift, end: place.end + shift })),
  ];
}

// A passage with its lines sealed. `earlier` are the lines it held before it
// was changed, in the passage `was`: one still standing is kept with those who
// followed it, whether the change came sealed (a person's edit) or as told (a
// scene continued).
export function sealSpoken(
  text: string,
  languageOf: LanguageOf,
  seal: (language: string, mark: string) => SpokenWords,
  earlier: readonly SpokenWords[] = [],
  was = "",
): { text: string; spoken: SpokenWords[] } {
  const held = was ? stillHeld(text, was, earlier) : heldIn(text, earlier);
  const written = (mayHoldSpoken(text) ? spokenLines(text, languageOf) : [])
    .filter((line) => !held.some((place) => line.start < place.end && line.end > place.start))
    .map((line) => {
      const mark = text.slice(line.start, line.end);
      return { start: line.start, end: line.end, entry: earlier.find((entry) => entry.mark === mark) ?? seal(line.language, mark) };
    });
  const lines = [...held, ...written].sort((a, b) => a.start - b.start);
  let out = "";
  let cursor = 0;
  for (const { start, end, entry } of lines) {
    out += text.slice(cursor, start) + entry.shown;
    cursor = end;
  }
  return { text: out + text.slice(cursor), spoken: lines.map((line) => line.entry) };
}

// What a line says, piece by piece, as it would be found in other prose: each
// quotation whole and each longer sentence of it.
function saidIn(mark: string): string[] {
  const words = wordsOf(mark);
  const quotes = quotesIn(words);
  const pieces = (quotes.length ? quotes : [words]).flatMap((quote) => [quote, ...quote.split(/[.!?\u2026]+/u).filter((sentence) => textKey(sentence).split(" ").length > 2)]);
  return [...new Set(pieces.map(textKey))].filter((key) => key.includes(" "));
}

const holdsWords = (text: string, key: string) => ` ${textKey(text)} `.includes(` ${key} `);

// A sentence quoted from the narration as it was told, for a record the whole
// table reads. One that quotes a line, or a part of it, says how it sounds.
export function openQuote(quote: string, spoken: readonly SpokenWords[]): string {
  const text = spoken.reduce((left, { mark, shown }) => left.split(mark).join(shown), quote);
  const said = textKey(text).split(" ").filter(Boolean);
  const line = spoken.find(({ mark }) => {
    const words = ` ${textKey(wordsOf(mark))} `;
    // Three words together are the line's; a shorter quote is all of it.
    return said.length < 3 ? said.length > 0 && words.includes(` ${said.join(" ")} `) : said.some((_, at) => at + 3 <= said.length && words.includes(` ${said.slice(at, at + 3).join(" ")} `));
  });
  return line ? line.shown : text;
}

// Whether a passage written over says in plain prose what the one before it
// said in brackets. `before` and `after` are sealed, so words the narrator had
// told aloud already are not held against it.
export function spillsWords(after: string, before: string, spoken: readonly SpokenWords[]): boolean {
  return spoken.some(({ mark }) => saidIn(mark).some((key) => holdsWords(after, key) && !holdsWords(before, key)));
}

// Who speaks each line, by the words the sealed passages hold. A line whose
// words went is kept under the ones that stand for it, the nth quotation of
// one the nth of the other; two people's lines that now read the same are
// nobody's, since a face on the wrong line is worse than none; and one that
// cannot be placed is dropped rather than stored with its words.
export function sealedSpeakers<T extends { line: string; speaker: { name: string } }>(lines: readonly T[], sealed: readonly string[], spoken: readonly SpokenWords[]): T[] {
  if (!spoken.length) {
    return [...lines];
  }
  const standing = sealed.map((text) => ` ${textKey(text)} `);
  const shownFor = new Map<string, Set<string>>();
  for (const { mark, shown } of spoken) {
    const after = quotesIn(shown);
    quotesIn(wordsOf(mark)).forEach((line, at) => {
      if (after[at]) {
        shownFor.set(line, (shownFor.get(line) ?? new Set()).add(after[at]));
      }
    });
  }
  const hidden = spoken.map(({ mark }) => ` ${textKey(wordsOf(mark))} `);
  const out = lines.flatMap((entry): T[] => {
    const key = ` ${textKey(entry.line)} `;
    const stands = standing.some((text) => text.includes(key));
    const kept = stands || !hidden.some((words) => words.includes(key)) ? [entry] : [];
    return [...kept, ...[...(shownFor.get(entry.line) ?? [])].map((line) => ({ ...entry, line }))];
  });
  const speakers = new Map<string, Set<string>>();
  for (const { line, speaker } of out) {
    speakers.set(line, (speakers.get(line) ?? new Set()).add(textKey(speaker.name)));
  }
  const seen = new Set<string>();
  return out.filter(({ line }) => speakers.get(line)?.size === 1 && !seen.has(line) && Boolean(seen.add(line)));
}

// Who speaks each line, for a seat that reads `heard` in the passage: a line
// is known there by its words too, not only by what stands for them.
export function heardSpeakers<T extends { line: string }>(lines: readonly T[], heard: readonly HeardWords[]): T[] {
  return lines.flatMap((entry) => [
    entry,
    ...heard.flatMap(({ shown, words }) => {
      const to = quotesIn(words);
      return quotesIn(shown).flatMap((line, at) => (line === entry.line && to[at] ? [{ ...entry, line: to[at] }] : []));
    }),
  ]);
}

// The lines of a passage as it is written, a few letters at a time: text goes
// straight on, and from a line's opening bracket it is held until the line is
// whole, so no screen is ever sent half of it.
export function spokenStream(languageOf: LanguageOf, seal: (language: string, mark: string) => SpokenWords) {
  let held = "";
  const read = (ended: boolean): Array<string | SpokenWords> => {
    const out: Array<string | SpokenWords> = [];
    let plain = "";
    for (;;) {
      const at = held.indexOf("[");
      if (at < 0) {
        plain += held;
        held = "";
        break;
      }
      plain += held.slice(0, at);
      held = held.slice(at);
      const line = lineAt(held, 0, languageOf, ended);
      if (line === "more") break;
      if (line === "text") {
        plain += "[";
        held = held.slice(1);
        continue;
      }
      if (plain) out.push(plain);
      plain = "";
      out.push(seal(line.language, held.slice(0, line.end)));
      held = held.slice(line.end);
    }
    if (plain) out.push(plain);
    return out;
  };
  return {
    push: (text: string) => {
      held += text;
      return read(false);
    },
    flush: () => read(true),
  };
}

// The language's name before a line is for the eye; a voice says the line.
const SPOKEN_LABEL = /\*\([^()\n*]{1,60}\)\*\s*(?=[“"«„»])/gu;

export function withoutSpokenLabels(text: string): string {
  return text.replace(SPOKEN_LABEL, "");
}

// A passage as a reader of who speaks takes it: the line stands where it is
// said, with neither the GM's brackets nor the language's name before it, so
// the words around it say whose it is as they do for any other line.
const SPOKEN_BRACKET = new RegExp(`\\[${LABEL_TEXT}${COLON}\\s*(?=[“"«„»])([^\\[\\]]*)\\]`, "gu");

export function withoutSpokenMarks(text: string): string {
  return withoutSpokenLabels(text).replace(SPOKEN_BRACKET, "$1");
}
