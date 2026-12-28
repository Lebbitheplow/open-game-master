import { GAP, readCodes, runningText, type Ink, type KnownLetter } from "./coded-font-logic.ts";
import { multiply, placeRuns, type RunFrame, type TextItem } from "./page-read-logic.ts";
import { oddCodes, oddLetters } from "./odd-letter-logic.ts";
import type { ReadPage } from "./reading.ts";

// A page's text as the shapes drawn, for the fonts whose letters pdf.js
// cannot name (coded-font-logic.ts): which shape, where, and in what order.
// pdf.js's own text drops what it takes for spaces and cannot be told that
// "$" was one, so the page's drawing steps are walked here instead, the way
// pdf.js's canvas walks them. Pure.

export type TextOps = {
  save: number;
  restore: number;
  transform: number;
  paintFormXObjectBegin: number;
  paintFormXObjectEnd: number;
  beginGroup: number;
  endGroup: number;
  beginText: number;
  setCharSpacing: number;
  setWordSpacing: number;
  setHScale: number;
  setLeading: number;
  setFont: number;
  setTextRise: number;
  moveText: number;
  setLeadingMoveText: number;
  setTextMatrix: number;
  nextLine: number;
  showText: number;
};

type Matrix = [number, number, number, number, number, number];
type Glyph = { originalCharCode?: number; fontChar?: string; unicode?: string; width?: number; isSpace?: boolean; isInFont?: boolean };

// One stretch of a line in one font: the codes drawn, and the frame a
// pdf.js text item has.
export type CodedRun = { font: string; codes: number[]; transform: number[]; width: number };

// What a font draws for each code (null: nothing, a space) and what pdf.js
// takes it for.
export type CodedFont = { shapes: Map<number, string | null>; named: Map<number, string> };

type State = { ctm: Matrix; font: string; size: number; char: number; word: number; stretch: number; leading: number; rise: number; text: Matrix; x: number; y: number; lineX: number; lineY: number };

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
// In ems: a pen movement this wide is a space, and this wide a new cell.
const SPACE_GAP = 0.18;
const CELL_GAP = 1.2;

const matrixOf = (value: unknown): Matrix | null => {
  const list = Array.isArray(value) || ArrayBuffer.isView(value) ? (value as ArrayLike<unknown>) : null;
  if (!list) return null;
  if (list.length === 6) return Array.from(list as ArrayLike<number>) as Matrix;
  return list.length === 1 ? matrixOf(list[0]) : null;
};

