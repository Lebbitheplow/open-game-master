import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, type PDFFont, type PDFImage } from "pdf-lib";
import { drawOp, faceOf, furniture, type BookFonts, type Fonts } from "@/lib/book/book-pdf";
import { Flow, geometryFor } from "@/lib/book/book-flow";
import { INK, LEADING, MUTED, heading, pageOf, prose, sidebar, span, type Writer } from "@/lib/book/book-style";
import { PLAIN_LOOK, type BookLook } from "@/lib/book/book-look-logic";
import { FALLBACK_FACES, type Faces } from "@/lib/book/book-type";
import { addPdfCredit } from "@/lib/pdf/credit";
import { translate, type Locale } from "@/lib/messages-logic";
import { anchorOf, ENGLISH_LABELS, type ExportItem, type ExportLabels, type ExportSection } from "@/lib/export/export-model";
import { documentSections, type StoryDocument } from "@/lib/export/story-document";
import { evenGlyphs, isSettable, lettersBeyond } from "@/lib/export/pdf-fonts-logic";

// The story as a PDF, set with the adventure book's flow, typefaces and
// warm paper (src/lib/book): real text that can be searched and copied, a
// contents page with page numbers, the section's name at the foot of every
// page. Built on the server in steps, with a pause between them, so a long
// campaign's export never holds the server still while it is set.

export type StoryPdfOptions = {
  fonts: BookFonts;
  // Faces for writing the book's lack (Chinese, Thai, Hebrew), in the order
  // the page tries them: src/lib/export/pdf-fonts.ts finds or fetches them.
  fallbacks?: Uint8Array[];
  // "letter" for English, A4 elsewhere, unless the caller says.
  pageSize?: "letter" | "a4";
  // The inks of the campaign's theme (book-look-logic.ts lookInks).
  look?: BookLook;
  onProgress?: (done: number, total: number) => void;
  cancelled?: () => boolean;
};

export type StoryPdf = {
  bytes: Uint8Array;
  // Letters no face here could set, each once: they print as the book's
  // empty box, and the export says which writing they belong to.
  missing: number[];
  missingLetters: boolean;
};

// Every word the PDF prints, for choosing the faces that can set it.
export function storyPdfText(doc: StoryDocument): string {
  const labels = doc.labels ?? ENGLISH_LABELS;
  const parts: string[] = [doc.title, doc.premise, doc.scopeLabel ?? "", doc.meta.theme, doc.meta.difficulty, labels.contents, labels.secret, labels.gmCopy];
  for (const section of documentSections(doc)) {
    parts.push(section.title, section.intro ?? "");
    for (const item of section.items) {
      parts.push(item.heading ?? "", item.meta ?? "", item.body ?? "", item.linesHeading ?? "", ...(item.bullets ?? []));
      for (const line of item.lines ?? []) parts.push(line.time ?? "", line.speaker, line.text);
    }
  }
  return parts.join("\n");
}

const tick = () => new Promise((resolve) => setImmediate(resolve));
const PAUSE_EVERY = 120;

function itemOps(w: Writer, item: ExportItem, labels: ExportLabels): void {
  if (item.level === 1) {
    w.flow.need(LEADING * 5);
    w.flow.advance(8);
    w.flow.text([span(item.heading ?? "", "displayBold", 13, w.look.title)], 16, { align: "center", keep: 1 });
    w.flow.op({ k: "line", x1: w.flow.x + w.flow.width * 0.3, y1: w.flow.y + 2, x2: w.flow.x + w.flow.width * 0.7, y2: w.flow.y + 2, color: w.look.rule, width: 0.6 });
    w.flow.advance(6);
    if (item.body) prose(w, item.body, { italic: true });
    return;
  }
  const write = () => {
    if (item.heading) heading(w, item.heading, { level: 3 });
    if (item.meta) {
      w.flow.text([span(item.meta, "italic", 8.6, MUTED)], 11, { align: "left", keep: 1 });
      w.flow.advance(2);
    }
    if (item.bullets?.length) prose(w, item.bullets.map((bullet) => `- ${bullet}`).join("\n"));
    if (item.body) prose(w, item.body);
    if (item.lines?.length) {
      if (item.linesHeading) {
        w.flow.advance(3);
        w.flow.text([span(item.linesHeading, "display", 8, MUTED)], 11, { align: "left", keep: 2 });
        w.flow.advance(2);
      }
      for (const line of item.lines) {
        const spans = [
          ...(line.time ? [span(`${line.time}  `, "serif", 7.8, MUTED)] : []),
          span(`${line.speaker}  `, "bold", 9.2, line.kind === "dm" ? w.look.title : INK),
          span(line.text.replace(/\s*\n+\s*/g, " "), "serif", 9.2, INK),
        ];
        w.flow.text(spans, 12.2, { align: "left", keep: 1 });
        w.flow.advance(2.5);
      }
    }
  };
  if (item.secret) {
    sidebar(w, labels.secret, write, [0.97, 0.9, 0.88]);
  } else {
    write();
  }
}

