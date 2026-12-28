import { BREAK, DIGIT, foldLetter, PAIR_CLASSES, wordClass } from "./letter-class-logic.ts";
import { LETTER_PAIRS } from "./letter-pairs.ts";

// Books whose fonts do not say which letter each shape stands for. A PDF may
// number its letters as it likes ("T" is 33 because it came first) and is
// meant to carry a table back to real letters. Many "print friendly" PDFs
// made on a Mac or by an old printer driver leave that table out: the book
// looks right on screen, and every reader that lifts its words gets
// "!"#$%#&'" for "The Secret". The shapes themselves are in the file, so
// each one is compared with the same letters in typefaces the app ships,
// and where two look alike (l, I and 1; o, O and 0) the letters that stand
// beside it settle which it is. Pure: the drawing is glyph-ink.ts's.

// A shape's ink: its outline's box shrunk to INK_SIDE squares a side (a unit
// vector, so weight does not count) in its own proportions, the same box
// stretched to fill the square (so a condensed title face still looks like
// its letters), and where that box sits, in ems up from the baseline.
export const INK_SIDE = 16;
export type Ink = { cells: number[]; filled: number[]; top: number; bottom: number; width: number };

export type KnownLetter = { letter: string; ink: Ink };

// Book faces often set figures to run with small letters: 0, 1 and 2 at
// their height, the 1 a small capital I, and 3, 4, 5, 7 and 9 hanging below
// the line. The app's own faces do not, so theirs are moved to match.
export function runningFigures(known: KnownLetter[]): KnownLetter[] {
  const low = (letter: string, ink: Ink): KnownLetter => ({ letter, ink: { ...ink, top: ink.top * 0.7, bottom: ink.bottom * 0.7, width: ink.width * 0.8 } });
  return known.flatMap(({ letter, ink }) => {
    if ("012".includes(letter)) return [low(letter, ink)];
    if (letter === "I") return [low("1", ink)];
    if ("34579".includes(letter)) return [{ letter, ink: { ...ink, top: ink.top - 0.2, bottom: ink.bottom - 0.2 } }];
    return [];
  });
}

// What stands between two shapes: nothing, or a gap the book left by moving
// the pen rather than by drawing a space.
export const GAP = -1;

const PLAIN = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:;!?-()'\"‘’“”–—/&+%*•";
const RARER = "[]=#$@§©®™°×·…½¼¾†_<>|~ÀÁÂÄÇÈÉÊËÌÍÎÏÑÒÓÔÖØÙÚÛÜßàáâäåæçèéêëìíîïñòóôöøùúûüœŒÆ¡¿«»ğışŞİ";
// Joined letters most faces draw as one shape. Not every face the app ships
// has them, so they are drawn as the letters side by side as well.
export const JOINED = ["fi", "fl", "ff", "ffi", "ffl", "tt", "ti", "tti", "ft", "Th"];
export const LETTERS: string[] = [...PLAIN, ...RARER, ...JOINED];
const RARE_COST = new Map<string, number>([...[...RARER].map((letter) => [letter, "[]<>|".includes(letter) ? 0.2 : 0.1] as const), ...JOINED.map((letter) => [letter, 0.03] as const)]);

