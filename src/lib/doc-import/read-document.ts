import { DOCUMENT_LIMITS, documentFormatOf, documentTitle, isNoteFile, type DocumentFormat, type DocumentPart } from "@/lib/doc-import/document-logic";
import { docxTitle, docxToMarkdown } from "@/lib/doc-import/docx-logic";
import { readZipDirectory, readZipEntry, readZipText, ZipRefusal, type ZipEntry } from "@/lib/doc-import/zip-logic";

// A document read in the page, as a PDF is (src/lib/pdf-import/read-pdf.ts):
// the file never leaves the device, only its words do. A Word document is a
// zip of XML whose body is read as Markdown (docx-logic.ts); a notes
// archive is a zip of Markdown, text and Word files, one part each. The
// zips are read by zip-logic.ts with the platform's own inflate, so the
// page, and the apps that carry these screens, need no zip library.

export type ReadDocument = {
  head: { fileName: string; title: string; pageCount: number; outline: never[] };
  format: DocumentFormat;
  parts: DocumentPart[];
  // What was left out, in plain words (files past the limits, files the
  // import cannot read).
  skipped: string[];
};

export class DocumentRefusal extends Error {}

// The platform's raw inflate, which every browser the apps run in has.
async function inflate(deflated: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") throw new DocumentRefusal("This browser cannot open zipped files. Update it, or import the notes one file at a time.");
  const stream = new Blob([deflated as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

type Zip = { bytes: Uint8Array; entries: Map<string, ZipEntry> };

function openZip(bytes: Uint8Array): Zip {
  try {
    return { bytes, entries: new Map(readZipDirectory(bytes).map((entry) => [entry.name, entry])) };
  } catch (error) {
    throw new DocumentRefusal(error instanceof ZipRefusal ? error.message : "That file is not a readable zip. Export the notes again and pick the .zip.");
  }
}

async function zipText(zip: Zip, name: string): Promise<string> {
  const entry = zip.entries.get(name);
  if (!entry) return "";
  try {
    return await readZipText(zip.bytes, entry, inflate);
  } catch (error) {
    throw new DocumentRefusal(error instanceof ZipRefusal || error instanceof DocumentRefusal ? error.message : `${name} could not be read.`);
  }
}

async function docxText(zip: Zip): Promise<{ markdown: string; title: string }> {
  if (!zip.entries.has("word/document.xml")) throw new DocumentRefusal("That Word file has no document inside it. Save it again as a .docx and pick it.");
  const [body, styles, core] = await Promise.all([zipText(zip, "word/document.xml"), zipText(zip, "word/styles.xml"), zipText(zip, "docProps/core.xml")]);
  return { markdown: docxToMarkdown(body, styles), title: docxTitle(core) };
}

const clip = (text: string, skipped: string[], name: string) => {
  if (text.length <= DOCUMENT_LIMITS.partChars) return text;
  skipped.push(`${name} is longer than an import reads; its end was left out.`);
  return text.slice(0, DOCUMENT_LIMITS.partChars);
};

export async function readDocument(file: File): Promise<ReadDocument> {
  const format = documentFormatOf(file.name);
  if (!format || format === "pdf") throw new DocumentRefusal("Pick a Word document (.docx), Markdown (.md), text (.txt) or a .zip of notes.");
  const skipped: string[] = [];
  let parts: DocumentPart[] = [];
  let metaTitle = "";
  if (format === "docx") {
    const { markdown, title } = await docxText(openZip(new Uint8Array(await file.arrayBuffer())));
    metaTitle = title;
    parts = [{ n: 1, name: file.name, format: "markdown", text: clip(markdown, skipped, file.name) }];
  } else if (format === "markdown" || format === "text") {
    parts = [{ n: 1, name: file.name, format, text: clip(await file.text(), skipped, file.name) }];
  } else {
    const zip = openZip(new Uint8Array(await file.arrayBuffer()));
    const names = [...zip.entries.values()]
      .filter((entry) => !entry.directory && isNoteFile(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
    let total = 0;
    for (const name of names) {
      if (parts.length >= DOCUMENT_LIMITS.parts) {
        skipped.push(`Only the first ${DOCUMENT_LIMITS.parts} notes were read; import the rest from a second archive.`);
        break;
      }
      const text = /\.docx$/i.test(name) ? (await docxText(openZip(await readZipEntry(zip.bytes, zip.entries.get(name)!, inflate)))).markdown : await zipText(zip, name);
      if (!text.trim()) continue;
      if (total + text.length > DOCUMENT_LIMITS.totalChars) {
        skipped.push("The archive holds more text than an import reads; the last notes were left out.");
        break;
      }
      total += text.length;
      parts.push({ n: parts.length + 1, name, format: /\.txt$/i.test(name) ? "text" : "markdown", text: clip(text, skipped, name) });
    }
    if (!parts.length) throw new DocumentRefusal("No notes were found in that archive: it needs Markdown (.md), text (.txt) or Word (.docx) files.");
  }
  if (!parts.some((part) => part.text.trim())) throw new DocumentRefusal("That file has no words in it to read.");
  const title = documentTitle(file.name, metaTitle, parts);
  return { head: { fileName: file.name.slice(0, 200), title, pageCount: parts.length, outline: [] }, format, parts, skipped };
}
