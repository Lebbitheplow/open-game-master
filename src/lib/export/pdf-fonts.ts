import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { BookFonts } from "@/lib/book/book-pdf";

// The adventure book's typefaces, read from the server's own public folder
// for the story PDF: the files the browser fetches for the workshop's book
// (src/lib/book/book-download.ts), so both read the same.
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
    // The server runs from its own folder; a script or test runs from
    // wherever it was started, and finds the files beside this module.
    const dirs = [
      path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "assets", "fonts", "book"),
      fileURLToPath(new URL("../../../public/assets/fonts/book/", import.meta.url)),
    ];
    const read = async (file: string) => {
      for (const dir of dirs) {
        try {
          return new Uint8Array(await readFile(path.join(dir, `${file}.ttf`)));
        } catch {
          // The next place.
        }
      }
      throw new Error(`The story PDF's typeface ${file} is missing.`);
    };
    const entries = await Promise.all(Object.entries(FILES).map(async ([name, file]) => [name, await read(file)] as const));
    return Object.fromEntries(entries) as BookFonts;
  })().catch((error: unknown) => {
    cached = null;
    throw error;
  });
  return cached;
}
