import { labelFences } from "../dm/lore-fences-logic.ts";
import type { Flow, Op } from "./book-flow.ts";
import { PAPER, type BookLook } from "./book-look-logic.ts";
import { proseBlocks, type FontName, type RGB, type Span } from "./book-type.ts";

// The adventure book's look, and the small pieces every section is built
// from: prose, headings, a labelled line, a picture, a shaded box. The
// palette is ink on warm paper with the look's own colour for titles
// (book-look-logic.ts), dark enough to print well in colour and in grey.

export const INK: RGB = [0.13, 0.11, 0.1];
export const MUTED: RGB = [0.4, 0.35, 0.3];
export { PAPER };
export const SIDEBAR: RGB = [0.945, 0.888, 0.775];
export const STAT_FILL: RGB = [0.992, 0.957, 0.88];
export const PARCHMENT: RGB = [0.955, 0.915, 0.815];

export const BODY = 9.6;
export const LEADING = 12.8;

export type T = (key: string, vars?: Record<string, string | number>) => string;

export type Writer = {
  flow: Flow;
  t: T;
  // Where the last pass put each anchor, as page indexes: what "page 12"
  // and the contents page read.
  refs: Map<string, number>;
  contents: Array<{ id: string; title: string; level: 1 | 2 }>;
  locale: string;
  look: BookLook;
  // Called before a new chapter takes a page of its own.
  onChapterEnd?: () => void;
};

export const span = (text: string, font: FontName = "serif", size = BODY, color: RGB = INK): Span => ({ text, font, size, color });

// "page 12", or nothing on the first pass, before anything has a page.
export function pageOf(w: Writer, id: string): string {
  const index = w.refs.get(id);
  return index === undefined ? "" : w.t("page {page}", { page: index + 1 });
}

// A paragraph's first letter three lines tall, when the display face has it
// and the words run long enough to stand round it.
const DROP_LINES = 3;
const DROP_LENGTH = 180;
function dropCap(w: Writer, spans: Span[], size: number, leading: number): boolean {
  const first = spans[0];
  const letter = first?.text.match(/^\p{Lu}/u)?.[0];
  const face = w.flow.faces.displayBold;
  if (!letter || !face.covers(letter.codePointAt(0)!) || w.flow.aside || spans.reduce((sum, part) => sum + part.text.length, 0) < DROP_LENGTH) return false;
  // Capitals stand 0.7 of their size: from the first line's top to the
  // third line's baseline.
  const cap = (leading * (DROP_LINES - 1) + size * 0.7) / 0.7;
  const width = face.widthOf(letter, cap) + 5;
  w.flow.text([{ ...first, text: first.text.slice(letter.length) }, ...spans.slice(1)], leading, {
    align: "justify",
    keep: DROP_LINES + 1,
    drop: { count: DROP_LINES, width },
    onLine: (index, baseline) => {
      if (index === 0) w.flow.op({ k: "text", x: w.flow.x, y: baseline - leading * (DROP_LINES - 1), text: letter, font: "displayBold", size: cap, color: w.look.title });
    },
  });
  return true;
}

export function prose(w: Writer, text: string, options: { size?: number; color?: RGB; italic?: boolean; after?: number; dropCap?: boolean } = {}): void {
  const size = options.size ?? BODY;
  const leading = size * (LEADING / BODY);
  for (const [at, block] of proseBlocks(labelFences(text, w.t)).entries()) {
    if (at > 0) w.flow.stop();
    const spans = block.marks.map((mark) =>
      span(mark.text, mark.bold ? "bold" : mark.italic || options.italic ? "italic" : "serif", size, options.color ?? INK),
    );
    if (block.kind === "h") {
      w.flow.need(leading * 3);
      w.flow.text(spans.map((part) => ({ ...part, font: "bold" as const, color: w.look.title })), leading);
      continue;
    }
    if (block.kind === "li") {
      const indent = 11;
      w.flow.text(spans, leading, {
        indent,
        align: "left",
        onLine: (index, baseline) => {
          if (index === 0) w.flow.op({ k: "text", x: w.flow.x, y: baseline, text: block.bullet, font: "bold", size, color: w.look.title });
        },
      });
      w.flow.advance(1.5);
      continue;
    }
    if (!(options.dropCap && at === 0 && dropCap(w, spans, size, leading))) w.flow.text(spans, leading, { align: "justify" });
    w.flow.advance(options.after ?? 4);
  }
}

// A heading inside a chapter, kept with the start of what follows it.
// `under`: how tall the picture right below is, so a name never stands at the
// foot of a column with its map at the top of the next.
export function heading(w: Writer, text: string, options: { level?: 2 | 3; anchor?: string; contents?: boolean; under?: number } = {}): void {
  const level = options.level ?? 2;
  const size = level === 2 ? 14 : 11;
  const leading = size * 1.2;
  w.flow.stop();
  w.flow.need(leading + Math.max(LEADING * 4, options.under ?? 0) + (level === 2 ? 8 : 4));
  w.flow.advance(level === 2 ? 6 : 3);
  if (options.anchor) {
    w.flow.anchor(options.anchor);
    if (options.contents) w.contents.push({ id: options.anchor, title: text, level: 2 });
  }
  w.flow.text([span(text, level === 2 ? "displayBold" : "bold", size, w.look.title)], leading, { align: "left", keep: 1 });
  if (level === 2) {
    ornamentRule(w, w.flow.x, w.flow.y + 1.5, w.flow.width, { at: "start" });
    w.flow.advance(6);
  } else {
    w.flow.advance(1.5);
  }
  w.flow.keepWithNext();
}

