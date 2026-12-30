import type { ExportEntry } from "@/lib/entry-export/export-entry-logic";
import type { Locale } from "@/lib/i18n/translate";
import { collectionBook } from "./book-collection-logic";
import { fonts, paperOf, pdfNamed, systemRasterizer, type MadePdf } from "./book-download";
import type { WornTheme } from "./book-dress";
import type { T } from "./book-style";

// Homebrew off the shelf as a PDF of its own, with no adventure around it:
// the export dialog's PDF. Set in the browser like the adventure book, and
// needing nothing from the host but the typefaces.
export async function collectionPdf(entries: ExportEntry[], about: { title: string; author: string }, input: { t: T; locale: Locale; worn?: WornTheme }): Promise<MadePdf> {
  const [{ buildAdventureBookPdf }, typefaces, dress] = await Promise.all([import("./book-pdf"), fonts(input.t), import("./book-dress").then((module) => module.bookDress("book", input.worn))]);
  const bytes = await buildAdventureBookPdf(collectionBook(entries, about), {
    fonts: typefaces,
    rasterizer: systemRasterizer(),
    images: dress.images,
    look: dress.look,
    t: input.t,
    locale: input.locale,
    pageSize: paperOf(input.locale),
  });
  return { name: pdfNamed(about.title, "homebrew"), bytes };
}
