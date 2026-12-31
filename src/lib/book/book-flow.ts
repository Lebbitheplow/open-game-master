import { breakLines, type BreakOptions, type Faces, type FontName, type Line, type RGB, type Span } from "./book-type.ts";

// Pages and columns: where the adventure book's words and pictures land.
// The flow writes a display list (what to draw where) rather than drawing,
// so a box's background can be laid under text already set, the contents
// page can learn the page numbers from a first pass, and the whole layout
// runs in a test without a PDF.

export type Op =
  | { k: "text"; x: number; y: number; text: string; font: FontName; size: number; color: RGB; opacity?: number }
  | { k: "rect"; x: number; y: number; w: number; h: number; fill?: RGB; stroke?: RGB; width?: number; opacity?: number }
  | { k: "line"; x1: number; y1: number; x2: number; y2: number; color: RGB; width: number; opacity?: number }
  // `rotate`: the picture is turned a quarter to the left to fill the box
  // (a wide map on an upright page); `round`: cut to a circle with a gold ring.
  // `ring`: the ring's colour; `flip`: mirrored left to right or top to
  // bottom, one corner piece serving all four.
  | { k: "image"; src: string; x: number; y: number; w: number; h: number; fit: "contain" | "cover"; round?: boolean; ring?: RGB; rotate?: boolean; flip?: "x" | "y" | "xy"; opacity?: number }
  // A square frame picture laid round a box, its rails `band` wide and
  // `slice` of the picture (book-look-logic.ts frameCuts).
  | { k: "frame"; src: string; x: number; y: number; w: number; h: number; band: number; slice: number }
  // `scale`: the path drawn larger or smaller about its origin (a printed
  // card shrunk to fit its page, card-pdf.ts).
  | { k: "path"; d: string; x: number; y: number; fill: RGB; opacity?: number; scale?: number };

export type PageKind = "cover" | "body" | "plate";

// `opening`: a chapter's first page, with scenery across its top.
export type Page = { kind: PageKind; under: Op[]; ops: Op[]; head: string; opening?: boolean };

export type Geometry = {
  width: number;
  height: number;
  top: number;
  bottom: number;
  inner: number;
  outer: number;
  columns: 1 | 2;
  gutter: number;
};

export function geometryFor(size: "letter" | "a4"): Geometry {
  const [width, height] = size === "a4" ? [595.28, 841.89] : [612, 792];
  return { width, height, top: 58, bottom: 62, inner: 54, outer: 46, columns: 2, gutter: 20 };
}

// `studs`: a small lozenge of the stroke's colour on each corner.
export type BoxStyle = { fill: RGB; stroke?: RGB; pad: number; rule?: RGB; ruleWidth?: number; studs?: boolean };

type OpenBox = { style: BoxStyle; page: number; top: number; inset: number };

export type ImageSize = (src: string) => { width: number; height: number } | null;

export class Flow {
  pages: Page[] = [];
  col = 0;
  y = 0;
  bandTop = 0;
  head = "";
  private inset = 0;
  private boxes: OpenBox[] = [];
  // Where each anchor landed, by page index.
  anchors = new Map<string, number>();
  // Where the text may be moved on to the second column, in the order they
  // are written: the balance of a short page is struck at one of them.
  stops: Array<{ page: number; col: number; y: number; top: number } | null> = [];
  // The stops, by their place in that order, that move on.
  breaks: ReadonlySet<number> = new Set();
  private headed: { page: number; col: number; y: number } | null = null;
  // A picture standing at the right of the column: lines beside it are set
  // narrower until the cursor passes its foot.
  aside: { page: number; col: number; foot: number; width: number } | null = null;

  readonly geometry: Geometry;
  readonly faces: Faces;
  readonly imageSize: ImageSize;
  // A measuring flow is one endless column: what a block would take.
  private readonly endless: boolean;

  constructor(geometry: Geometry, faces: Faces, imageSize: ImageSize, endless = false) {
    this.geometry = geometry;
    this.faces = faces;
    this.imageSize = imageSize;
    this.endless = endless;
  }

  get page(): Page {
    return this.pages[this.pages.length - 1];
  }

  get pageIndex(): number {
    return this.pages.length - 1;
  }

