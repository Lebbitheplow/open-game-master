import { runningText } from "./coded-font-logic.ts";
import type { ReadPage, Run } from "./reading.ts";
import { segmentsOf, setApart, textOf } from "./runs-logic.ts";
import { finish } from "./slices-logic.ts";

// The words of a scanned page, as the program that read the scan spelled
// them: "ld6" for a die, "Tbe" and "comer" for The and corner, and a line of
// marks where the page has a drawing or fancy lettering. A slip is put right
// only where one usual confusion gives a word that is known and what was read
// is not one; a line with nothing in it that could be a word is left out, so
// it names no place. A page printed as text is never touched. Pure.

// The words a scan is held against, in small letters (vocabulary.ts).
export type Vocabulary = {
  knows: (word: string) => boolean;
  // The same, but only as it stands there and not with another ending.
  has: (word: string) => boolean;
  // Whether a word nobody knows could still be one: every three letters of
  // it stand together in words that are. "Langenkamp" could, "tbe" could not.
  shaped: (word: string) => boolean;
};

const threes = (word: string) => Array.from({ length: Math.max(0, word.length) }, (_, at) => ` ${word} `.slice(at, at + 3)).filter((three) => three.length === 3);
const ENDINGS = /(?:'s|s|es|ed|d|ing|er|ers|ly|ness|n|en|e)$/;

export function vocabularyOf(words: Iterable<string>): Vocabulary {
  const all = new Set(words);
  const together = new Map<string, number>();
  for (const word of all) for (const three of new Set(threes(word))) together.set(three, (together.get(three) ?? 0) + 1);
  const knows = (word: string): boolean => {
    if (all.has(word)) return true;
    const stem = word.length >= 5 ? word.replace(ENDINGS, "") : word;
    return stem !== word && stem.length >= 3 && (all.has(stem) || all.has(`${stem}e`));
  };
  return { knows, has: (word) => all.has(word), shaped: (word) => knows(word) || threes(word).every((three) => (together.get(three) ?? 0) >= 3) };
}

export const isScanned = (page: Pick<ReadPage, "pictures">): boolean => page.pictures.some((picture) => picture.scan);

// ---- numbers and dice ----

const LEAD = "(?<![\\p{L}\\p{N}])";
const DIE = new RegExp(`${LEAD}([\\dOo]*)([Il|i!]?)\\s?d\\s?((?:[1lI|](?:2|0[0Oo]?|[Oo]{1,2}))|[2Z][0Oo]|[34568]|8)(?![\\p{L}\\p{N}])`, "gu");
const FIGURE = new RegExp(`${LEAD}(?=[\\dlIO]*\\d)[\\dlIO]{2,4}(?![\\p{L}\\p{N}])`, "gu");
const digits = (text: string) => text.replace(/[Il|i!]/g, "1").replace(/[Oo]/g, "0").replace(/Z/g, "2");

export function mendNumbers(text: string): string {
  return text
    .replace(DIE, (whole, count: string, one: string, faces: string) => (count || one ? `${digits(count + one)}d${digits(faces)}` : digits(faces) === faces ? whole : `${/^\s*/.exec(whole)![0]}d${digits(faces)}`))
    .replace(/(\dd\d+\s?[+-]\s?)[lI](?![\p{L}\p{N}])/gu, "$11")
    .replace(FIGURE, digits);
}

// ---- words ----

// What a scan's reader takes for what: strokes that run together or marks
// for letters, which no real word has...
type Slip = [read: string, meant: string];
const PLAIN: Slip[] = [
  ["rn", "m"], ["tb", "th"], ["tli", "th"], ["tl", "th"], ["li", "h"], ["vv", "w"], ["cl", "d"], ["ii", "n"], ["ii", "u"], ["iii", "m"], ["tk", "th"], ["kt", "ht"],
  ["1", "l"], ["1", "i"], ["0", "o"], ["5", "s"], ["8", "b"], ["6", "b"], ["\u20ac", "e"], ["|", "l"], ["!", "l"], ["$", "s"], ["^", ""], [".", ""], ["*", ""],
];
// ...and letters that look alike, told apart only in a word long enough.
const ALIKE: Slip[] = [["m", "rn"], ["c", "e"], ["e", "c"], ["b", "h"], ["h", "b"], ["f", "t"], ["t", "f"], ["f", "l"], ["i", "l"], ["l", "i"], ["l", "t"], ["n", "u"], ["u", "n"], ["j", "i"], ["k", "h"], ["fi", "h"]];

function* oneSlip(word: string): Generator<string> {
  for (const [read, meant] of word.length >= 6 ? [...PLAIN, ...ALIKE] : PLAIN) {
    for (let at = word.indexOf(read); at >= 0; at = word.indexOf(read, at + 1)) yield word.slice(0, at) + meant + word.slice(at + read.length);
  }
}

// The only known word one slip away (or two, for a long word), if there is
// just one.
function meantWord(word: string, { has }: Vocabulary): string | null {
  const once = [...new Set(oneSlip(word))];
  const near = once.filter((other) => other.length >= 3 && has(other));
  if (near.length) return near.length === 1 ? near[0] : null;
  if (word.length < 8) return null;
  const twice = new Set<string>();
  for (const other of once) for (const next of oneSlip(other)) if (next !== word && has(next)) twice.add(next);
  return twice.size === 1 ? [...twice][0] : null;
}

const cased = (word: string, like: string) => {
  const letters = like.replace(/[^\p{L}]/gu, "");
  if (letters.length > 1 && letters === letters.toUpperCase()) return word.toUpperCase();
  return /^\p{Lu}/u.test(letters) || /^[1|!]/.test(like) ? word.charAt(0).toUpperCase() + word.slice(1) : word;
};

const small = (word: string) => word.toLowerCase().replace(/\u2019/g, "'");

// Longer than any word of the six languages. Past it a line is a rule or a
// run of marks, and trying every slip at every letter of one 2,000 letters
// long held the server for half a minute.
const LONGEST = 40;

// Little words a scan runs into the next: "ofthe", "ofOtranto".
const JOINED = /^(of|by|the|and|in|to|at|from|with|for)(?:(the|a|an|any|each|his|her|its|their|this|that)|(\p{Lu}\p{Ll}{2,}.*))$/u;

function mendWord(whole: string, words: Vocabulary): string {
  // "Tiamat^s", "worm*s".
  const text = whole.replace(/(\p{L}{2})[\^*]s$/u, "$1's");
  const word = small(text);
  if (word.length > LONGEST) return whole;
  if ((word.match(/\p{L}/gu)?.length ?? 0) < 2 || words.knows(word) || new Set(word).size < 3) return text;
  const joined = JOINED.exec(text);
  if (joined) return `${joined[1]} ${joined[2] ?? joined[3]}`;
  if (word.length < 3 || words.shaped(word)) return text;
  const tail = /'s?$/.exec(word)?.[0] ?? "";
  const meant = meantWord(tail ? word.slice(0, -tail.length) : word, words);
  return meant ? cased(meant + tail, text) : text;
}

const WORD = /[\p{L}\p{N}\u20ac$|!^*.'\u2019]+/gu;

export function mendWords(text: string, words: Vocabulary): string {
  return mendNumbers(text).replace(WORD, (whole) => {
    if (!/\p{L}/u.test(whole)) return whole;
    // Dice, and an address on the web.
    if (/^\d*d\d+$|\.\p{L}+\.|\.(?:com|org|net|nl|uk)$/iu.test(whole)) return whole;
    const [, before, word, after] = /^([.'\u2019!|*^$]*)(.*?)([.'\u2019!|*^$]*)$/u.exec(whole)!;
    // A mark at a word's end is punctuation, unless the word is none
    // without it.
    return /^\d+(?:st|nd|rd|th|s|ft|gp|sp|cp|pp|xp|hp|lb|x)?$/i.test(word) ? whole : before + mendWord(word, words) + after;
  });
}

// "Six ores wait here" are orcs. The metal is not counted, and has its mine
// or its vein or its name beside it.
const COUNTED = /^(?:an|\d+|\d*d\d+|one|two|three|four|five|six|seven|eight|nine|ten|dozen|several|each|every|the|of)$/i;
const METAL = /\b(?:iron|gold|silver|copper|tin|mithral|adamant\w*|metal|raw|mines?|mined|miners?|mining|veins?|carts?|smelt\w*|ingots?|refin\w*|furnace|pickaxes?)\b/i;
function orcs(words: string[], row: string, page: string): string[] {
  if (METAL.test(row)) return words;
  const sure = /\borcs?\b/i.test(page);
  return words.map((word, at) => {
    const ore = /^(o)re(s?)(\W*)$/i.exec(word);
    const before = words[at - 1] ?? "";
    if (!ore || !(sure || ore[2] || /^(?:an|\d+|one|each|every)$/i.test(before)) || (!COUNTED.test(before) && !sure && !/^O/.test(word))) return word;
    return `${ore[1]}rc${ore[2]}${ore[3]}`;
  });
}

// ---- lines that are no words ----

// A word as words are spelled: letters, one case or capitals first, with
// enough vowels in it to be said.
const SPELLED = /^(?:(?:\p{Lu}?\p{Ll}+){1,3}|\p{Lu}+)(?:['\u2019](?:\p{Lu}?\p{Ll}+|\p{Lu}+))*$/u;
const spelled = (word: string) => word.length <= LONGEST && SPELLED.test(word) && (word.length < 4 || (word.match(/[aeiouy\u00e0-\u00ff]|[^\u0000-\u024f]/giu)?.length ?? 0) >= word.length / 5);

// Whether a line of a scan has words on it at all.
export function legible(text: string, { knows, shaped }: Vocabulary): boolean {
  // Rooms' numbers and letters set on a map stand alone.
  const signs = text.replace(/[^\p{L}\p{N}]/gu, "");
  if (!/\p{L}/u.test(signs)) return signs !== "";
  if (/^(?:\p{L}|\d{1,3}\p{L}|\p{L}\d{1,2})$/u.test(signs)) return true;
  let sure = 0;
  let fair = 0;
  let like = false;
  let all = 0;
  for (const piece of text.split(/[\s/=();:,.!?"\u201c\u201d\u2013\u2014-]+/).filter(Boolean)) {
    const word = piece.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    // An initial, an article, a room's letter.
    if (/^\p{L}$/u.test(word)) continue;
    all += piece.length;
    if (/^\d+(?:st|nd|rd|th|ft|gp|sp|cp|xp|hp|lb)?$|^\d*[dD]\d+$/.test(word)) fair += piece.length;
    else if (word.length >= 3 && knows(small(word))) sure += piece.length;
    else if (word.length >= 2 && spelled(word)) {
      const could = word.length >= 4 && shaped(small(word));
      like ||= could;
      fair += could || shaped(small(word)) || (word.length >= 4 && runningText(word)) ? piece.length : piece.length / 2;
    }
  }
  if (!all) return signs.length <= 2;
  if (sure >= all * 0.34) return true;
  // A name nobody knows is spelled like one; a line of marks is not.
  return sure + fair >= all * 0.6 && (sure > 0 || like || runningText(text));
}

// ---- the page ----

// The words the book itself uses over and over: its people and places.
function* bookWords(pages: ReadPage[]): Generator<void, (word: string) => boolean> {
  const seen = new Map<string, number>();
  for (const page of pages) {
    yield;
    for (const run of page.runs) for (const word of run.s.match(/\p{L}[\p{L}'\u2019]+/gu) ?? []) if (spelled(word)) seen.set(small(word), (seen.get(small(word)) ?? 0) + 1);
  }
  return (word) => (seen.get(word) ?? 0) >= 4;
}

// Yields between pages (slices-logic.ts): a scanned hardcover is two seconds
// of work, which in one piece would stop every table on the server.
export function* mendScansWork(pages: ReadPage[], words: Vocabulary): Generator<void, ReadPage[]> {
  if (!pages.some((page) => isScanned(page) && page.runs.length)) return pages;
  const own = yield* bookWords(pages);
  const either: Vocabulary = { ...words, knows: (word) => words.knows(word) || own(word) };
  const out: ReadPage[] = [];
  for (const page of pages) {
    yield;
    out.push(isScanned(page) ? { ...page, runs: mendRuns(page.runs, either) } : page);
  }
  return out;
}

export function mendScans(pages: ReadPage[], words: Vocabulary): ReadPage[] {
  return finish(mendScansWork(pages, words));
}

function mendRuns(runs: Run[], vocabulary: Vocabulary): Run[] {
  const page = runs.map((run) => run.s).join(" ");
  const said = new Map<Run, string>();
  const lost = new Set<Run>();
  for (const { runs: row } of segmentsOf(runs)) {
    // A die's "Id" and its "6" can be two pieces of the page.
    const words = row.map((run) => mendWords(run.s, vocabulary));
    for (let at = 1; at < words.length; at += 1) {
      const joined = mendNumbers(`${words[at - 1]}${words[at]}`);
      if (/(?:^|\s)[Il|]?\s?d$/.test(words[at - 1]) && /^\d/.test(words[at]) && /\dd\d+/.test(joined)) [words[at - 1], words[at]] = [joined, ""];
    }
    // A row set letter by letter is read as the words it spells.
    const line = textOf(row.map((run, at) => ({ ...run, s: words[at] })).filter((run) => run.s));
    if (!setApart(row) && !legible(line, vocabulary)) for (const run of row) lost.add(run);
    const mended = orcs(words.flatMap((each) => each.split(/(?<=\s)|(?=\s)/)).filter((each) => each.trim()), line, page);
    // The words go back to the pieces they came from.
    let next = 0;
    row.forEach((run, at) => {
      const count = words[at].split(/\s+/).filter(Boolean).length;
      let index = 0;
      said.set(run, words[at].replace(/\S+/g, () => mended[next + index++] ?? ""));
      next += count;
    });
  }
  return runs.filter((run) => !lost.has(run) && said.get(run) !== "").map((run) => (said.get(run) === undefined || said.get(run) === run.s ? run : { ...run, s: said.get(run)! }));
}
