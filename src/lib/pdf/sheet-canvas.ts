import type { Op, Page } from "@/lib/book/book-flow";
import type { BookLook } from "@/lib/book/book-look-logic";
import { breakLines, type Faces, type FontName, type RGB } from "@/lib/book/book-type";
import type { Locale } from "@/lib/i18n/translate";
import { INK, STAT_FILL } from "@/lib/book/book-style";

// The printed sheet as a list of what to draw and which fields to lay where,
// so the layout runs in a test without a PDF (the book's own way,
// src/lib/book/book-flow.ts). character-sheet-pdf.ts turns the list into
// pages.

export type Align = "left" | "center" | "right";

export type FieldOp =
  | { k: "field"; x: number; y: number; w: number; h: number; text: string; size: number; align: Align; multiline: boolean; font: FontName; color: RGB }
  | { k: "tick"; x: number; y: number; size: number; on: boolean };

export type SheetPage = Page & { fields: FieldOp[] };

const CAPTION = 6.2;

// What a form reader sets a line of its own in, near enough to know whether
// the words fit.
const FIELD_LEADING = 1.18;

export class SheetCanvas {
  readonly page: SheetPage;
  readonly faces: Faces;
  readonly look: BookLook;
  readonly locale: Locale;

  constructor(faces: Faces, look: BookLook, locale: Locale, head: string, opening = false) {
    this.faces = faces;
    this.look = look;
    this.locale = locale;
    this.page = { kind: "body", under: [], ops: [], fields: [], head, opening };
  }

  op(op: Op): void {
    this.page.ops.push(op);
  }

  // Words on the paper itself: a heading or a caption, made smaller until it
  // fits its room, since "Trefferwürfel" is longer than "Hit dice".
  words(text: string, x: number, y: number, options: { size?: number; font?: FontName; color?: RGB; align?: Align; room?: number } = {}): number {
    const font = options.font ?? "serif";
    const color = options.color ?? INK;
    let size = options.size ?? 8;
    const set = (at: number) => breakLines(this.faces, [{ text, font, size: at, color }], { width: 1e6 })[0];
    let line = set(size);
    while (line && options.room && line.width > options.room && size > 3.4) {
      size -= 0.25;
      line = set(size);
    }
    if (!line) return 0;
    const left = x - line.width * (options.align === "center" ? 0.5 : options.align === "right" ? 1 : 0);
    for (const piece of line.pieces) {
      this.op({ k: "text", x: left + piece.x, y, text: piece.text, font: piece.font, size: piece.size, color: piece.color });
    }
    return line.width;
  }

  caption(text: string, x: number, y: number, options: { align?: Align; room?: number; size?: number } = {}): void {
    this.words(text.toLocaleUpperCase(this.locale), x, y, { size: CAPTION, font: "display", color: this.look.label, ...options });
  }

  // A caption on one line while it fits at a size that reads, else on two
  // ("Jets de sauvegarde contre la mort").
  captions(text: string, x: number, y: number, room: number, size: number): void {
    const said = text.toLocaleUpperCase(this.locale);
    const set = (at: number) => breakLines(this.faces, [{ text: said, font: "display", size: at, color: INK }], { width: room });
    if (set(5).length < 2) return this.caption(text, x, y, { room, size });
    const lines = set(4.4);
    lines.slice(0, 2).forEach((line, index) => this.caption(line.pieces.map((piece) => piece.text).join(" "), x, y + 2.8 - index * 4.7, { room, size: 4.4 }));
  }

  // A light plate on the paper, with the look's own rule round it and a small
  // lozenge on each corner.
  plate(x: number, y: number, w: number, h: number, options: { studs?: boolean; opacity?: number } = {}): void {
    this.op({ k: "rect", x, y, w, h, fill: STAT_FILL, opacity: options.opacity ?? 0.9 });
    this.op({ k: "rect", x, y, w, h, stroke: this.look.rule, width: 0.7 });
    if (options.studs === false) return;
    for (const cx of [x, x + w]) {
      for (const cy of [y, y + h]) this.op({ k: "path", d: "M 0 -2.4 L 2.4 0 L 0 2.4 L -2.4 0 Z", x: cx, y: cy, fill: this.look.rule });
    }
  }

  // A plate with its title set over a rule. Answers the y under the title.
  panel(x: number, y: number, w: number, h: number, title: string): number {
    this.plate(x, y, w, h);
    const top = y + h;
    this.words(title, x + 7, top - 12, { size: 9.5, font: "displayBold", color: this.look.title, room: w - 14 });
    this.rule(x + 7, top - 16, w - 14, this.look.rule, 0.6);
    return top - 17;
  }

  rule(x: number, y: number, w: number, color: RGB = this.look.rule, width = 0.4, opacity = 1): void {
    this.op({ k: "line", x1: x, y1: y, x2: x + w, y2: y, color, width, opacity });
  }

  // A value the reader may write over, made smaller until it fits. A value
  // too long for its room at the smallest readable size is cut with an
  // ellipsis, and the answer says so: the pages after carry it whole.
  field(x: number, y: number, w: number, h: number, text: string, options: { size?: number; least?: number; align?: Align; multiline?: boolean; font?: FontName; color?: RGB } = {}): boolean {
    const font = options.font ?? "serif";
    const least = options.least ?? 6;
    const multiline = options.multiline ?? false;
    let size = options.size ?? 9;
    // The reader keeps a couple of points clear on each side.
    const room = w - 5;
    const lines = (at: number, words: string) => words.split("\n").flatMap((line) => breakLines(this.faces, [{ text: line, font, size: at, color: INK }], { width: room }).map((set) => set.width));
    const fits = (at: number, words: string) => {
      if (multiline) return lines(at, words).length * at * FIELD_LEADING <= h - 4;
      return (breakLines(this.faces, [{ text: words, font, size: at, color: INK }], { width: 1e6 })[0]?.width ?? 0) <= room;
    };
    while (size > least && !fits(size, text)) size -= 0.25;
    let shown = text;
    const whole = fits(size, text);
    if (!whole) {
      let [low, high] = [0, text.length];
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (fits(size, `${text.slice(0, middle).trimEnd()}...`)) low = middle;
        else high = middle - 1;
      }
      shown = `${text.slice(0, low).trimEnd()}...`;
    }
    this.page.fields.push({ k: "field", x, y, w, h, text: shown, size, align: options.align ?? "left", multiline, font, color: options.color ?? INK });
    return whole;
  }

  tick(x: number, y: number, size: number, on: boolean): void {
    this.page.fields.push({ k: "tick", x, y, size, on });
  }
}
