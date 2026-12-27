import type { CodedFont, CodedRun } from "./coded-text-logic.ts";
import { JOINED, unlikeness, type Ink, type KnownLetter } from "./coded-font-logic.ts";

// One letter a font names wrongly among many it names right. Typefaces draw
// an "f" before an "i" or an "l" as a shape of its own, and some programs
// (a Mac's print to PDF among them) leave that one shape out of the table
// that says which letter each is. A reader then takes the shape's own
// number for a letter: "find" is "2ind", "flooded" is "2looded", in every
// line of the book. The shape says which letter it is. Pure.

// The codes to look at twice. In a font that numbers its letters its own
// way ("T" is 33), a code that names itself was most likely never named; so
// was one that names nothing at all.
export function oddCodes(font: CodedFont): number[] {
  const drawn = [...font.named].filter(([code]) => font.shapes.get(code) !== null && font.shapes.get(code) !== undefined);
  if (drawn.length < 8) return [];
  const itself = drawn.filter(([code, name]) => name.length === 1 && name.charCodeAt(0) === code);
  const nameless = drawn.filter(([, name]) => /^[\u0000-\u0008\u000e-\u001f\ufffd]?$/.test(name)).map(([code]) => code);
  return [...(itself.length <= drawn.length * 0.35 ? itself.map(([code]) => code) : []), ...nameless];
}

// How far from a letter a face the app does not have may draw it.
const MOST_DOUBT = 0.2;
// How much better than the letter the book claims another has to fit.
const MARGIN = 0.05;
const LETTER = /^\p{L}+$/u;
// Drawn alike in any face: the shape alone never settles these.
const ALIKE = ["5Ss", "0OoQD", "1lI|i", "2Zz", "8B", "69", "vV", "wW", "cC", "xX", "uU", "pP", "kK"];
const alike = (a: string, b: string) => a.toLowerCase() === b.toLowerCase() || ALIKE.some((group) => group.includes(a) && group.includes(b));

// Whether a code stands in words: beside a small letter most of the time. A
// figure beside figures is a figure.
function inWords(code: number, runs: CodedRun[], font: CodedFont): boolean {
  const small = (other: number | undefined) => other !== undefined && /^\p{Ll}+$/u.test(font.named.get(other) ?? "");
  let uses = 0;
  let beside = 0;
  for (const run of runs) {
    run.codes.forEach((each, index) => {
      if (each !== code) return;
      uses += 1;
      if (small(run.codes[index + 1]) || small(run.codes[index - 1])) beside += 1;
    });
  }
  return beside >= uses * 0.7;
}

// The odd codes that are plainly another letter, with the letter each is.
export function oddLetters(runs: CodedRun[], font: CodedFont, inkFor: (shape: string) => Ink | null, known: KnownLetter[]): Map<number, string> {
  const out = new Map<number, string>();
  const odd = oddCodes(font).filter((code) => inWords(code, runs, font));
  if (!odd.length) return out;
  const inkOf = (code: number) => {
    const shape = font.shapes.get(code);
    return shape ? inkFor(shape) : null;
  };
  // The font's own letters are the best to compare with, and say how large
  // the face is cut beside the ones the app ships.
  const own: KnownLetter[] = [];
  const ratios: number[] = [];
  for (const [code, letter] of font.named) {
    if (odd.includes(code) || !/^[\p{L}\d]$/u.test(letter)) continue;
    const ink = inkOf(code);
    if (!ink) continue;
    own.push({ letter, ink });
    const same = known.find((entry) => entry.letter === letter);
    if (same && same.ink.top > 0.2) ratios.push(ink.top / same.ink.top);
  }
  if (own.length < 6) return out;
  ratios.sort((a, b) => a - b);
  const scale = ratios[Math.floor(ratios.length / 2)] ?? 1;
  const others = known.filter(({ letter }) => LETTER.test(letter) || /^\d$/.test(letter));
  for (const code of odd) {
    const ink = inkOf(code);
    if (!ink) continue;
    const claimed = font.named.get(code) ?? "";
    let best = { letter: "", cost: Infinity };
    let claim = Infinity;
    const weigh = (entry: KnownLetter, cost: number) => {
      if (entry.letter === claimed) claim = Math.min(claim, cost);
      else if (cost < best.cost) best = { letter: entry.letter, cost };
    };
    for (const entry of own) weigh(entry, unlikeness(ink, entry.ink));
    for (const entry of others) weigh(entry, unlikeness(ink, entry.ink, scale) + 0.03 + (JOINED.includes(entry.letter) ? 0.02 : 0));
    if (!alike(best.letter, claimed) && best.cost <= MOST_DOUBT && best.cost + MARGIN < claim) out.set(code, best.letter);
  }
  return out;
}