// From a drawn shape's alpha, row by row. `size` is the em in pixels and
// (originX, baseline) where the pen stood. Nothing drawn is a space: null.
export function inkOf(alpha: ArrayLike<number>, width: number, height: number, size: number, baseline: number): Ink | null {
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (alpha[y * width + x] < 64) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0) return null;
  const w = right - left + 1;
  const h = bottom - top + 1;
  const side = Math.max(w, h);
  // Shrinks the box, sharing each pixel between the four squares nearest it,
  // which blurs a stroke enough to forgive a serif.
  const shrink = (across: number, down: number): number[] => {
    const cells = new Array<number>(INK_SIDE * INK_SIDE).fill(0);
    const offsetX = left - (across - w) / 2;
    const offsetY = top - (down - h) / 2;
    for (let y = top; y <= bottom; y += 1) {
      const cy = ((y + 0.5 - offsetY) / down) * INK_SIDE - 0.5;
      const y0 = Math.floor(cy);
      for (let x = left; x <= right; x += 1) {
        const value = alpha[y * width + x];
        if (!value) continue;
        const cx = ((x + 0.5 - offsetX) / across) * INK_SIDE - 0.5;
        const x0 = Math.floor(cx);
        for (const [gx, gy, share] of [
          [x0, y0, (1 - cx + x0) * (1 - cy + y0)],
          [x0 + 1, y0, (cx - x0) * (1 - cy + y0)],
          [x0, y0 + 1, (1 - cx + x0) * (cy - y0)],
          [x0 + 1, y0 + 1, (cx - x0) * (cy - y0)],
        ] as const) {
          if (gx >= 0 && gy >= 0 && gx < INK_SIDE && gy < INK_SIDE) cells[gy * INK_SIDE + gx] += value * share;
        }
      }
    }
    const length = Math.hypot(...cells) || 1;
    return cells.map((cell) => cell / length);
  };
  // A stroke or a dot stretched to a square is any other: those keep their
  // proportions.
  const slim = Math.min(w, h) < side * 0.28;
  const cells = shrink(side, side);
  return { cells, filled: slim ? cells : shrink(w, h), top: (baseline - top) / size, bottom: (baseline - bottom - 1) / size, width: w / size };
}

// How unlike two shapes are: 0 is the same drawing. `scale` is how much
// larger the book's face is cut than the known one on the same em.
export function unlikeness(shape: Ink, known: Ink, scale = 1): number {
  let own = 0;
  let filled = 0;
  for (let index = 0; index < shape.cells.length; index += 1) {
    own += shape.cells[index] * known.cells[index];
    filled += shape.filled[index] * known.filled[index];
  }
  const dot = Math.max(own, filled - 0.02);
  const placed = Math.abs(shape.top - known.top * scale) + Math.abs(shape.bottom - known.bottom * scale);
  return 1 - dot + placed * 0.9 + Math.abs(shape.width - known.width * scale) * 0.35;
}

// A font's text as the book sets it: the shapes' codes in order, one list a
// run, GAP where the pen moved on by a space.
export type CodedText = number[][];

export type Reading = { letters: Map<number, string>; doubt: number };

const TOP = 24;
// How much the letters beside a shape count against its looks: in full from
// six sightings, and more for a letter seen hundreds of times.
const COMPANY = 0.07;
// A face draws a letter one way: two shapes at one height read as the same
// letter are most likely an a and an o, or a C and a G. (Small capitals draw
// it twice, at two heights.)
const TWICE = 0.07;
const pairCosts = Object.values(LETTER_PAIRS).map((row) => Float64Array.from(row, (letter) => (letter.charCodeAt(0) - 48) / 4));

const isUpper = (letter: string) => letter.length === 1 && letter !== letter.toLowerCase() && letter === letter.toUpperCase();
const isLower = (letter: string) => letter !== letter.toUpperCase();

// Marks that close a word and marks that open one, on the wrong side of a
// letter or a figure, and the signs that hardly ever touch a word: a shape
// read as one of them in the middle of a word is read wrong. 0 when nothing
// is out of place.
const CLOSING = new Set("!?.,:;)]…%”»");
const OPENING = new Set("([“¿¡«");
const SIGNS = new Set("&*•=#$@§|~<>_†·°\\");
const wordy = (letter: string) => wordClass(foldLetter(letter)) !== BREAK;
function markCost(before: string, after: string): number {
  // "and/or" is written now and then; a slash is far more often an l or an
  // i leaning in an italic.
  if ((before === "/" && wordy(after)) || (after === "/" && wordy(before))) return 5;
  if (wordy(after)) {
    if (SIGNS.has(before)) return 7;
    if (!CLOSING.has(before)) return 0;
    return /\d/.test(after) && ".,:".includes(before) ? 3 : 8;
  }
  if (wordy(before)) return OPENING.has(after) || SIGNS.has(after) ? 7 : 0;
  return 0;
}

