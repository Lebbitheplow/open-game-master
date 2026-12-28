import { inkOf, JOINED, LETTERS, runningFigures, type Ink, type KnownLetter } from "./coded-font-logic.ts";

// Draws letters to compare them (coded-font-logic.ts). The canvas comes from
// the caller, so the page and the tests, which have no page, draw alike.

type Pen = {
  font: string;
  fillStyle: unknown;
  clearRect: (x: number, y: number, w: number, h: number) => void;
  fillText: (text: string, x: number, y: number) => void;
  getImageData: (x: number, y: number, w: number, h: number) => { data: ArrayLike<number> };
};

const EM = 64;
export const PAD_WIDTH = 176;
export const PAD_HEIGHT = 128;
const PEN_X = 40;
const BASELINE = 88;

// One shape in a loaded typeface, or null when it draws nothing (a space).
export function drawInk(pen: Pen, family: string, text: string): Ink | null {
  pen.font = `${EM}px "${family}"`;
  pen.fillStyle = "#000";
  pen.clearRect(0, 0, PAD_WIDTH, PAD_HEIGHT);
  pen.fillText(text, PEN_X, BASELINE);
  const { data } = pen.getImageData(0, 0, PAD_WIDTH, PAD_HEIGHT);
  const alpha = new Uint8Array(PAD_WIDTH * PAD_HEIGHT);
  for (let index = 0; index < alpha.length; index += 1) alpha[index] = data[index * 4 + 3];
  return inkOf(alpha, PAD_WIDTH, PAD_HEIGHT, EM, BASELINE);
}

// The typefaces the app ships that letters are compared with: a book serif
// and a plain sans in their weights and slants, and a capitals face for
// titles. `capitals` faces draw small letters as capitals, so only their
// capitals, figures and marks say anything.
export const KNOWN_FACES = [
  { file: "/assets/fonts/book/book-serif.ttf", family: "ogm-known-serif", capitals: false },
  { file: "/assets/fonts/book/book-serif-bold.ttf", family: "ogm-known-serif-bold", capitals: false },
  { file: "/assets/fonts/book/book-serif-italic.ttf", family: "ogm-known-serif-italic", capitals: false },
  { file: "/assets/fonts/book/book-display-bold.ttf", family: "ogm-known-display", capitals: true },
  { file: "/pdfjs/standard_fonts/LiberationSans-Regular.ttf", family: "ogm-known-sans", capitals: false },
  { file: "/pdfjs/standard_fonts/LiberationSans-Bold.ttf", family: "ogm-known-sans-bold", capitals: false },
  { file: "/pdfjs/standard_fonts/LiberationSans-Italic.ttf", family: "ogm-known-sans-italic", capitals: false },
];

export function knownLetters(pen: Pen, families: ReadonlyArray<{ family: string; capitals: boolean }>): KnownLetter[] {
  const out: KnownLetter[] = [];
  for (const { family, capitals } of families) {
    for (const letter of LETTERS) {
      if (capitals && (JOINED.includes(letter) || letter !== letter.toUpperCase())) continue;
      const ink = drawInk(pen, family, letter);
      if (ink) out.push({ letter, ink });
    }
  }
  return [...out, ...runningFigures(out)];
}
