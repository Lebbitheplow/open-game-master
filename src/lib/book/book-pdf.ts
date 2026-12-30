import fontkit from "@pdf-lib/fontkit";
import {
  clip,
  closePath,
  degrees,
  endPath,
  moveTo,
  appendBezierCurve,
  PDFDocument,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
} from "pdf-lib";
import { addPdfCredit } from "../pdf/credit.ts";
import type { Locale } from "../i18n/translate.ts";
import type { AdventureBook } from "./book-model.ts";
import { Flow, geometryFor, type Op, type Page } from "./book-flow.ts";
import type { Face, Faces, FontName, RGB } from "./book-type.ts";
import { GOLD, MUTED, PAPER, RED, type T, type Writer } from "./book-style.ts";
import { writeAdventure, writeContents, writeCover, writeIntroduction } from "./book-sections.ts";
import { writeAppendices, writeCast, writeCredits, writeLore, writeTables } from "./book-appendix.ts";

// The adventure book as a PDF: real text in embedded typefaces, so it can be
// searched, copied and read aloud, with the workshop's pictures. Runs in the
// browser (book-download.ts hands it the fonts and the pictures, already
// PNG or JPEG) and in Node for scripts/test-adventure-book.mjs.

export type BookFonts = Record<"serif" | "bold" | "italic" | "display" | "displayBold", Uint8Array> & { cjk?: Uint8Array };

export type BookAsset = { bytes: Uint8Array; format: "png" | "jpg" };

// Writing none of the book's typefaces covers (Chinese, Thai, emoji): the
// browser measures it and draws it with the system's own fonts, and the
// book carries it as a picture of the words. Only the browser offers it.
export type Rasterizer = {
  widthOf(text: string, size: number): number;
  draw(text: string, size: number, color: RGB): Promise<BookAsset | null>;
};

export type BuildBookOptions = {
  rasterizer?: Rasterizer;
  fonts: BookFonts;
  // Each picture the book names, by the data URL it names it by.
  images: Map<string, BookAsset>;
  t: T;
  locale: Locale;
  pageSize: "letter" | "a4";
};

const color = ([r, g, b]: RGB) => rgb(r, g, b);

// Shared with the story export (src/lib/export/pdf.ts), which sets its
// pages with the same flow, type and paper. `settable` narrows what a face
// is asked to set: a host's font may hold writing the PDF's shaper cannot
// lay out (src/lib/export/pdf-fonts-logic.ts).
export function faceOf(font: PDFFont, settable: (codePoint: number) => boolean = () => true): Face {
  const covered = new Set(font.getCharacterSet().filter(settable));
  const widths = new Map<string, number>();
  return {
    widthOf(text, size) {
      const key = `${size}|${text}`;
      let width = widths.get(key);
      if (width === undefined) {
        width = font.widthOfTextAtSize(text, size);
        widths.set(key, width);
      }
      return width;
    },
    covers: (codePoint) => covered.has(codePoint),
  };
}

export type Fonts = Partial<Record<FontName, PDFFont>>;

function layout(book: AdventureBook, faces: Faces, images: Map<string, PDFImage>, options: BuildBookOptions, refs: Map<string, number>, previous: Writer["contents"]): Writer {
  const flow = new Flow(geometryFor(options.pageSize), faces, (src) => {
    const image = images.get(src);
    return image ? { width: image.width, height: image.height } : null;
  });
  const w: Writer = { flow, t: options.t, refs, contents: [], locale: options.locale };
  writeCover(w, book);
  writeContents(w, previous);
  if (book.form !== "collection") writeIntroduction(w, book);
  writeAdventure(w, book);
  writeCast(w, book);
  writeLore(w, book);
  writeTables(w, book, options.locale);
  writeAppendices(w, book);
  writeCredits(w, book);
  return w;
}

function sameAnchors(a: Map<string, number>, b: Map<string, number>): boolean {
  return a.size === b.size && [...a].every(([id, page]) => b.get(id) === page);
}