  // Book pages alternate: the inner margin is on the left of a right-hand
  // (odd) page and the right of a left-hand one.
  private left(): number {
    const g = this.geometry;
    return this.pageIndex % 2 === 0 ? g.inner : g.outer;
  }

  fullWidth(): number {
    const g = this.geometry;
    return g.width - g.inner - g.outer;
  }

  columnWidth(): number {
    const g = this.geometry;
    return g.columns === 1 || this.endless ? this.fullWidth() : (this.fullWidth() - g.gutter) / 2;
  }

  get x(): number {
    return this.left() + this.col * (this.columnWidth() + this.geometry.gutter) + this.inset;
  }

  get width(): number {
    return this.columnWidth() - this.inset * 2;
  }

  get bottom(): number {
    return this.endless ? -1e9 : this.geometry.bottom;
  }

  room(): number {
    return this.y - this.bottom;
  }

  newPage(kind: PageKind = "body"): void {
    this.closeSegments();
    this.pages.push({ kind, under: [], ops: [], head: this.head });
    this.col = 0;
    this.y = this.endless ? 0 : this.geometry.height - this.geometry.top;
    this.bandTop = this.y;
    this.openSegments();
  }

  // The next column, or the next page after the last column.
  nextColumn(): void {
    if (this.endless) return;
    if (this.col + 1 < this.geometry.columns) {
      this.closeSegments();
      this.col += 1;
      this.y = this.bandTop;
      this.openSegments();
    } else {
      this.newPage();
    }
  }

  // Moves on when `height` does not fit below the cursor. A block taller
  // than a whole column is let through so it can split.
  need(height: number): void {
    const column = this.bandTop - this.geometry.bottom;
    if (height > this.room() && (this.y < this.bandTop - 1 || height <= column)) {
      this.nextColumn();
    }
  }

  // The start of a block that may open the second column.
  stop(): void {
    const index = this.stops.length;
    const inside = this.boxes.length > 0 || this.aside !== null;
    // A heading is not left at the foot of the column, away from its text.
    const under = this.headed && this.headed.page === this.pageIndex && this.headed.col === this.col && this.headed.y - this.y < 30;
    this.stops.push(inside || under ? null : { page: this.pageIndex, col: this.col, y: this.y, top: this.bandTop });
    if (this.breaks.has(index) && this.col === 0) this.nextColumn();
  }

  keepWithNext(): void {
    this.headed = { page: this.pageIndex, col: this.col, y: this.y };
  }

  advance(height: number): void {
    this.y -= height;
  }

  anchor(id: string): void {
    if (!this.anchors.has(id)) this.anchors.set(id, this.pageIndex);
  }

  // A stretch of the page across both columns at the cursor: a chapter's
  // title, a wide picture. Below it the columns start again. In the second
  // column, or with too little room left, it goes to the top of a new page.
  wide(height: number): { x: number; y: number; w: number } {
    if (this.endless) {
      const at = { x: this.left(), y: this.y, w: this.width };
      this.y -= height;
      return at;
    }
    if (this.col > 0 || this.boxes.length || height > this.room()) {
      this.newPage();
    }
    const at = { x: this.left(), y: this.y, w: this.fullWidth() };
    this.y -= height;
    this.bandTop = this.y;
    return at;
  }

  op(op: Op): void {
    this.page.ops.push(op);
  }

  under(op: Op): void {
    this.page.under.push(op);
  }

  // Lines set by book-type.ts, each moved on to the next column as needed.
  lines(lines: Line[], leading: number, options: { indent?: number; drop?: { count: number; width: number }; onLine?: (index: number, baseline: number) => void } = {}): void {
    lines.forEach((line, index) => {
      this.need(leading);
      const baseline = this.y - leading + (leading - line.size) / 2 + line.size * 0.22;
      for (const piece of line.pieces) {
        if (!piece.text.trim()) continue;
        this.op({ k: "text", x: this.x + (options.indent ?? 0) + (options.drop && index < options.drop.count ? options.drop.width : 0) + piece.x, y: baseline, text: piece.text, font: piece.font, size: piece.size, color: piece.color });
      }
      options.onLine?.(index, baseline);
      this.y -= leading;
    });
  }

