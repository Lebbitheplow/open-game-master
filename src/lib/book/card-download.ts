// The browser half of a printed card (card-pdf.ts): the book's typefaces,
// the entry's picture redrawn as the PDF can embed it, the PDF itself, and
// the same page drawn as a picture by the PDF reader the adventure import
// already ships (/pdfjs), so the picture is the printed card exactly. Kept
// apart from the builder so card-pdf.ts never touches the DOM.

import { downloadBlob } from "@/lib/download";
import type { Locale } from "@/lib/i18n/translate";
import { fonts, redraw, savePdf, systemRasterizer, type MadePdf } from "./book-download";
import type { BookAsset } from "./book-pdf";
import type { T } from "./book-style";
import { cardFileName, type CardSize, type PrintCard } from "./card-logic";

// A picture named by an address the host serves (an uploaded handout
// image), fetched with the page's own credentials and handed to the book's
// redraw as a data URL, the form it reads.
async function pictureOf(src: string): Promise<BookAsset | null> {
  if (!src) return null;
  if (src.startsWith("data:image/")) return redraw(src);
  try {
    const response = await fetch(src, { credentials: "include" });
    if (!response.ok) return null;
    const blob = await response.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    return redraw(dataUrl);
  } catch {
    // A picture is never worth the card: it is left out.
    return null;
  }
}

async function cardPdfBytes(card: PrintCard, input: { t: T; locale: Locale; size: CardSize }): Promise<Uint8Array> {
  const [{ buildCardPdf }, typefaces, dress] = await Promise.all([import("./card-pdf"), fonts(input.t), import("./book-dress").then((module) => module.bookDress("card"))]);
  const images = new Map(dress.images);
  if (card.kind === "handout" && card.image) {
    const asset = await pictureOf(card.image);
    if (asset) images.set(card.image, asset);
  }
  return buildCardPdf(card, {
    fonts: typefaces,
    rasterizer: systemRasterizer(),
    images,
    look: dress.look,
    t: input.t,
    locale: input.locale,
    size: input.size,
    // Letter where the app is read in English, A4 everywhere else, as the book.
    paper: input.locale === "en" ? "letter" : "a4",
  });
}

export async function cardPdf(card: PrintCard, input: { t: T; locale: Locale; size: CardSize }): Promise<MadePdf> {
  return { name: cardFileName(card, "pdf"), bytes: await cardPdfBytes(card, input) };
}

export async function downloadCardPdf(card: PrintCard, input: { t: T; locale: Locale; size: CardSize }): Promise<string> {
  return savePdf(await cardPdf(card, input));
}

// About 150 dots to the inch: sharp on a phone and on a shared table screen.
const PICTURE_SCALE = 150 / 72;

export async function cardPngBlob(card: PrintCard, input: { t: T; locale: Locale; size: CardSize }): Promise<Blob> {
  const bytes = await cardPdfBytes(card, input);
  const { openMadePdf } = await import("@/lib/pdf-import/read-pdf");
  const task = await openMadePdf(bytes);
  const pdf = await task.promise;
  try {
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: PICTURE_SCALE });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error(input.t("This device cannot draw the picture."));
    await page.render({ canvas, canvasContext: context, viewport }).promise;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error(input.t("This device cannot draw the picture."));
    return blob;
  } finally {
    void task.destroy();
  }
}

export async function downloadCardPng(card: PrintCard, input: { t: T; locale: Locale; size: CardSize }): Promise<string> {
  const blob = await cardPngBlob(card, input);
  const name = cardFileName(card, "png");
  downloadBlob(name, blob);
  return name;
}