function pairCost(table: Float64Array, before: string, after: string): number {
  const a = wordClass(foldLetter(before.slice(-1)));
  const b = wordClass(foldLetter(after[0]));
  const misplaced = markCost(before.slice(-1), after[0]);
  if (misplaced) return misplaced;
  // A digit beside a digit is ordinary however rarely the table saw it; one
  // inside a word is not.
  if (a === DIGIT || b === DIGIT) {
    if (a === b) return 1.2;
    return a === BREAK || b === BREAK ? 2 : 6;
  }
  const cost = table[a * PAIR_CLASSES + b];
  // A capital straight after a small letter is a word gone wrong.
  if (a !== BREAK && isLower(before) && isUpper(after)) return cost + 5;
  return cost;
}

// Reads one font: which letter each code stands for, and how far the
// likeliest reading still is from the letters the app knows.
export function readCodes(text: CodedText, inks: Map<number, Ink | null>, known: KnownLetter[]): Reading {
  const letters = new Map<number, string>();
  const counts = new Map<number, number>();
  for (const run of text) for (const code of run) if (code !== GAP) counts.set(code, (counts.get(code) ?? 0) + 1);
  const drawn = [...counts.keys()].filter((code) => {
    if (inks.get(code)) return true;
    letters.set(code, " ");
    return false;
  });
  if (!drawn.length) return { letters, doubt: 1 };

  // The face's cut: the scale at which its shapes sit best on known ones.
  const looksAt = (scale: number) =>
    new Map(
      drawn.map((code) => {
        const best = new Map<string, number>();
        const ink = inks.get(code) as Ink;
        for (const { letter, ink: other } of known) {
          const cost = unlikeness(ink, other, scale) + (RARE_COST.get(letter) ?? 0);
          if (cost < (best.get(letter) ?? Infinity)) best.set(letter, cost);
        }
        return [code, [...best].sort((a, b) => a[1] - b[1]).slice(0, TOP)] as const;
      }),
    );
  let looks = new Map<number, Array<[string, number]>>();
  let least = Infinity;
  for (const scale of [0.8, 0.87, 0.94, 1, 1.07, 1.15]) {
    const tried = looksAt(scale);
    const total = [...tried.values()].reduce((sum, options) => sum + options[0][1], 0);
    if (total < least) {
      least = total;
      looks = tried;
    }
  }

  // The company each code keeps.
  const beside = new Map<number, Map<string, { other: number; after: boolean; count: number }>>();
  const keep = (code: number, other: number, after: boolean) => {
    const seen = beside.get(code) ?? new Map();
    const key = `${other}${after ? ">" : "<"}`;
    const entry = seen.get(key) ?? { other, after, count: 0 };
    entry.count += 1;
    seen.set(key, entry);
    beside.set(code, seen);
  };
  for (const run of text) {
    for (let index = 1; index < run.length; index += 1) {
      if (run[index] !== GAP) keep(run[index], run[index - 1], false);
      if (run[index - 1] !== GAP) keep(run[index - 1], run[index], true);
    }
  }
  const letterOf = (code: number, reading: Map<number, string>) => (code === GAP ? " " : (reading.get(code) ?? " "));
  let chosen: { reading: Map<number, string>; cost: number } | null = null;
  const byUse = [...drawn].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0));
  // Each language from two first guesses: what each shape looks most like,
  // and what letter it looks most like (in a face where most shapes were
  // first taken for figures and marks, the neighbours cannot vote them out).
  const isLetter = (letter: string) => wordClass(foldLetter(letter[0])) < BREAK;
  const guesses = [([letter]: [string, number]) => Boolean(letter), ([letter]: [string, number]) => isLetter(letter)];
  for (const [table, guess] of pairCosts.flatMap((table) => guesses.map((guess) => [table, guess] as const))) {
    const reading = new Map(letters);
    for (const code of drawn) {
      const options = looks.get(code) as Array<[string, number]>;
      reading.set(code, (options.find(guess) ?? options[0])[0]);
    }
    let cost = 0;
    for (let round = 0; round < 8; round += 1) {
      let changed = false;
      cost = 0;
      for (const code of byUse) {
        const company = [...(beside.get(code)?.values() ?? [])];
        const total = company.reduce((sum, entry) => sum + entry.count, 0);
        const weight = total ? (COMPANY * Math.min(1, total / 6) * (1 + Math.log10(Math.max(1, total / 20)))) / total : 0;
        let best: [string, number] = ["", Infinity];
        const height = (inks.get(code) as Ink).top;
        const taken = new Set(drawn.filter((other) => other !== code && Math.abs((inks.get(other) as Ink).top - height) < 0.1).map((other) => reading.get(other)));
        for (const [letter, look] of looks.get(code) as Array<[string, number]>) {
          let kept = 0;
          for (const { other, after, count } of company) {
            const neighbour = other === code ? letter : letterOf(other, reading);
            kept += count * (after ? pairCost(table, letter, neighbour) : pairCost(table, neighbour, letter));
          }
          const sum = look + kept * weight + (taken.has(letter) ? TWICE : 0);
          if (sum < best[1]) best = [letter, sum];
        }
        cost += best[1] * (counts.get(code) ?? 0);
        if (reading.get(code) !== best[0]) {
          reading.set(code, best[0]);
          changed = true;
        }
      }
      if (!changed) break;
    }
    if (!chosen || cost < chosen.cost) chosen = { reading, cost };
  }
  const reading = (chosen as { reading: Map<number, string> }).reading;
  // Set in small capitals, a c, an o and an s are drawn as their capitals are
  // and pass for small letters: among capitals they are capitals.
  for (const code of drawn) {
    const letter = reading.get(code) as string;
    if (!"cosuvwxz".includes(letter)) continue;
    let tall = 0;
    for (const { other, count } of beside.get(code)?.values() ?? []) {
      const neighbour = letterOf(other, reading);
      if (other === code || "cosuvwxz".includes(neighbour.toLowerCase())) continue;
      if (isUpper(neighbour)) tall += count;
      else if (isLower(neighbour)) tall -= count;
    }
    if (tall > 0) reading.set(code, letter.toUpperCase());
  }
  let unlike = 0;
  let uses = 0;
  for (const code of drawn) {
    const count = counts.get(code) ?? 0;
    unlike += count * ((looks.get(code) as Array<[string, number]>).find(([letter]) => letter.toLowerCase() === reading.get(code)?.toLowerCase())?.[1] ?? 1);
    uses += count;
  }
  return { letters: reading, doubt: unlike / uses };
}