export function codedRuns(ops: { fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> }, codes: TextOps, fonts: Map<string, CodedFont>): CodedRun[] {
  const out: CodedRun[] = [];
  let now: State = { ctm: IDENTITY, font: "", size: 0, char: 0, word: 0, stretch: 1, leading: 0, rise: 0, text: IDENTITY, x: 0, y: 0, lineX: 0, lineY: 0 };
  const stack: State[] = [];
  // Where the last run ended, to carry a word on across two drawing steps.
  let last: { run: CodedRun; endX: number; endY: number; em: number } | null = null;
  const move = (x: number, y: number) => {
    now.lineX += x;
    now.lineY += y;
    now.x = now.lineX;
    now.y = now.lineY;
  };
  const frame = (): Matrix => multiply(multiply(now.ctm, now.text), [now.size * now.stretch, 0, 0, now.size, now.x, now.y + now.rise]);

  const show = (glyphs: ArrayLike<Glyph | number>) => {
    const font = fonts.get(now.font) ?? { shapes: new Map(), named: new Map() };
    fonts.set(now.font, font);
    for (let index = 0; index < glyphs.length; index += 1) {
      const glyph = glyphs[index];
      if (typeof glyph === "number") {
        now.x -= (glyph / 1000) * now.size * now.stretch;
        continue;
      }
      const code = glyph?.originalCharCode;
      if (typeof code !== "number") continue;
      if (!font.shapes.has(code)) {
        font.shapes.set(code, glyph.isInFont === false ? null : (glyph.fontChar ?? null));
        font.named.set(code, glyph.unicode ?? "");
      }
      const at = frame();
      const em = Math.hypot(at[0], at[1]) || 1;
      let run: CodedRun | null = null;
      if (last && last.run.font === now.font && last.run.transform.slice(0, 4).every((part, place) => Math.abs(part - at[place]) < em * 0.02)) {
        // How far along the line, and off it, the pen moved since.
        const dx = at[4] - last.endX;
        const dy = at[5] - last.endY;
        const along = (dx * at[0] + dy * at[1]) / (em * em);
        const off = Math.abs(dx * at[1] - dy * at[0]) / (em * em);
        if (off < 0.05 && along > -0.3 && along < CELL_GAP) {
          run = last.run;
          if (along > SPACE_GAP && run.codes[run.codes.length - 1] !== GAP) run.codes.push(GAP);
        }
      }
      if (!run) {
        run = { font: now.font, codes: [], transform: at, width: 0 };
        out.push(run);
      }
      run.codes.push(code);
      now.x += ((glyph.width ?? 0) / 1000) * now.size * now.stretch;
      const end = frame();
      run.width = Math.hypot(end[4] - run.transform[4], end[5] - run.transform[5]);
      last = { run, endX: end[4], endY: end[5], em };
      now.x += (now.char + (glyph.isSpace ? now.word : 0)) * now.stretch;
      // Letters set apart one by one are still one word.
      if (now.char) {
        const spaced = frame();
        last.endX = spaced[4];
        last.endY = spaced[5];
      }
    }
  };

  for (let index = 0; index < ops.fnArray.length; index += 1) {
    const fn = ops.fnArray[index];
    const args = (ops.argsArray[index] ?? []) as unknown[];
    const number = Number(args[0]) || 0;
    if (fn === codes.save) stack.push({ ...now });
    else if (fn === codes.restore || fn === codes.paintFormXObjectEnd || fn === codes.endGroup) now = stack.pop() ?? now;
    else if (fn === codes.transform) now.ctm = multiply(now.ctm, matrixOf(args) ?? IDENTITY);
    else if (fn === codes.paintFormXObjectBegin || fn === codes.beginGroup) {
      stack.push({ ...now });
      const matrix = matrixOf(fn === codes.beginGroup ? (args[0] as { matrix?: unknown } | undefined)?.matrix : args[0]);
      if (matrix) now.ctm = multiply(now.ctm, matrix);
    } else if (fn === codes.beginText) {
      now.text = IDENTITY;
      now.x = now.y = now.lineX = now.lineY = 0;
    } else if (fn === codes.setCharSpacing) now.char = number;
    else if (fn === codes.setWordSpacing) now.word = number;
    else if (fn === codes.setHScale) now.stretch = number / 100;
    else if (fn === codes.setLeading) now.leading = number;
    else if (fn === codes.setTextRise) now.rise = number;
    else if (fn === codes.setFont) {
      now.font = String(args[0]);
      now.size = Number(args[1]) || 0;
    } else if (fn === codes.moveText) move(number, Number(args[1]) || 0);
    else if (fn === codes.setLeadingMoveText) {
      now.leading = -(Number(args[1]) || 0);
      move(number, Number(args[1]) || 0);
    } else if (fn === codes.setTextMatrix) {
      now.text = matrixOf(args) ?? IDENTITY;
      now.x = now.y = now.lineX = now.lineY = 0;
    } else if (fn === codes.nextLine) move(0, -now.leading);
    else if (fn === codes.showText && now.font && now.size) show((args[0] ?? []) as ArrayLike<Glyph | number>);
  }
  return out;
}

// What a font came to: its letters found, its text left as pdf.js gave it,
// its one or two misnamed letters put right (odd-letter-logic.ts),
// or lost (codes no shape explains, which are worse than nothing).
export type Verdict = { kind: "read"; letters: Map<number, string> } | { kind: "kept" } | { kind: "mended"; letters: Map<number, string> } | { kind: "lost" };

// How far from any letter the app knows a face may be and still be believed.
const MOST_DOUBT = 0.24;

const spell = (runs: CodedRun[], letterOf: (code: number) => string) => runs.map((run) => run.codes.map((code) => (code === GAP ? " " : letterOf(code))).join("")).join("\n");

// A handful of shapes is a set of bullets, not a font of letters.
export const namesItsLetters = (runs: CodedRun[], font: CodedFont): boolean => font.shapes.size < 5 || runningText(spell(runs, (code) => font.named.get(code) ?? ""));

export function judgeFont(runs: CodedRun[], font: CodedFont, inkFor: (shape: string) => Ink | null, known: KnownLetter[]): Verdict {
  const inks = new Map([...font.shapes].map(([code, shape]) => [code, shape === null ? null : inkFor(shape)]));
  const reading = readCodes(runs.map((run) => run.codes), inks, known);
  // Shapes that are what the book called them after all (a page of dots and
  // figures reads oddly and is no worse for it).
  let uses = 0;
  let agreed = 0;
  for (const run of runs) {
    for (const code of run.codes) {
      if (code === GAP) continue;
      uses += 1;
      if (reading.letters.get(code) === font.named.get(code)) agreed += 1;
    }
  }
  if (agreed >= uses * 0.6) return { kind: "kept" };
  const read = spell(runs, (code) => reading.letters.get(code) ?? "");
  if (reading.doubt > MOST_DOUBT || !runningText(read)) return { kind: "lost" };
  return { kind: "read", letters: reading.letters };
}

