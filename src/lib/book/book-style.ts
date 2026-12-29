import { labelFences } from "../dm/lore-fences-logic.ts";
import type { Flow } from "./book-flow.ts";
import { proseBlocks, type FontName, type RGB, type Span } from "./book-type.ts";

// The adventure book's look, and the small pieces every section is built
// from: prose, headings, a labelled line, a picture, a shaded box. The
// palette is ink on warm paper with a deep red for titles, which prints
// well in colour and in grey.

export const INK: RGB = [0.13, 0.11, 0.1];
export const RED: RGB = [0.5, 0.13, 0.08];
export const GOLD: RGB = [0.66, 0.5, 0.2];
export const MUTED: RGB = [0.4, 0.35, 0.3];
export const PAPER: RGB = [0.988, 0.972, 0.935];
export const SIDEBAR: RGB = [0.93, 0.895, 0.8];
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
};

export const span = (text: string, font: FontName = "serif", size = BODY, color: RGB = INK): Span => ({ text, font, size, color });

// "page 12", or nothing on the first pass, before anything has a page.
export function pageOf(w: Writer, id: string): string {
  const index = w.refs.get(id);
  return index === undefined ? "" : w.t("page {page}", { page: index + 1 });
}

export function prose(w: Writer, text: string, options: { size?: number; color?: RGB; italic?: boolean; after?: number } = {}): void {
  const size = options.size ?? BODY;
  const leading = size * (LEADING / BODY);
  for (const block of proseBlocks(labelFences(text, w.t))) {
    const spans = block.marks.map((mark) =>
      span(mark.text, mark.bold ? "bold" : mark.italic || options.italic ? "italic" : "serif", size, options.color ?? INK),
    );
    if (block.kind === "h") {
      w.flow.need(leading * 3);
      w.flow.text(spans.map((part) => ({ ...part, font: "bold" as const, color: RED })), leading);
      continue;
    }
    if (block.kind === "li") {
      const indent = 11;
      w.flow.text(spans, leading, {
        indent,
        align: "left",
        onLine: (index, baseline) => {
          if (index === 0) w.flow.op({ k: "text", x: w.flow.x, y: baseline, text: block.bullet, font: "bold", size, color: RED });
        },
      });
      w.flow.advance(1.5);
      continue;
    }
    w.flow.text(spans, leading, { align: "justify" });
    w.flow.advance(options.after ?? 4);
  }
}

// A heading inside a chapter, kept with the start of what follows it.
export function heading(w: Writer, text: string, options: { level?: 2 | 3; anchor?: string; contents?: boolean } = {}): void {
  const level = options.level ?? 2;
  const size = level === 2 ? 14 : 11;
  const leading = size * 1.2;
  w.flow.need(leading + LEADING * 4 + (level === 2 ? 8 : 4));
  w.flow.advance(level === 2 ? 6 : 3);
  if (options.anchor) {
    w.flow.anchor(options.anchor);
    if (options.contents) w.contents.push({ id: options.anchor, title: text, level: 2 });
  }
  w.flow.text([span(text, level === 2 ? "displayBold" : "bold", size, RED)], leading, { align: "left", keep: 1 });
  if (level === 2) {
    w.flow.op({ k: "line", x1: w.flow.x, y1: w.flow.y + 2, x2: w.flow.x + w.flow.width, y2: w.flow.y + 2, color: GOLD, width: 0.8 });
    w.flow.advance(5);
  } else {
    w.flow.advance(1.5);
  }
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
export function picture(w: Writer, src: string, options: { maxHeight?: number; caption?: string; width?: number } = {}): void {
  const size = src ? w.flow.imageSize(src) : null;
  if (!size || !size.width || !size.height) return;
  const maxWidth = options.width ?? w.flow.width;
  const maxHeight = options.maxHeight ?? 230;
  const scale = Math.min(maxWidth / size.width, maxHeight / size.height);
  const width = size.width * scale;
  const height = size.height * scale;
  const captionHeight = options.caption ? 12 : 0;
  w.flow.need(height + captionHeight + 8);
  const x = w.flow.x + (w.flow.width - width) / 2;
  w.flow.advance(2);
  w.flow.op({ k: "image", src, x, y: w.flow.y - height, w: width, h: height, fit: "contain" });
  w.flow.op({ k: "rect", x, y: w.flow.y - height, w: width, h: height, stroke: GOLD, width: 0.6 });
  w.flow.advance(height + 3);
  if (options.caption) {
    w.flow.text([span(options.caption, "italic", 8, MUTED)], 10, { align: "center", keep: 1 });
  }
  w.flow.advance(4);
}

export function sidebar(w: Writer, title: string, write: () => void, fill: RGB = SIDEBAR): void {
  w.flow.advance(3);
  w.flow.box({ fill, pad: 8, stroke: [0.75, 0.66, 0.5] }, () => {
    if (title) {
      w.flow.text([span(title, "displayBold", 10.5, RED)], 13, { align: "left", keep: 1 });
      w.flow.advance(2);
    }
    write();
  });
  w.flow.advance(6);
}

// The thin red wedge a stat block draws between its parts.
export function taper(w: Writer): void {
  const x = w.flow.x;
  const width = w.flow.width;
  w.flow.need(6);
  const y = w.flow.y - 3;
  w.flow.op({ k: "path", d: `M 0 0 L ${width} 1.1 L 0 2.2 Z`, x, y: y + 1.1, fill: RED });
  w.flow.advance(6);
}
