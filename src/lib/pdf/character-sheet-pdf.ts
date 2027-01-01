// Builds the fillable (editable AcroForm) character sheet: a page in the
// theme the table wears, then the spells, then what every feature and item
// does and the character's story. Pure client/Node code on top of pdf-lib;
// every value lands in a named text field or checkbox, so the sheet can be
// filled in on screen or on paper. What it says comes from sheet-rows.ts,
// where it stands from sheet-front.ts, sheet-spells.ts and sheet-details.ts.
//
// The browser hands it the book's typefaces, the theme's art and the words
// looked up (download.ts); without them it is the same sheet in a PDF
// reader's own fonts on plain paper.

import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, type PDFFont, type PDFForm, type PDFImage, type PDFPage, rgb, StandardFonts, TextAlignment } from "pdf-lib";
import { drawable, drawOp, drawRaster, faceOf, furniture, type BookAsset, type BookFonts, type Fonts, type Rasterizer } from "@/lib/book/book-pdf";
import { PLAIN_LOOK, type BookLook } from "@/lib/book/book-look-logic";
import { breakLines, type Faces, type RGB } from "@/lib/book/book-type";
import type { T } from "@/lib/book/book-style";
import { geometryFor, type Page } from "@/lib/book/book-flow";
import { translate, type Locale } from "@/lib/i18n/translate";
import { computeSheetDerived } from "@/lib/srd";
import { addPdfCredit } from "@/lib/pdf/credit";
import type { PdfCharacter } from "./pdf-character";
import { SheetCanvas, type FieldOp, type SheetPage } from "./sheet-canvas";
import { detailFlow } from "./sheet-details";
import { PORTRAIT, writeFront } from "./sheet-front";
import { NO_TEXTS, type SheetTexts } from "./sheet-rows";
import { spellPages } from "./sheet-spells";

export { libraryToPdfCharacter, type PdfCharacter } from "./pdf-character";

export type BuildPdfOptions = {
  // Pre-fetched PNG or JPEG portrait bytes. When given, the builder never
  // fetches the portrait url itself.
  portraitBytes?: Uint8Array;
  fonts?: BookFonts;
  rasterizer?: Rasterizer;
  // The theme the sheet wears, its art among `images`.
  look?: BookLook;
  images?: Map<string, BookAsset>;
  texts?: SheetTexts;
  t?: T;
  locale?: Locale;
  paper?: "letter" | "a4";
};

const color = ([r, g, b]: RGB) => rgb(r, g, b);

const FACES = ["serif", "bold", "italic", "display", "displayBold", "cjk"] as const;

// The reader's own fonts when the book's are not handed over.
const PLAIN_FONTS = { serif: StandardFonts.TimesRoman, bold: StandardFonts.TimesRomanBold, italic: StandardFonts.TimesRomanItalic, display: StandardFonts.TimesRoman, displayBold: StandardFonts.TimesRomanBold } as const;

// What the fields are set in. A reader sets what is typed into a field in the
// field's own font, so it is a whole one: the serif every PDF reader carries,
// or, for a sheet with a word that one has no letters for (Russian, Turkish),
// the book's serif embedded whole. One or the other for the whole sheet, so
// its lines never mix two hands.
type FieldFonts = Record<"serif" | "bold" | "italic", PDFFont>;

async function fieldFonts(doc: PDFDocument, fonts: BookFonts | undefined, faces: Faces, texts: string[]): Promise<FieldFonts> {
  const plain = { serif: await doc.embedFont(StandardFonts.TimesRoman), bold: await doc.embedFont(StandardFonts.TimesRomanBold), italic: await doc.embedFont(StandardFonts.TimesRomanItalic) };
  const set = new Set(plain.serif.getCharacterSet());
  const missed = texts.flatMap((text) => [...plainly(text)]).filter((char) => char !== "\n" && !set.has(char.codePointAt(0) ?? 0));
  if (!fonts || !missed.some((char) => faces.serif.covers(char.codePointAt(0) ?? 0))) return plain;
  const whole = { serif: await doc.embedFont(fonts.serif, { subset: false }), bold: await doc.embedFont(fonts.bold, { subset: false }), italic: await doc.embedFont(fonts.italic, { subset: false }) };
  // pdf-lib places a field's line by the font's own height, and the book's
  // serif keeps far more room over its letters: its lines sank under their
  // rules. It is measured as the other one is.
  for (const family of ["serif", "bold", "italic"] as const) whole[family].heightAtSize = (size, options) => plain[family].heightAtSize(size, options);
  return whole;
}

