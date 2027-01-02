// Browser-side trigger: build the fillable character-sheet PDF and hand it to
// the user as a download. Kept apart from the builder so the pdf-lib layout
// stays environment-agnostic while this half touches the DOM.

import type { MadePdf } from "@/lib/book/book-download";
import type { T } from "@/lib/book/book-style";
import type { Locale } from "@/lib/i18n/translate";
import type { PdfCharacter } from "./pdf-character";
import { slugOf } from "@/lib/language/text-logic";

function isPng(bytes: Uint8Array): boolean {
  return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
}

function isJpeg(bytes: Uint8Array): boolean {
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

// pdf-lib embeds PNG and JPEG only, and AvatarCropDialog saves WebP, so an
// uploaded portrait has to be redrawn through a canvas before it can travel
// in the sheet. Same-origin upload, so the canvas is never tainted.
async function transcodeToPng(blob: Blob): Promise<Uint8Array | undefined> {
  const source = URL.createObjectURL(blob);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Portrait could not be decoded."));
      element.src = source;
    });
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      return undefined;
    }
    context.drawImage(image, 0, 0);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    return png ? new Uint8Array(await png.arrayBuffer()) : undefined;
  } finally {
    URL.revokeObjectURL(source);
  }
}

// Fetches the portrait with the session cookie and returns bytes the
// builder can embed, or undefined when there is nothing usable. A portrait
// is optional, so every failure here means "blank box", never a thrown error.
async function portraitBytes(url: string | null | undefined): Promise<Uint8Array | undefined> {
  if (!url) {
    return undefined;
  }
  try {
    const response = await fetch(url, { credentials: "include" });
    if (!response.ok) {
      return undefined;
    }
    const blob = await response.blob();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (isPng(bytes) || isJpeg(bytes)) {
      return bytes;
    }
    return await transcodeToPng(blob);
  } catch {
    return undefined;
  }
}

// The character's own picture, or the one the app shows in its place.
export async function sheetPicture(own: string | null | undefined, face: string | null | undefined): Promise<Uint8Array | undefined> {
  return (await portraitBytes(own)) ?? portraitBytes(face);
}

// `face` is the picture the app shows for a character with no portrait of its
// own (characterPlaceholder, or a world pack's), so the sheet has it too.
export type SheetReader = { t: T; locale: Locale; face?: string | null };

// The sheet in the theme it is looked at in, its words in the reader's
// language. The typefaces, the art and the texts are each left out when they
// will not come: offline it is a plainer sheet, never none.
async function sheetBytes(character: PdfCharacter, { t, locale, face }: SheetReader): Promise<Uint8Array> {
  // pdf-lib, the book's typefaces and the theme's art only load when someone
  // asks for the sheet, so the table and the character page do not carry them
  // up front.
  const [{ buildCharacterSheetPdf }, book, { bookDress }, { sheetTexts }] = await Promise.all([
    import("./character-sheet-pdf"),
    import("@/lib/book/book-download"),
    import("@/lib/book/book-dress"),
    import("./sheet-texts"),
  ]);
  const or = <Value>(made: Promise<Value>) => made.catch(() => undefined);
  const [fonts, dress, texts, portrait] = await Promise.all([or(book.fonts(t)), or(bookDress("book")), or(sheetTexts(character, { t, locale })), sheetPicture(character.portrait?.url, face)]);
  return buildCharacterSheetPdf(character, {
    fonts,
    rasterizer: book.systemRasterizer(),
    look: dress?.look,
    images: dress?.images,
    texts,
    portraitBytes: portrait,
    t,
    locale,
    paper: book.paperOf(locale),
  });
}

// The sheet as a PDF file, for a download or a share (src/lib/share).
export async function characterSheetPdfBlob(character: PdfCharacter, reader: SheetReader): Promise<Blob> {
  const bytes = await sheetBytes(character, reader);
  // Copy into a fresh ArrayBuffer so the Blob never sees a SharedArrayBuffer-backed view.
  return new Blob([bytes.slice()], { type: "application/pdf" });
}

function characterSheetPdfName(character: PdfCharacter): string {
  return `${[slugOf(character.name), "character-sheet"].filter((part) => part !== "").join("-")}.pdf`;
}

// The sheet with its file name, to look at and save (usePdfPreview.tsx).
export async function characterSheetPdf(character: PdfCharacter, reader: SheetReader): Promise<MadePdf> {
  return { name: characterSheetPdfName(character), bytes: await sheetBytes(character, reader) };
}
