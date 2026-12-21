import { DOCUMENT_LIMITS, documentFormatOf, documentTitle, isNoteFile, type DocumentFormat, type DocumentPart } from "@/lib/doc-import/document-logic";
import { docxTitle, docxToMarkdown } from "@/lib/doc-import/docx-logic";

// A document read in the page, as a PDF is (src/lib/pdf-import/read-pdf.ts):
// the file never leaves the device, only its words do. A Word document is a
// zip of XML whose body is read as Markdown (docx-logic.ts); a notes
// archive is a zip of Markdown, text and Word files, one part each. The zip
// reader is the one the app already ships (jszip), loaded only when a
// document is picked.

export type ReadDocument = {
  head: { fileName: string; title: string; pageCount: number; outline: never[] };
  format: DocumentFormat;
  parts: DocumentPart[];
  // What was left out, in plain words (files past the limits, files the
  // import cannot read).
  skipped: string[];
};

export class DocumentRefusal extends Error {}

type Zip = { files: Record<string, { dir: boolean; async(type: "string"): Promise<string>; async(type: "uint8array"): Promise<Uint8Array> }> };

async function openZip(data: ArrayBuffer | Uint8Array): Promise<Zip> {
  const { default: JSZip } = await import("jszip");
  try {
    return (await JSZip.loadAsync(data)) as unknown as Zip;
  } catch {
    throw new DocumentRefusal("That file is not a readable zip. Export the notes again and pick the .zip.");
  }
}

async function docxText(zip: Zip): Promise<{ markdown: string; title: string }> {
  const body = zip.files["word/document.xml"];
  if (!body) throw new DocumentRefusal("That Word file has no document inside it. Save it again as a .docx and pick it.");
  const styles = zip.files["word/styles.xml"] ? await zip.files["word/styles.xml"].async("string") : "";
  const core = zip.files["docProps/core.xml"] ? await zip.files["docProps/core.xml"].async("string") : "";
  return { markdown: docxToMarkdown(await body.async("string"), styles), title: docxTitle(core) };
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
    const { markdown, title } = await docxText(await openZip(await file.arrayBuffer()));
    metaTitle = title;
    parts = [{ n: 1, name: file.name, format: "markdown", text: clip(markdown, skipped, file.name) }];
  } else if (format === "markdown" || format === "text") {
    parts = [{ n: 1, name: file.name, format, text: clip(await file.text(), skipped, file.name) }];
  } else {
    const zip = await openZip(await file.arrayBuffer());
    const names = Object.keys(zip.files)
      .filter((name) => !zip.files[name].dir && isNoteFile(name))
      .sort((a, b) => a.localeCompare(b));
    let total = 0;
    for (const name of names) {
      if (parts.length >= DOCUMENT_LIMITS.parts) {
        skipped.push(`Only the first ${DOCUMENT_LIMITS.parts} notes were read; import the rest from a second archive.`);
        break;
      }
      const text = /\.docx$/i.test(name) ? (await docxText(await openZip(await zip.files[name].async("uint8array")))).markdown : await zip.files[name].async("string");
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