  // Breaks and sets spans at the current width.
  text(
    spans: Span[],
    leading: number,
    // `drop`: the room a drop cap takes at the start of the first lines.
    options: Omit<BreakOptions, "width"> & { indent?: number; keep?: number; drop?: { count: number; width: number }; onLine?: (index: number, baseline: number) => void } = {},
  ): Line[] {
    const width = this.width - (options.indent ?? 0);
    const aside = this.aside && this.aside.page === this.pageIndex && this.aside.col === this.col && this.y > this.aside.foot ? this.aside : null;
    const narrow = aside ? { count: Math.ceil((this.y - aside.foot) / leading), width: width - aside.width } : options.drop ? { count: options.drop.count, width: width - options.drop.width } : options.narrow;
    const lines = breakLines(this.faces, spans, { ...options, width, narrow });
    // Keep the first lines of a paragraph together (no lone line at the
    // foot of a column).
    this.need(leading * Math.min(lines.length, options.keep ?? 2));
    this.lines(lines, leading, { indent: options.indent, drop: options.drop, onLine: options.onLine });
    return lines;
  }

  // A shaded box whose background follows its contents across a column or
  // page break, laid under the text when each piece of it is closed.
  box(style: BoxStyle, write: () => void): void {
    this.need(style.pad * 2 + 24);
    this.boxes.push({ style, page: this.pageIndex, top: this.y, inset: this.inset });
    this.inset += style.pad;
    this.y -= style.pad;
    write();
    this.y -= style.pad;
    this.inset -= style.pad;
    const open = this.boxes.pop();
    if (open) this.drawSegment(open, this.y);
  }

  private drawSegment(box: OpenBox, bottomY: number): void {
    if (box.page !== this.pageIndex || box.top - bottomY < 1) return;
    const x = this.left() + this.col * (this.columnWidth() + this.geometry.gutter) + box.inset;
    const w = this.columnWidth() - box.inset * 2;
    this.under({ k: "rect", x, y: bottomY, w, h: box.top - bottomY, fill: box.style.fill, stroke: box.style.stroke, width: box.style.stroke ? 0.6 : undefined });
    if (box.style.studs && box.style.stroke) {
      for (const cx of [x, x + w]) {
        for (const cy of [bottomY, box.top]) this.under({ k: "path", d: "M 0 -2.6 L 2.6 0 L 0 2.6 L -2.6 0 Z", x: cx, y: cy, fill: box.style.stroke });
      }
    }
    if (box.style.rule) {
      const thick = box.style.ruleWidth ?? 2.5;
      this.under({ k: "rect", x, y: box.top - thick, w, h: thick, fill: box.style.rule });
      this.under({ k: "rect", x, y: bottomY, w, h: thick, fill: box.style.rule });
    }
  }

  private closeSegments(): void {
    if (!this.pages.length) return;
    const bottom = Math.max(this.geometry.bottom - 6, this.y);
    for (const box of this.boxes) this.drawSegment(box, this.endless ? this.y : bottom);
  }

  private openSegments(): void {
    for (const box of this.boxes) {
      box.page = this.pageIndex;
      box.top = this.y;
    }
    if (this.boxes.length) this.y -= 4;
  }

  // Which stops would level the columns of a chapter's last page, when all or
  // most of it stands in the first. `last` is that page, and `foot` how far
  // down its text reached.
  balance(last: { page: number; col: number; y: number }): number | null {
    if (this.geometry.columns === 1) return null;
    const open = this.stops.flatMap((stop, index) => (stop && stop.page === last.page && stop.col === 0 && stop.y < stop.top - 1 ? [{ ...stop, index }] : []));
    // Text already in the second column stays there: the page was full.
    if (!open.length || last.col !== 0) return null;
    const { top } = open[0];
    const whole = top - last.y;
    const tallest = (y: number) => Math.max(top - y, y - last.y);
    const best = open.reduce((a, b) => (tallest(b.y) < tallest(a.y) ? b : a));
    return whole > 90 && tallest(best.y) < whole * 0.85 ? best.index : null;
  }

  // How tall `write` would come out at this width, set in an endless column
  // that is then thrown away.
  measure(write: (flow: Flow) => void, width = this.width): number {
    const geometry: Geometry = { ...this.geometry, columns: 1, inner: 0, outer: this.geometry.width - width };
    const scratch = new Flow(geometry, this.faces, this.imageSize, true);
    scratch.newPage();
    write(scratch);
    return -scratch.y;
  }
}
