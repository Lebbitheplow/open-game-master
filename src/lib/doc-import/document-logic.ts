import type { Block } from "../pdf-import/layout-logic.ts";
import { textToBlocks } from "../text-import/text-blocks-logic.ts";

// Documents that are not PDFs, read into the blocks the adventure import's
// readers take (src/lib/pdf-import/draft-logic.ts draftFromBlocks), so a
// Word document, a Markdown file, plain text or a .zip of notes (an
// exported notes vault) gives up its places, people, creatures, items and
// lore the way a book does, and the same Match to SRD 5.1 review follows.
// The page reads the file (read-document.ts) and sends its parts as text;
// this turns the parts into blocks. Pure.

export const DOCUMENT_FORMATS = ["docx", "markdown", "text", "notes"] as const;
export type DocumentFormat = (typeof DOCUMENT_FORMATS)[number];

// What each is called where a person reads it (provenance-logic.ts
// IMPORT_FORMATS has the same words).
export const DOCUMENT_FORMAT_LABELS: Record<DocumentFormat | "pdf", string> = {
  pdf: "PDF",
  docx: "Word document",
  markdown: "Markdown",
  text: "plain text",
  notes: "notes archive",
};

// The import's limits: a part is a note in an archive or the whole of a
// single document. Past them the page says so and sends what fits.
export const DOCUMENT_LIMITS = {
  // An import's parts are its pages (src/lib/pdf-import/reading.ts
  // MAX_IMPORT_PAGES).
  parts: 800,
  partChars: 400_000,
  totalChars: 3_000_000,
  // Parts sent in one request.
  batch: 40,
} as const;

// A note of a sentence or two is still a note worth keeping as lore (a
// book's sections need 160 letters, src/lib/pdf-import/draft-logic.ts).
export const DOCUMENT_LORE_FLOOR = 40;

export type DocumentPart = {
  // 1-based: the part's page in the import.
  n: number;
  // The file's path inside an archive, or the file's own name.
  name: string;
  format: "markdown" | "text";
  text: string;
};

// The format a file's name says, or null for one the import cannot read.
export function documentFormatOf(fileName: string): DocumentFormat | "pdf" | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".docx")) return "docx";
  if (/\.(md|markdown|mdown)$/.test(lower)) return "markdown";
  if (lower.endsWith(".txt")) return "text";
  if (lower.endsWith(".zip")) return "notes";
  return null;
}

// The files of a notes archive worth reading: notes, not the app's own
// settings, hidden files or what a Mac leaves in a zip.
export function isNoteFile(path: string): boolean {
  if (/(^|\/)(__MACOSX|\.obsidian|\.trash|\.git|node_modules)\//i.test(path)) return false;
  if (/(^|\/)\.[^/]*$/.test(path)) return false;
  return /\.(md|markdown|mdown|txt|docx)$/i.test(path);
}

// A note's YAML front matter (Obsidian's "---" block of properties) is its
// app's bookkeeping, not its words.
export function stripFrontMatter(text: string): string {
  return text.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)\r?\n?/, "");
}

const stem = (path: string) =>
  (path.split("/").pop() ?? path)
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[_]+/g, " ")
    .trim();

const folderOf = (path: string) => {
  const parts = path.split("/").filter(Boolean);
  // An archive of one folder holding everything says nothing by it.
  return parts.length > 1 ? parts.slice(0, -1).join(" / ") : "";
};

// One heading level down, so a note's own "# Title" sits under its folder.
const demote = (text: string) => text.replace(/^(\s*(?:>\s*)?)(#{1,5})(\s)/gm, "$1#$2$3");

// The parts of a notes archive as one text each, laid out as a book: each
// folder a chapter, each note a section under it named by its file (a
// notes app titles a note by its file name), the note's own headings below
// that. A note that opens with its own title keeps that one.
export function notesAsChapters(parts: DocumentPart[], archiveTitle: string): DocumentPart[] {
  let folder: string | null = null;
  const anyFolder = parts.some((part) => folderOf(part.name));
  return parts.map((part) => {
    const here = folderOf(part.name) || (anyFolder ? "" : archiveTitle);
    const body = stripFrontMatter(part.text).trim();
    const opensWithTitle = /^#\s+\S/.test(body);
    const title = stem(part.name);
    const lines: string[] = [];
    if (here !== folder) {
      folder = here;
      if (here) lines.push(`# ${here}`);
    }
    const shifted = here ? demote(body) : body;
    lines.push(opensWithTitle ? shifted : `${here ? "##" : "#"} ${title}`, ...(opensWithTitle ? [] : [shifted]));
    return { ...part, format: "markdown" as const, text: lines.join("\n\n") };
  });
}

// Every part's blocks, each on its own page.
export function documentBlocks(parts: DocumentPart[]): Block[] {
  const out: Block[] = [];
  for (const part of parts) {
    // Plain text opens on its title; Markdown says its own with "#".
    const read = textToBlocks(part.text, { page: part.n, firstLineTitle: part.format === "text" });
    out.push(...read.blocks);
  }
  return out;
}

// The title a document gives itself: Word's own, else its first heading,
// else its file's name.
export function documentTitle(fileName: string, metaTitle: string, parts: DocumentPart[]): string {
  if (metaTitle.trim()) return metaTitle.trim().slice(0, 200);
  const first = parts[0] ? /^#\s+(.+)$/m.exec(parts[0].text)?.[1]?.trim() : "";
  return (first || stem(fileName)).slice(0, 200);
}
