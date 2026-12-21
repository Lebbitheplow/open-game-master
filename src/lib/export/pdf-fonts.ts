import { readFile } from "node:fs/promises";
import path from "node:path";
import type { BookFonts } from "@/lib/book/book-pdf";

// The adventure book's typefaces, read from the server's own public folder
// for the story PDF: the files the browser fetches for the workshop's book
// (src/lib/book/book-download.ts), so both read the same. The server runs
// from its own folder, in the Docker image and in the apps alike.
const FILES = {
  serif: "book-serif",
  bold: "book-serif-bold",
  italic: "book-serif-italic",
  display: "book-display",
  displayBold: "book-display-bold",
} as const;

let cached: Promise<BookFonts> | null = null;

export function loadBookFonts(): Promise<BookFonts> {
  cached ??= (async () => {
    const dir = path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "assets", "fonts", "book");
    const entries = await Promise.all(
      Object.entries(FILES).map(async ([name, file]) => [name, new Uint8Array(await readFile(path.join(dir, `${file}.ttf`)))] as const),
    );
    return Object.fromEntries(entries) as BookFonts;
  })().catch((error: unknown) => {
    cached = null;
    throw new Error(`The story PDF's typefaces are missing from public/assets/fonts/book: ${error instanceof Error ? error.message : String(error)}`);
  });
  return cached;
}