// Whether text reads as words at all, in any language: what a font without
// its table gives does not. Letters of other scripts are taken as they come
// (nothing is known here of how Russian or Chinese runs), figures are
// figures, and Latin letters are held against the pairs the app's languages
// use. A few letters are too few to say anything against.
export const runningText = (text: string): boolean => oddness(text) < 4.35;

export function oddness(text: string): number {
  let latin = 0;
  let other = 0;
  let figures = 0;
  let marks = 0;
  for (const letter of text) {
    if (/\s/.test(letter)) continue;
    if (/\d/.test(letter)) figures += 1;
    else if (/\p{Script=Latin}/u.test(letter)) latin += 1;
    else if (/\p{L}|\p{M}/u.test(letter)) other += 1;
    else marks += 1;
  }
  const all = latin + other + figures + marks;
  if (!all || other > all / 2) return 0;
  if (marks > (latin + figures) * 0.8) return 10;
  const classes = [...text].map((letter) => wordClass(foldLetter(letter)));
  let least = Infinity;
  let pairs = 0;
  for (const table of pairCosts) {
    let cost = 0;
    pairs = 0;
    for (let index = 1; index < classes.length; index += 1) {
      const a = classes[index - 1];
      const b = classes[index];
      if (a >= BREAK || b >= BREAK) continue;
      cost += table[a * PAIR_CLASSES + b];
      pairs += 1;
    }
    least = Math.min(least, cost);
  }
  return pairs < 6 ? 0 : least / pairs;
}