export function itemOf(run: CodedRun, letters: Map<number, string>): TextItem {
  const str = run.codes.map((code) => (code === GAP ? " " : (letters.get(code) ?? ""))).join("");
  return { str: str.replace(/ {2,}/g, " "), transform: run.transform, width: run.width, fontName: run.font };
}

// What draws a book's shapes: the page's canvas, or the tests' own.
export type ShapeDrawer = {
  // Asked once, before the first font that needs its shapes read.
  ready: () => Promise<void>;
  // Whether the book's font can be drawn here (one drawn in steps of its own,
  // or refused by the engine, cannot).
  canDraw: (font: string) => boolean;
  ink: (font: string, shape: string) => Ink | null;
  known: () => KnownLetter[];
};

// A book being read, watching for fonts that do not name their letters. A
// page set in one is held back until the whole book has been seen, since a
// letter is told by the company it keeps; every other page goes on as it
// was read.
const SAMPLE = 4_000;
const ENOUGH = 40;

export function codedBook() {
  const fonts = new Map<string, CodedFont>();
  const samples = new Map<string, string>();
  const held = new Map<number, { page: ReadPage; items: TextItem[]; runs: CodedRun[]; frame: RunFrame }>();
  const clear = (font: string) => {
    const sample = samples.get(font) ?? "";
    return sample.replace(/\s/g, "").length >= ENOUGH && runningText(sample);
  };
  // Whether a run draws a letter its font may name wrongly.
  const odd = (run: CodedRun) => {
    const font = fonts.get(run.font);
    if (!font) return false;
    const codes = oddCodes(font);
    return codes.length > 0 && run.codes.some((code) => codes.includes(code));
  };
  return {
    // Takes a page as it is read. True when it is held back.
    take(page: ReadPage, items: TextItem[], ops: { fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> }, codes: TextOps, frame: RunFrame): boolean {
      const used = new Set<string>();
      for (const item of items) {
        if (!item.str?.trim()) continue;
        used.add(item.fontName);
        const sample = samples.get(item.fontName) ?? "";
        if (sample.length < SAMPLE) samples.set(item.fontName, `${sample} ${item.str}`);
      }
      const runs = codedRuns(ops, codes, fonts);
      if ([...used].every(clear) && !runs.some((run) => odd(run))) return false;
      held.set(page.n, { page, items, runs, frame });
      return true;
    },
    // The pages held back, in order, with the words their shapes spell.
    async mend(drawer: ShapeDrawer, pause: () => Promise<void> = async () => undefined): Promise<ReadPage[]> {
      const runsOf = new Map<string, CodedRun[]>();
      for (const { runs } of held.values()) {
        for (const run of runs) {
          const list = runsOf.get(run.font);
          if (list) list.push(run);
          else runsOf.set(run.font, [run]);
        }
      }
      let known: KnownLetter[] | null = null;
      const verdicts = new Map<string, Verdict>();
      for (const [id, runs] of runsOf) {
        const font = fonts.get(id);
        const clean = font ? namesItsLetters(runs, font) : true;
        if (!font || (clean && !oddCodes(font).length)) continue;
        if (!known) {
          await drawer.ready();
          known = drawer.known();
        }
        if (clean) {
          const letters = known.length && drawer.canDraw(id) ? oddLetters(runs, font, (shape) => drawer.ink(id, shape), known) : new Map<number, string>();
          if (letters.size) verdicts.set(id, { kind: "mended", letters: new Map([...font.named].map(([code, name]) => [code, letters.get(code) ?? (/^\s*$/.test(name) ? " " : name)])) });
          await pause();
          continue;
        }
        verdicts.set(id, known.length && drawer.canDraw(id) ? judgeFont(runs, font, (shape) => drawer.ink(id, shape), known) : { kind: "lost" });
        await pause();
      }
      const kindOf = (font: string) => verdicts.get(font)?.kind ?? "kept";
      const out = [...held.values()].map(({ page, items, runs, frame }): ReadPage => {
        const kinds = new Set(runs.map((run) => kindOf(run.font)));
        if (!kinds.has("read") && !kinds.has("lost") && !kinds.has("mended")) return page;
        const spelled = runs.flatMap((run) => {
          const verdict = verdicts.get(run.font);
          return verdict?.kind === "read" || verdict?.kind === "mended" ? [itemOf(run, verdict.letters)] : [];
        });
        return {
          ...page,
          runs: placeRuns([...items.filter((item) => kindOf(item.fontName) === "kept"), ...spelled], frame),
          ...(kinds.has("lost") ? { lettering: "lost" as const } : kinds.has("read") ? { lettering: "shapes" as const } : {}),
        };
      });
      held.clear();
      return out.sort((a, b) => a.n - b.n);
    },
  };
}
