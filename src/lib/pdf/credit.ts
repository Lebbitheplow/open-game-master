// The quiet credit a PDF made by the app carries (docs/sharing.md): one small
// line at the foot of every page, a real link to the project's site, and the
// document's own Creator field. Environment-agnostic like the builders, so a
// sheet, a one-shot or any later export calls the same thing.

import { PDFString, rgb, type PDFDocument, type PDFFont } from "pdf-lib";
import { CREDIT_LINE, OGM_SITE } from "@/lib/share/caption-logic";

export const PDF_CREDIT_TEXT = "Made with Open Game Master · opengamemaster.com";

// `from`: the first page that carries it, for a book whose cover names the
// maker itself.
export function addPdfCredit(doc: PDFDocument, font: PDFFont, options: { size?: number; y?: number; from?: number } = {}): void {
  const size = options.size ?? 7;
  const y = options.y ?? 9;
  // Helvetica (WinAnsi) has the middle dot; a font without it would throw,
  // so the line falls back to the plain credit.
  let text = PDF_CREDIT_TEXT;
  try {
    font.encodeText(text);
  } catch {
    text = CREDIT_LINE;
  }
  doc.setCreator("Open Game Master");
  doc.setProducer("Open Game Master");
  for (const page of doc.getPages().slice(options.from ?? 0)) {
    const { width } = page.getSize();
    const textWidth = font.widthOfTextAtSize(text, size);
    const x = (width - textWidth) / 2;
    page.drawText(text, { x, y, size, font, color: rgb(0.45, 0.42, 0.38) });
    const link = doc.context.register(
      doc.context.obj({
        Type: "Annot",
        Subtype: "Link",
        Rect: [x, y - 2, x + textWidth, y + size + 1],
        Border: [0, 0, 0],
        A: { Type: "Action", S: "URI", URI: PDFString.of(OGM_SITE) },
      }),
    );
    page.node.addAnnot(link);
  }
}