// A circle as four curves, for cutting a portrait round.
function circle(cx: number, cy: number, r: number) {
  const k = 0.5523 * r;
  return [
    moveTo(cx + r, cy),
    appendBezierCurve(cx + r, cy + k, cx + k, cy + r, cx, cy + r),
    appendBezierCurve(cx - k, cy + r, cx - r, cy + k, cx - r, cy),
    appendBezierCurve(cx - r, cy - k, cx - k, cy - r, cx, cy - r),
    appendBezierCurve(cx + k, cy - r, cx + r, cy - k, cx + r, cy),
    closePath(),
  ];
}

function drawImage(page: PDFPage, image: PDFImage, op: Extract<Op, { k: "image" }>): void {
  if (op.rotate) {
    page.drawImage(image, { x: op.x + op.w, y: op.y, width: op.h, height: op.w, rotate: degrees(90) });
    return;
  }
  if (op.fit === "contain") {
    page.drawImage(image, { x: op.x, y: op.y, width: op.w, height: op.h });
    return;
  }
  // Cover: fill the box, cut to it (or to a circle), centred.
  const scale = Math.max(op.w / image.width, op.h / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  page.pushOperators(
    pushGraphicsState(),
    ...(op.round ? circle(op.x + op.w / 2, op.y + op.h / 2, Math.min(op.w, op.h) / 2) : [rectangle(op.x, op.y, op.w, op.h)]),
    clip(),
    endPath(),
  );
  page.drawImage(image, { x: op.x + (op.w - width) / 2, y: op.y + (op.h - height) / 2, width, height });
  page.pushOperators(popGraphicsState());
  if (op.round) {
    page.drawEllipse({ x: op.x + op.w / 2, y: op.y + op.h / 2, xScale: op.w / 2, yScale: op.h / 2, borderColor: color(GOLD), borderWidth: 1.4 });
  }
}

// The words drawn as a picture sit 0.3 of their size below the baseline and
// rise a size above it (book-download.ts draws them so).
export async function drawRaster(page: PDFPage, op: Extract<Op, { k: "text" }>, doc: PDFDocument, rasterizer: Rasterizer): Promise<void> {
  const asset = await rasterizer.draw(op.text, op.size, op.color);
  if (!asset) return;
  const image = asset.format === "png" ? await doc.embedPng(asset.bytes) : await doc.embedJpg(asset.bytes);
  page.drawImage(image, { x: op.x, y: op.y - op.size * 0.3, width: rasterizer.widthOf(op.text, op.size), height: op.size * 1.3 });
}

export function drawOp(page: PDFPage, op: Op, fonts: Fonts, images: Map<string, PDFImage>): void {
  switch (op.k) {
    case "text": {
      const font = fonts[op.font] ?? fonts.serif!;
      page.drawText(op.text, { x: op.x, y: op.y, size: op.size, font, color: color(op.color), opacity: op.opacity });
      return;
    }
    case "rect":
      page.drawRectangle({
        x: op.x,
        y: op.y,
        width: op.w,
        height: op.h,
        color: op.fill ? color(op.fill) : undefined,
        borderColor: op.stroke ? color(op.stroke) : undefined,
        borderWidth: op.stroke ? (op.width ?? 0.6) : 0,
        opacity: op.opacity,
        borderOpacity: op.opacity,
      });
      return;
    case "line":
      page.drawLine({ start: { x: op.x1, y: op.y1 }, end: { x: op.x2, y: op.y2 }, thickness: op.width, color: color(op.color), opacity: op.opacity });
      return;
    case "path":
      page.drawSvgPath(op.d, { x: op.x, y: op.y, color: color(op.fill), opacity: op.opacity, scale: op.scale });
      return;
    case "image": {
      const image = images.get(op.src);
      if (image) drawImage(page, image, op);
      return;
    }
  }
}

// The paper, the rule under the top margin and the folio: what every page
// but the cover carries.
export function furniture(page: PDFPage, sheet: Page, number: number, fonts: Fonts, width: number, height: number, left: boolean): void {
  page.drawRectangle({ x: 0, y: 0, width, height, color: color(PAPER) });
  if (sheet.kind !== "body") return;
  page.drawLine({ start: { x: 46, y: height - 38 }, end: { x: width - 46, y: height - 38 }, thickness: 0.5, color: color(GOLD) });
  const folio = String(number);
  const display = fonts.display!;
  const folioWidth = display.widthOfTextAtSize(folio, 9);
  page.drawText(folio, { x: (width - folioWidth) / 2, y: 30, size: 9, font: display, color: color(RED) });
  page.drawLine({ start: { x: width / 2 - folioWidth / 2 - 26, y: 33 }, end: { x: width / 2 - folioWidth / 2 - 6, y: 33 }, thickness: 0.6, color: color(GOLD) });
  page.drawLine({ start: { x: width / 2 + folioWidth / 2 + 6, y: 33 }, end: { x: width / 2 + folioWidth / 2 + 26, y: 33 }, thickness: 0.6, color: color(GOLD) });
  if (sheet.head) {
    const head = sheet.head.toUpperCase();
    const size = 7;
    const headWidth = display.widthOfTextAtSize(head, size);
    page.drawText(head, { x: left ? 46 : width - 46 - headWidth, y: 30, size, font: display, color: color(MUTED) });
  }
}

export async function buildAdventureBookPdf(book: AdventureBook, options: BuildBookOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const fonts: Fonts = {};
  for (const name of ["serif", "bold", "italic", "display", "displayBold", "cjk"] as const) {
    const bytes = options.fonts[name];
    if (bytes) fonts[name] = await doc.embedFont(bytes, { subset: true });
  }
  const faces = Object.fromEntries(Object.entries(fonts).map(([name, font]) => [name, faceOf(font as PDFFont)])) as Faces;
  const rasterizer = options.rasterizer;
  if (rasterizer && !faces.cjk) {
    faces.cjk = { widthOf: (text, size) => rasterizer.widthOf(text, size), covers: () => true };
  }
  const images = new Map<string, PDFImage>();
  for (const [src, asset] of options.images) {
    try {
      images.set(src, asset.format === "png" ? await doc.embedPng(asset.bytes) : await doc.embedJpg(asset.bytes));
    } catch {
      // A picture that will not decode is left out, as a missing one is.
    }
  }

  // Laid out until the page numbers it prints stop moving: the contents and
  // every "page 12" read the pass before.
  let refs = new Map<string, number>();
  let contents: Writer["contents"] = [];
  let w = layout(book, faces, images, options, refs, contents);
  for (let pass = 0; pass < 3; pass += 1) {
    const settled = sameAnchors(refs, w.flow.anchors) && contents.length === w.contents.length;
    if (settled) break;
    refs = w.flow.anchors;
    contents = w.contents;
    w = layout(book, faces, images, options, refs, contents);
  }

  const geometry = w.flow.geometry;
  for (const [index, sheet] of w.flow.pages.entries()) {
    const page = doc.addPage([geometry.width, geometry.height]);
    if (sheet.kind !== "cover") furniture(page, sheet, index + 1, fonts, geometry.width, geometry.height, index % 2 === 1);
    for (const op of [...sheet.under, ...sheet.ops]) {
      if (op.k === "text" && op.font === "cjk" && !fonts.cjk) {
        if (rasterizer) await drawRaster(page, op, doc, rasterizer);
        continue;
      }
      drawOp(page, op, fonts, images);
    }
  }

  doc.setTitle(book.title, { showInWindowTitleBar: true });
  if (book.author) doc.setAuthor(book.author);
  if (book.blurb) doc.setSubject(book.blurb);
  // The footer link every PDF the app makes carries (src/lib/pdf/credit.ts),
  // below the folio: the cover and the credits page name the maker, this is
  // the one a reader can follow.
  addPdfCredit(doc, fonts.serif!);
  doc.setCreator("Open Game Master");
  doc.setProducer("Open Game Master");
  doc.setLanguage(options.locale);
  return doc.save();
}
