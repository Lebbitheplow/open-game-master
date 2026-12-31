import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFImage } from "pdf-lib";
import { addPdfCredit } from "../pdf/credit.ts";
import type { Locale } from "../i18n/translate.ts";
import { statBlock } from "./book-appendix.ts";
import { frameBand, PLAIN_LOOK, type BookLook } from "./book-look-logic.ts";
import { Flow, type Geometry, type ImageSize, type Op } from "./book-flow.ts";
import { drawable, drawOp, drawRaster, faceOf, type BookAsset, type BookFonts, type Fonts, type Rasterizer } from "./book-pdf.ts";
import { BODY, INK, labelled, LEADING, MUTED, PAPER, PARCHMENT, picture, prose, span, STAT_FILL, taper, type T, type Writer } from "./book-style.ts";
import type { Faces, RGB } from "./book-type.ts";
import type { CardSize, PrintCard } from "./card-logic.ts";

// One entry on one page, in the adventure book's own type: a creature's
// block exactly as the book sets it in its appendix, a spell, item or feat
// card in the same shaded box, or a handout on parchment. A full page or a
// half page (half a letter sheet, or A5), always one page: a block too long
// for its page is set two columns wide on a full page, and failing that set
// on a taller page and shrunk to fit. Runs in the browser and in Node, as
// book-pdf.ts does.

export type Paper = "letter" | "a4";

const PAPER_SIZES: Record<CardSize, Record<Paper, [number, number]>> = {
  page: { letter: [612, 792], a4: [595.28, 841.89] },
  half: { letter: [396, 612], a4: [419.53, 595.28] },
};

export type CardOptions = {
  fonts: BookFonts;
  images: Map<string, BookAsset>;
  t: T;
  locale: Locale;
  size: CardSize;
  paper: Paper;
  rasterizer?: Rasterizer;
  // The theme the card wears, its art among `images`.
  look?: BookLook;
};

function credit(w: Writer, lines: string[]): void {
  if (!lines.length) return;
  w.flow.advance(6);
  for (const line of lines) {
    w.flow.text([span(w.t(line), "italic", 7, MUTED)], 8.6, { align: "left" });
    w.flow.advance(1);
  }
}

function entryBox(w: Writer, card: Extract<PrintCard, { kind: "entry" }>): void {
  w.flow.box({ fill: STAT_FILL, pad: 9, rule: w.look.title, ruleWidth: 2.6 }, () => {
    w.flow.advance(3);
    w.flow.text([span(card.name, "displayBold", 16, w.look.title)], 19, { align: "left", keep: 1 });
    if (card.line) w.flow.text([span(w.t(card.line), "italic", 9.4, INK)], 12, { align: "left", keep: 1 });
    taper(w);
    if (card.lines.length) {
      for (const line of card.lines) labelled(w, w.t(line.label), line.text, { size: 9.4 });
      taper(w);
    }
    prose(w, card.body, { size: 9.6 });
    if (card.higher) {
      w.flow.text([span(`${w.t("At Higher Levels.")} `, "bold", 9.6, INK), span(card.higher.replace(/\s*\n\s*/g, " "), "italic", 9.6, INK)], LEADING, { align: "justify" });
    }
  });
}

function handout(w: Writer, card: Extract<PrintCard, { kind: "handout" }>, size: CardSize): void {
  const flow = w.flow;
  const big = size === "page";
  if (card.eyebrow) flow.text([span(card.eyebrow.toUpperCase(), "display", big ? 9 : 7.5, w.look.label)], big ? 13 : 11, { align: "center", keep: 1 });
  flow.text([span(card.title, "displayBold", big ? 26 : 18, w.look.title)], big ? 31 : 22, { align: "center", keep: 1 });
  flow.advance(2);
  taper(w);
  flow.advance(4);
  if (card.image) picture(w, card.image, { maxHeight: big ? 300 : 170 });
  for (const fact of card.facts) labelled(w, fact.label, fact.text, { size: big ? 10.5 : 9 });
  if (card.facts.length) flow.advance(4);
  prose(w, card.body, { size: big ? 11 : BODY, italic: card.style === "notice" });
}

function writeCard(w: Writer, card: PrintCard, size: CardSize): void {
  switch (card.kind) {
    case "creature":
      statBlock(w, card.block);
      if (card.lore) prose(w, card.lore, { size: 8.8, italic: true });
      credit(w, card.credit);
      return;
    case "entry":
      entryBox(w, card);
      credit(w, card.credit);
      return;
    case "handout":
      handout(w, card, size);
  }
}

type Laid = { ops: Op[]; width: number; height: number };

function scaled(op: Op, s: number, dx: number, dy: number): Op {
  switch (op.k) {
    case "text":
      return { ...op, x: op.x * s + dx, y: op.y * s + dy, size: op.size * s };
    case "rect":
      return { ...op, x: op.x * s + dx, y: op.y * s + dy, w: op.w * s, h: op.h * s, width: op.width === undefined ? undefined : op.width * s };
    case "line":
      return { ...op, x1: op.x1 * s + dx, y1: op.y1 * s + dy, x2: op.x2 * s + dx, y2: op.y2 * s + dy, width: op.width * s };
    case "image":
      return { ...op, x: op.x * s + dx, y: op.y * s + dy, w: op.w * s, h: op.h * s };
    case "frame":
      return { ...op, x: op.x * s + dx, y: op.y * s + dy, w: op.w * s, h: op.h * s, band: op.band * s };
    case "path":
      return { ...op, x: op.x * s + dx, y: op.y * s + dy, scale: (op.scale ?? 1) * s };
  }
}

