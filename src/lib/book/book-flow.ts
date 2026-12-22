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
  | { k: "image"; src: string; x: number; y: number; w: number; h: number; fit: "contain" | "cover"; round?: boolean; rotate?: boolean }
  // `scale`: the path drawn larger or smaller about its origin (a printed
  // card shrunk to fit its page, card-pdf.ts).
  | { k: "path"; d: string; x: number; y: number; fill: RGB; opacity?: number; scale?: number };

export type PageKind = "cover" | "body" | "plate";

export type Page = { kind: PageKind; under: Op[]; ops: Op[]; head: string };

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

export type BoxStyle = { fill: RGB; stroke?: RGB; pad: number; rule?: RGB; ruleWidth?: number };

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
  lines(lines: Line[], leading: number, options: { indent?: number; onLine?: (index: number, baseline: number) => void } = {}): void {
    lines.forEach((line, index) => {
      this.need(leading);
      const baseline = this.y - leading + (leading - line.size) / 2 + line.size * 0.22;
      for (const piece of line.pieces) {
        if (!piece.text.trim()) continue;
        this.op({ k: "text", x: this.x + (options.indent ?? 0) + piece.x, y: baseline, text: piece.text, font: piece.font, size: piece.size, color: piece.color });
      }
      options.onLine?.(index, baseline);
      this.y -= leading;
    });
  }

  // Breaks and sets spans at the current width.
  text(
    spans: Span[],
    leading: number,
    options: Omit<BreakOptions, "width"> & { indent?: number; keep?: number; onLine?: (index: number, baseline: number) => void } = {},
  ): Line[] {
    const width = this.width - (options.indent ?? 0);
    const aside = this.aside && this.aside.page === this.pageIndex && this.aside.col === this.col && this.y > this.aside.foot ? this.aside : null;
    const narrow = aside ? { count: Math.ceil((this.y - aside.foot) / leading), width: width - aside.width } : options.narrow;
    const lines = breakLines(this.faces, spans, { ...options, width, narrow });
    // Keep the first lines of a paragraph together (no lone line at the
    // foot of a column).
    this.need(leading * Math.min(lines.length, options.keep ?? 2));
    this.lines(lines, leading, { indent: options.indent, onLine: options.onLine });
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