const letters = new WeakMap<PDFFont, Set<number>>();
function covers(font: PDFFont, text: string): boolean {
  let set = letters.get(font);
  if (!set) letters.set(font, (set = new Set(font.getCharacterSet())));
  return [...text].every((char) => char === "\n" || set.has(char.codePointAt(0) ?? 0));
}

// The smart punctuation the reader's fonts would set anyway, straightened
// where a field's font lacks it.
const plainly = (text: string) => text.replace(/[‘’‛]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, "-").replace(/…/g, "...").replace(/[\u00a0\u2009\u202f]/g, " ");

type Draw = { doc: PDFDocument; form: PDFForm; fonts: Fonts; faces: Faces; fields: FieldFonts; images: Map<string, PDFImage>; rasterizer?: Rasterizer; look: BookLook; count: number };

async function drawField(draw: Draw, page: PDFPage, field: Extract<FieldOp, { k: "field" }>): Promise<void> {
  const family = field.font === "bold" || field.font === "displayBold" ? "bold" : field.font === "italic" ? "italic" : "serif";
  const font = draw.fields[family];
  let text = covers(font, field.text) ? field.text : plainly(field.text);
  if (!covers(font, text)) {
    // Writing no field can be set in (Chinese, Thai, an emoji) is drawn on
    // the paper, and its field is left empty over it. With nobody to draw it,
    // the field keeps the letters it can show.
    if (draw.rasterizer) {
      const leading = field.size * 1.3;
      const lines = text.split("\n").flatMap((line) => breakLines(draw.faces, [{ text: line, font: field.font, size: field.size, color: field.color }], { width: field.multiline ? field.w - 5 : 1e6 }));
      const first = field.multiline ? field.y + field.h - field.size - 2 : field.y + (field.h - field.size) / 2 + field.size * 0.16;
      for (const [index, line] of lines.entries()) {
        const left = field.align === "center" ? field.x + (field.w - line.width) / 2 : field.x + 2;
        for (const piece of line.pieces) await drawText(draw, page, { k: "text", x: left + piece.x, y: first - index * leading, text: piece.text, font: piece.font, size: piece.size, color: piece.color });
      }
      text = "";
    } else text = [...text].filter((char) => covers(font, char)).join("");
  }
  const made = draw.form.createTextField(`f${draw.count++}`);
  if (field.multiline) made.enableMultiline();
  if (field.align === "center") made.setAlignment(TextAlignment.Center);
  made.setText(text);
  made.addToPage(page, { x: field.x, y: field.y, width: field.w, height: field.h, font, textColor: color(field.color), borderWidth: 0, borderColor: undefined, backgroundColor: undefined });
  made.setFontSize(field.size);
  made.updateAppearances(font);
}

async function drawText(draw: Draw, page: PDFPage, op: Parameters<typeof drawRaster>[1]): Promise<void> {
  if (op.font === "cjk" && !draw.fonts.cjk) {
    if (draw.rasterizer) await drawRaster(page, op, draw.doc, draw.rasterizer);
    return;
  }
  drawOp(page, op, draw.fonts, draw.images);
}

async function drawPage(draw: Draw, sheet: Page | SheetPage, number: number, width: number, height: number): Promise<void> {
  const page = draw.doc.addPage([width, height]);
  // The folio, the corners and the paper of the adventure book; a name the
  // display face cannot set is left to the sheet's own heading.
  const head = [...sheet.head].every((char) => draw.faces.display.covers(char.toUpperCase().codePointAt(0) ?? 0)) ? sheet.head : "";
  furniture(page, { ...sheet, head }, number, draw.fonts, width, height, number % 2 === 0, draw.look, draw.images);
  for (const op of [...sheet.under, ...sheet.ops]) {
    if (op.k === "text") await drawText(draw, page, op);
    else drawOp(page, op, draw.fonts, draw.images);
  }
  for (const field of "fields" in sheet ? sheet.fields : []) {
    if (field.k === "field") {
      await drawField(draw, page, field);
      continue;
    }
    const box = draw.form.createCheckBox(`c${draw.count++}`);
    box.addToPage(page, { x: field.x, y: field.y, width: field.size, height: field.size, borderColor: color(draw.look.rule), borderWidth: 0.8, textColor: color(draw.look.title), backgroundColor: rgb(1, 1, 1) });
    if (field.on) box.check();
  }
}