// "Who: Ser Aldric" with its label in bold.
export function labelled(w: Writer, label: string, text: string, options: { size?: number } = {}): void {
  if (!text.trim()) return;
  const size = options.size ?? BODY;
  w.flow.text([span(`${label} `, "bold", size), span(text, "serif", size)], size * (LEADING / BODY), { align: "left" });
  w.flow.advance(1.5);
}

// A picture at the column's width, no taller than `maxHeight`, in a thin
// frame, with its caption under it.
type PictureOptions = { maxHeight?: number; caption?: string; width?: number };

function pictureBox(w: Writer, src: string, options: PictureOptions): { width: number; height: number; needs: number } | null {
  const size = src ? w.flow.imageSize(src) : null;
  if (!size || !size.width || !size.height) return null;
  const scale = Math.min((options.width ?? w.flow.width) / size.width, (options.maxHeight ?? 230) / size.height);
  const height = size.height * scale;
  return { width: size.width * scale, height, needs: height + (options.caption ? 12 : 0) + 8 };
}

export const pictureNeeds = (w: Writer, src: string, options: PictureOptions = {}): number => pictureBox(w, src, options)?.needs ?? 0;

export function picture(w: Writer, src: string, options: PictureOptions = {}): void {
  const box = pictureBox(w, src, options);
  if (!box) return;
  const { width, height } = box;
  w.flow.need(box.needs);
  const x = w.flow.x + (w.flow.width - width) / 2;
  w.flow.advance(2);
  w.flow.op({ k: "image", src, x, y: w.flow.y - height, w: width, h: height, fit: "contain" });
  w.flow.op({ k: "rect", x, y: w.flow.y - height, w: width, h: height, stroke: w.look.rule, width: 0.6 });
  w.flow.advance(height + 3);
  if (options.caption) {
    w.flow.text([span(options.caption, "italic", 8, MUTED)], 10, { align: "center", keep: 1 });
  }
  w.flow.advance(4);
}

// A lozenge, its middle at (x, y).
export function lozenge(w: Writer, x: number, y: number, r: number, fill: RGB = w.look.rule): void {
  w.flow.op({ k: "path", d: `M 0 ${-r} L ${r} 0 L 0 ${r} L ${-r} 0 Z`, x, y, fill });
}

// A rule with a lozenge set in it, at its start or its middle.
export function ornamentRule(w: Writer, x: number, y: number, width: number, options: { at?: "start" | "middle"; weight?: number; color?: RGB } = {}): void {
  const weight = options.weight ?? 0.8;
  const color = options.color ?? w.look.rule;
  const r = 1.6 + weight * 1.2;
  const line = (x1: number, x2: number) => w.flow.op({ k: "line", x1, y1: y, x2, y2: y, color, width: weight });
  if (options.at === "middle") {
    const middle = x + width / 2;
    line(x, middle - r * 3);
    line(middle + r * 3, x + width);
    lozenge(w, middle, y, r, color);
    lozenge(w, middle - r * 2.1, y, r * 0.45, color);
    lozenge(w, middle + r * 2.1, y, r * 0.45, color);
    return;
  }
  lozenge(w, x + r, y, r, color);
  line(x + r * 2.6, x + width);
}

// A corner piece in each corner of the page: one painting mirrored into all
// four, or a lower one of its own the right way up.
export function cornerOps(geometry: { width: number; height: number }, corner: string | undefined, lower: string | undefined, inset: number, size: number): Op[] {
  if (!corner) return [];
  const right = geometry.width - inset - size;
  const top = geometry.height - inset - size;
  const at = (src: string, x: number, y: number, flip?: "x" | "y" | "xy"): Op => ({ k: "image", src, x, y, w: size, h: size, fit: "contain", flip });
  return [
    at(corner, inset, top),
    at(corner, right, top, "x"),
    ...(lower ? [at(lower, inset, inset), at(lower, right, inset, "x")] : [at(corner, inset, inset, "y"), at(corner, right, inset, "xy")]),
  ];
}

export function corners(w: Writer, corner: string | undefined, lower: string | undefined, inset: number, size: number): void {
  for (const op of cornerOps(w.flow.geometry, corner, lower, inset, size)) w.flow.op(op);
}

export function sidebar(w: Writer, title: string, write: () => void, fill: RGB = SIDEBAR): void {
  w.flow.stop();
  w.flow.advance(3);
  w.flow.box({ fill, pad: 8, stroke: w.look.rule, studs: true }, () => {
    if (title) {
      w.flow.text([span(title, "displayBold", 10.5, w.look.title)], 13, { align: "left", keep: 1 });
      w.flow.advance(2);
    }
    write();
  });
  w.flow.advance(6);
}

// The thin wedge a stat block draws between its parts.
export function taper(w: Writer): void {
  const x = w.flow.x;
  const width = w.flow.width;
  w.flow.need(6);
  const y = w.flow.y - 3;
  w.flow.op({ k: "path", d: `M 0 0 L ${width} 1.1 L 0 2.2 Z`, x, y: y + 1.1, fill: w.look.title });
  w.flow.advance(6);
}