// Where the card's words and pictures land on its one page. Pure: the test
// lays a card out with the real typefaces and counts what it drew.
export function layoutCard(card: PrintCard, faces: Faces, imageSize: ImageSize, t: T, locale: string, size: CardSize, paper: Paper, look: BookLook = PLAIN_LOOK): Laid {
  const [width, height] = PAPER_SIZES[size][paper];
  // A handout's words stay inside its frame.
  const margin = card.kind === "handout" ? (size === "page" ? 62 : 44) : size === "page" ? 48 : 30;
  const base: Geometry = { width, height, top: margin, bottom: margin + 10, inner: margin, outer: margin, columns: 1, gutter: 18 };
  const set = (geometry: Geometry, endless = false) => {
    const flow = new Flow(geometry, faces, imageSize, endless);
    flow.newPage();
    writeCard({ flow, t, refs: new Map(), contents: [], locale, look }, card, size);
    return flow;
  };
  const ops = (flow: Flow) => [...flow.pages[0].under, ...flow.pages[0].ops];
  const once = set(base);
  if (once.pages.length === 1) return { ops: ops(once), width, height };
  // A long creature on a full page reads as the book prints it: two columns.
  if (card.kind === "creature" && size === "page") {
    const wide = set({ ...base, columns: 2 });
    if (wide.pages.length === 1) return { ops: ops(wide), width, height };
  }
  // Still too long: set on a page as tall as it needs, then shrunk to fit.
  let tall = base.top + base.bottom + -set(base, true).y + 24;
  let flow = set({ ...base, height: tall });
  for (let tries = 0; flow.pages.length > 1 && tries < 4; tries += 1) {
    tall *= 1.15;
    flow = set({ ...base, height: tall });
  }
  const scale = height / tall;
  const dx = (width - width * scale) / 2;
  return { ops: ops(flow).map((op) => scaled(op, scale, dx, 0)), width, height };
}

const color = ([r, g, b]: RGB) => rgb(r, g, b);

export async function buildCardPdf(card: PrintCard, options: CardOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const fonts: Fonts = {};
  for (const name of ["serif", "bold", "italic", "display", "displayBold", "cjk"] as const) {
    const bytes = options.fonts[name];
    if (bytes) fonts[name] = await doc.embedFont(bytes, { subset: true });
  }
  const faces = Object.fromEntries(Object.entries(fonts).map(([name, font]) => [name, faceOf(font!)])) as Faces;
  const rasterizer = options.rasterizer;
  if (rasterizer && !faces.cjk) faces.cjk = { widthOf: (text, size) => rasterizer.widthOf(text, size), covers: () => true };
  const images = new Map<string, PDFImage>();
  for (const [src, asset] of options.images) {
    try {
      images.set(src, asset.format === "png" ? await doc.embedPng(asset.bytes) : await doc.embedJpg(asset.bytes));
    } catch {
      // A picture that will not decode is left out, as a missing one is.
    }
  }
  const look = drawable(options.look ?? PLAIN_LOOK, images);
  const laid = layoutCard(card, faces, (src) => {
    const image = images.get(src);
    return image ? { width: image.width, height: image.height } : null;
  }, options.t, options.locale, options.size, options.paper, look);
  const page = doc.addPage([laid.width, laid.height]);
  page.drawRectangle({ x: 0, y: 0, width: laid.width, height: laid.height, color: color(card.kind === "handout" ? PARCHMENT : PAPER) });
  const paper = look.art.paper ? images.get(look.art.paper) : undefined;
  if (paper) page.drawImage(paper, { x: 0, y: 0, width: laid.width, height: laid.height });
  if (card.kind === "handout" && look.art.frame) {
    drawOp(page, { k: "frame", src: look.art.frame.src, x: 0, y: 0, w: laid.width, h: laid.height, band: frameBand(options.size === "page" ? 20 : 14, look.art.frame.slice), slice: look.art.frame.slice }, fonts, images);
  } else if (card.kind === "handout") {
    // A handout's frame: a gold rule and a finer one inside it, above the
    // credit line at the foot of the page.
    page.drawRectangle({ x: 22, y: 22, width: laid.width - 44, height: laid.height - 44, borderColor: color(look.rule), borderWidth: 1.4 });
    page.drawRectangle({ x: 27, y: 27, width: laid.width - 54, height: laid.height - 54, borderColor: color(look.rule), borderWidth: 0.5 });
  }
  for (const op of laid.ops) {
    if (op.k === "text" && op.font === "cjk" && !fonts.cjk) {
      if (rasterizer) await drawRaster(page, op, doc, rasterizer);
      continue;
    }
    drawOp(page, op, fonts, images);
  }
  doc.setTitle(card.name, { showInWindowTitleBar: true });
  addPdfCredit(doc, fonts.serif!);
  doc.setLanguage(options.locale);
  return doc.save();
}