// The portrait: the bytes the caller fetched (the browser half transcodes
// WebP to PNG first, since pdf-lib only embeds PNG and JPEG), else the
// picture's own address, so a Node caller with a PNG portrait still works.
async function portraitOf(doc: PDFDocument, c: PdfCharacter, bytes: Uint8Array | undefined): Promise<PDFImage | null> {
  if (!bytes && !c.portrait?.url) return null;
  try {
    const source = bytes ?? new Uint8Array(await (await fetch(c.portrait!.url)).arrayBuffer());
    return source[0] === 0x89 ? await doc.embedPng(source) : await doc.embedJpg(source);
  } catch {
    // A portrait is never worth the sheet: its place is left empty.
    return null;
  }
}

export async function buildCharacterSheetPdf(character: PdfCharacter, options: BuildPdfOptions = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const locale = options.locale ?? "en";
  const words = { t: options.t ?? ((key, vars) => translate(locale, key, vars)), locale };
  const paperSize = options.paper ?? (locale === "en" ? "letter" : "a4");
  const paper = geometryFor(paperSize);

  const fonts: Fonts = {};
  for (const name of FACES) {
    const bytes = options.fonts?.[name];
    if (bytes) fonts[name] = await doc.embedFont(bytes, { subset: true });
    else if (name !== "cjk") fonts[name] = await doc.embedFont(PLAIN_FONTS[name]);
  }
  const faces = Object.fromEntries(Object.entries(fonts).map(([name, font]) => [name, faceOf(font as PDFFont)])) as Faces;
  const rasterizer = options.rasterizer;
  if (!faces.cjk) faces.cjk = rasterizer ? { widthOf: (text, size) => rasterizer.widthOf(text, size), covers: () => true } : { widthOf: (text, size) => text.length * size * 0.6, covers: () => true };

  const images = new Map<string, PDFImage>();
  for (const [src, asset] of options.images ?? []) {
    try {
      images.set(src, asset.format === "png" ? await doc.embedPng(asset.bytes) : await doc.embedJpg(asset.bytes));
    } catch {
      // A piece of the look that will not decode is left out.
    }
  }
  const portrait = await portraitOf(doc, character, options.portraitBytes);
  if (portrait) images.set(PORTRAIT, portrait);

  const look = drawable(options.look ?? PLAIN_LOOK, images);
  const derived = computeSheetDerived(character);
  const texts = options.texts ?? NO_TEXTS;
  const fresh = (opening: boolean) => new SheetCanvas(faces, look, locale, character.name, opening && Boolean(look.art.bands?.length));

  const front = fresh(true);
  writeFront(front, character, derived, words, paper, Boolean(portrait));
  const spells = character.spellcasting ? spellPages(character, derived, texts, words, paper, fresh) : [];
  const details = detailFlow(character, derived, texts, words, paperSize, faces, look, (src) => {
    const image = images.get(src);
    return image ? { width: image.width, height: image.height } : null;
  });

  const texted = [front, ...spells].flatMap((sheet) => sheet.page.fields.flatMap((field) => (field.k === "field" ? [field.text] : [])));
  const draw: Draw = { doc, form: doc.getForm(), fonts, faces, fields: await fieldFonts(doc, options.fonts, faces, texted), images, rasterizer, look, count: 0 };
  const pages: Array<Page | SheetPage> = [front.page, ...spells.map((sheet) => sheet.page), ...(details?.pages ?? [])];
  for (const [index, sheet] of pages.entries()) await drawPage(draw, sheet, index + 1, paper.width, paper.height);

  doc.setTitle(character.name, { showInWindowTitleBar: true });
  doc.setLanguage(locale);
  addPdfCredit(doc, fonts.serif!);
  // Each field was drawn in its own font above; the form's pass would set
  // them all in Helvetica.
  return doc.save({ updateFieldAppearances: false });
}