async function layout(doc: StoryDocument, sections: ExportSection[], faces: Faces, refs: Map<string, number>, options: StoryPdfOptions, pass: number): Promise<Writer | null> {
  const labels = doc.labels ?? ENGLISH_LABELS;
  const geometry = { ...geometryFor(options.pageSize ?? (doc.locale && doc.locale !== "en" ? "a4" : "letter")), columns: 1 as const };
  const flow = new Flow(geometry, faces, () => null);
  const locale = (doc.locale ?? "en") as Locale;
  const w: Writer = { flow, t: (key, vars) => translate(locale, key, vars), refs, contents: [], locale, look: options.look ?? PLAIN_LOOK };

  // The title page: the campaign, what this copy is, the premise, and the
  // contents with the page each section starts on.
  flow.newPage();
  flow.advance(70);
  flow.text([span(doc.title, "displayBold", 26, w.look.title)], 31, { align: "center", keep: 1 });
  flow.advance(6);
  const meta = [doc.scopeLabel ?? "", doc.meta.theme, doc.meta.difficulty].filter(Boolean).join("  ·  ");
  if (meta) flow.text([span(meta, "italic", 10, MUTED)], 14, { align: "center", keep: 1 });
  flow.advance(14);
  if (doc.copy === "gm") sidebar(w, labels.secret, () => prose(w, labels.gmCopy), [0.97, 0.9, 0.88]);
  if (doc.premise.trim()) prose(w, doc.premise, { italic: true });
  flow.advance(18);
  flow.text([span(labels.contents, "displayBold", 14, w.look.title)], 18, { align: "left", keep: 1 });
  flow.op({ k: "line", x1: flow.x, y1: flow.y + 2, x2: flow.x + flow.width, y2: flow.y + 2, color: w.look.rule, width: 0.8 });
  flow.advance(6);
  for (const section of sections) {
    const page = pageOf(w, anchorOf(section.id));
    flow.text([span(section.title, "serif", 10.5, INK), span(page ? `   ${page}` : "", "italic", 9, MUTED)], 15, { align: "left", keep: 1 });
  }

  let count = 0;
  const total = sections.reduce((sum, section) => sum + section.items.length, 0);
  for (const section of sections) {
    flow.head = section.title;
    flow.newPage();
    heading(w, section.title, { level: 2, anchor: anchorOf(section.id) });
    if (section.intro) prose(w, section.intro, { italic: true, color: MUTED });
    for (const item of section.items) {
      itemOps(w, item, labels);
      count += 1;
      if (count % PAUSE_EVERY === 0) {
        if (options.cancelled?.()) return null;
        options.onProgress?.(pass === 0 ? count / 2 : total / 2 + count / 2, total);
        await tick();
      }
    }
  }
  return w;
}

export async function renderStoryPdf(doc: StoryDocument, options: StoryPdfOptions): Promise<StoryPdf | null> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const fonts: Fonts = {};
  for (const name of ["serif", "bold", "italic", "display", "displayBold"] as const) {
    fonts[name] = await pdf.embedFont(options.fonts[name], { subset: true });
  }
  const faces = Object.fromEntries(Object.entries(fonts).map(([name, font]) => [name, faceOf(font as PDFFont)])) as Faces;
  // Each fallback is asked only for writing its shaper can lay out, and
  // only after the book's faces, so Latin in a Japanese line keeps the
  // book's serif.
  for (const [index, bytes] of (options.fallbacks ?? []).slice(0, FALLBACK_FACES.length).entries()) {
    const name = FALLBACK_FACES[index];
    fonts[name] = await pdf.embedFont(evenGlyphs(bytes), { subset: true });
    faces[name] = faceOf(fonts[name], isSettable);
  }
  const missing = lettersBeyond(storyPdfText(doc), (codePoint) => Object.values(faces).some((face) => face?.covers(codePoint)));
  const sections = documentSections(doc);

  // Laid out twice: the first pass learns where each section starts, the
  // second prints those pages on the contents.
  const first = await layout(doc, sections, faces, new Map(), options, 0);
  if (!first) return null;
  const w = await layout(doc, sections, faces, first.flow.anchors, options, 1);
  if (!w) return null;

  const geometry = w.flow.geometry;
  const images = new Map<string, PDFImage>();
  for (const [index, sheet] of w.flow.pages.entries()) {
    const page = pdf.addPage([geometry.width, geometry.height]);
    furniture(page, { ...sheet, kind: index === 0 ? "plate" : sheet.kind }, index + 1, fonts, geometry.width, geometry.height, index % 2 === 1, options.look);
    for (const op of [...sheet.under, ...sheet.ops]) {
      drawOp(page, op, fonts, images);
    }
    if (index % 40 === 39) {
      if (options.cancelled?.()) return null;
      await tick();
    }
  }

  pdf.setTitle(doc.scopeLabel ? `${doc.title}: ${doc.scopeLabel}` : doc.title, { showInWindowTitleBar: true });
  if (doc.premise) pdf.setSubject(doc.premise.slice(0, 500));
  addPdfCredit(pdf, fonts.serif!);
  pdf.setLanguage(doc.locale ?? "en");
  return { bytes: await pdf.save(), missing, missingLetters: missing.length > 0 };
}
