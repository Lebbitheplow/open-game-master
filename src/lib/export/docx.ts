import {
  Document,
  ExternalHyperlink,
  HeadingLevel,
  Packer,
  Paragraph,
  TableOfContents,
  TextRun,
} from "docx";
import { ENGLISH_LABELS, paragraphsOf, type ExportItem } from "@/lib/export/export-model";
import { documentSections, type StoryDocument } from "@/lib/export/story-document";
import { OGM_SITE } from "@/lib/share/caption-logic";

// Renders a StoryDocument as a .docx (OOXML). Section headings use the
// Heading 1 style and entries Heading 2, which docx turns into bookmarks
// that the TableOfContents field links to; Word/LibreOffice fill in the
// page numbers on first open.

// Splits a multi-paragraph string into styled Paragraphs, preserving single
// line breaks inside a paragraph as soft breaks.
function textParagraphs(text: string): Paragraph[] {
  return paragraphsOf(text).map((block) => {
    const lines = block.split(/\n/);
    return new Paragraph({
      children: lines.map((line, index) => new TextRun({ text: line, break: index > 0 ? 1 : undefined })),
      spacing: { after: 140 },
    });
  });
}

function lineParagraph(speaker: string, text: string, time?: string): Paragraph {
  const lines = text.split(/\n/);
  return new Paragraph({
    spacing: { after: 100 },
    children: [
      ...(time ? [new TextRun({ text: `${time}  `, color: "808080", size: 18 })] : []),
      new TextRun({ text: `${speaker}  `, bold: true }),
      ...lines.map((line, index) => new TextRun({ text: line, break: index > 0 ? 1 : undefined })),
    ],
  });
}

function itemParagraphs(item: ExportItem, secretLabel: string): Paragraph[] {
  const out: Paragraph[] = [];
  if (item.heading) {
    out.push(
      new Paragraph({
        heading: item.level === 1 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3,
        children: [
          new TextRun(item.heading),
          ...(item.secret ? [new TextRun({ text: `  (${secretLabel})`, color: "B91C1C", italics: true })] : []),
        ],
      }),
    );
  }
  if (item.meta) {
    out.push(new Paragraph({ children: [new TextRun({ text: item.meta, italics: true, color: "6B6B6B" })], spacing: { after: 100 } }));
  }
  for (const bullet of item.bullets ?? []) {
    out.push(new Paragraph({ text: bullet, bullet: { level: 0 } }));
  }
  if (item.body) {
    out.push(...textParagraphs(item.body));
  }
  if (item.lines?.length) {
    if (item.linesHeading) {
      out.push(new Paragraph({ heading: HeadingLevel.HEADING_4, children: [new TextRun(item.linesHeading)] }));
    }
    for (const line of item.lines) {
      out.push(lineParagraph(line.speaker, line.text, line.time));
    }
  }
  return out;
}

export async function renderStoryDocx(doc: StoryDocument): Promise<Uint8Array> {
  const labels = doc.labels ?? ENGLISH_LABELS;
  const metaBits = [doc.scopeLabel ?? "", doc.meta.theme, `Level ${doc.meta.startingLevel} start`, doc.meta.difficulty, doc.meta.status].filter(Boolean);

  const children: (Paragraph | TableOfContents)[] = [];

  children.push(
    new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(doc.title)] }),
    new Paragraph({
      children: [new TextRun({ text: metaBits.join("  ·  "), italics: true, color: "808080" })],
      spacing: { after: 160 },
    }),
  );
  if (doc.copy === "gm") {
    children.push(new Paragraph({ children: [new TextRun({ text: labels.gmCopy, bold: true, color: "B91C1C" })], spacing: { after: 160 } }));
  }
  if (doc.premise.trim()) {
    children.push(...textParagraphs(doc.premise));
  }

  children.push(
    new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(labels.contents)] }),
    new TableOfContents(labels.contents, {
      hyperlink: true,
      headingStyleRange: "1-2",
    }),
  );

  for (const [index, section] of documentSections(doc).entries()) {
    // The contents stand on their own page; the sections then run on.
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: index === 0, children: [new TextRun(section.title)] }));
    if (section.intro) {
      children.push(new Paragraph({ children: [new TextRun({ text: section.intro, italics: true })] }));
    }
    for (const item of section.items) {
      children.push(...itemParagraphs(item, labels.secret));
    }
  }

  // The quiet credit every export carries (docs/sharing.md), a real link.
  children.push(
    new Paragraph({
      children: [
        new TextRun(`${labels.madeWith} `),
        new ExternalHyperlink({ link: OGM_SITE, children: [new TextRun({ text: "Open Game Master", style: "Hyperlink" })] }),
      ],
    }),
  );

  const document = new Document({
    creator: "Open Game Master",
    title: doc.scopeLabel ? `${doc.title}: ${doc.scopeLabel}` : doc.title,
    description: doc.premise.slice(0, 500),
    features: { updateFields: true },
    sections: [{ properties: {}, children }],
  });

  const buffer = await Packer.toBuffer(document);
  return new Uint8Array(buffer);
}
