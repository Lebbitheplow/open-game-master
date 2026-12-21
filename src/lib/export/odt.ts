import JSZip from "jszip";
import { OGM_SITE } from "@/lib/share/caption-logic";
import { ENGLISH_LABELS, paragraphsOf, type ExportItem, type ExportSection } from "@/lib/export/export-model";
import { documentSections, escapeXml, type StoryDocument } from "@/lib/export/story-document";

// Renders a StoryDocument as an .odt (OpenDocument Text): a ZIP of ODF XML
// parts. Chapters are outline-level headings, so LibreOffice indexes them into
// the table of contents, which regenerates page numbers and links on
// Tools > Update > Indexes and Tables.

const OFFICE_NS = [
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"',
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"',
  'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"',
  'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"',
  'xmlns:dc="http://purl.org/dc/elements/1.1/"',
  'xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0"',
  'xmlns:xlink="http://www.w3.org/1999/xlink"',
].join(" ");

// A text run with ODF soft line breaks for embedded newlines.
function inlineText(text: string): string {
  return escapeXml(text).replace(/\n/g, "<text:line-break/>");
}

function paragraph(styleName: string, text: string): string {
  return `<text:p text:style-name="${styleName}">${inlineText(text)}</text:p>`;
}

function bulletList(items: string[]): string {
  if (!items.length) {
    return "";
  }
  const entries = items
    .map(
      (item) =>
        `<text:list-item><text:p text:style-name="List_20_Bullet">${inlineText(item)}</text:p></text:list-item>`,
    )
    .join("");
  return `<text:list text:style-name="ODMBullets">${entries}</text:list>`;
}

function summaryParagraphs(text: string): string {
  return paragraphsOf(text)
    .map((block) => paragraph("Standard", block))
    .join("");
}

function heading(level: 1 | 2 | 3 | 4, text: string): string {
  return `<text:h text:style-name="Heading_20_${level}" text:outline-level="${level}">${escapeXml(text)}</text:h>`;
}

function itemBody(item: ExportItem, secretLabel: string): string {
  if (item.level === 1) {
    return heading(2, item.heading ?? "") + (item.body ? summaryParagraphs(item.body) : "");
  }
  const title = item.heading
    ? `<text:h text:style-name="Heading_20_3" text:outline-level="3">${escapeXml(item.heading)}${
        item.secret ? ` <text:span text:style-name="Secret">(${escapeXml(secretLabel)})</text:span>` : ""
      }</text:h>`
    : "";
  const lines = item.lines?.length
    ? (item.linesHeading ? heading(4, item.linesHeading) : "") +
      item.lines
        .map(
          (line) =>
            `<text:p text:style-name="Standard">${line.time ? `<text:span text:style-name="Time">${escapeXml(line.time)}</text:span>  ` : ""}<text:span text:style-name="Speaker">${escapeXml(
              line.speaker,
            )}</text:span>  ${inlineText(line.text)}</text:p>`,
        )
        .join("")
    : "";
  return (
    title +
    (item.meta ? paragraph("Subtitle", item.meta) : "") +
    bulletList(item.bullets ?? []) +
    (item.body ? summaryParagraphs(item.body) : "") +
    lines
  );
}

function tableOfContents(sections: ExportSection[], title: string): string {
  const entries = sections.map((section) => paragraph("Contents_20_1", section.title)).join("");
  return `<text:table-of-content text:style-name="Sect1" text:protected="true" text:name="Table of Contents">
    <text:table-of-content-source text:outline-level="2" text:use-outline-level="true">
      <text:index-title-template text:style-name="Contents_20_Heading">${escapeXml(title)}</text:index-title-template>
      <text:table-of-content-entry-template text:outline-level="1" text:style-name="Contents_20_1">
        <text:index-entry-link-start text:style-name="Internet_20_Link"/>
        <text:index-entry-chapter/>
        <text:index-entry-text/>
        <text:index-entry-tab-stop style:type="right" style:leader-char="."/>
        <text:index-entry-page-number/>
        <text:index-entry-link-end/>
      </text:table-of-content-entry-template>
    </text:table-of-content-source>
    <text:index-body>
      <text:index-title text:name="Table of Contents_Head"><text:p text:style-name="Contents_20_Heading">${escapeXml(title)}</text:p></text:index-title>
      ${entries}
    </text:index-body>
  </text:table-of-content>`;
}

function buildContentXml(doc: StoryDocument): string {
  const labels = doc.labels ?? ENGLISH_LABELS;
  const sections = documentSections(doc);
  const metaBits = [doc.scopeLabel ?? "", doc.meta.theme, `Level ${doc.meta.startingLevel} start`, doc.meta.difficulty, doc.meta.status].filter(Boolean);

  const body =
    paragraph("Title", doc.title) +
    paragraph("Subtitle", metaBits.join("  ·  ")) +
    (doc.copy === "gm" ? paragraph("GmCopy", labels.gmCopy) : "") +
    (doc.premise.trim() ? paragraph("Standard", doc.premise) : "") +
    tableOfContents(sections, labels.contents) +
    sections
      .map(
        (section) =>
          heading(1, section.title) +
          (section.intro ? paragraph("Subtitle", section.intro) : "") +
          section.items.map((item) => itemBody(item, labels.secret)).join(""),
      )
      .join("") +
    // The quiet credit every export carries (docs/sharing.md), a real link.
    `<text:p text:style-name="Standard">${escapeXml(labels.madeWith)} <text:a xlink:type="simple" xlink:href="${OGM_SITE}">Open Game Master</text:a></text:p>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content ${OFFICE_NS} office:version="1.3">
  <office:automatic-styles>
    <text:list-style style:name="ODMBullets">
      <text:list-level-style-bullet text:level="1" text:bullet-char="•">
        <style:list-level-properties text:list-level-position-and-space-mode="label-alignment">
          <style:list-level-label-alignment text:label-followed-by="listtab" fo:margin-left="0.5cm" fo:text-indent="-0.5cm"/>
        </style:list-level-properties>
      </text:list-level-style-bullet>
    </text:list-style>
  </office:automatic-styles>
  <office:body>
    <office:text>
      ${body}
    </office:text>
  </office:body>
</office:document-content>`;
}

function buildStylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles ${OFFICE_NS} office:version="1.3">
  <office:styles>
    <style:style style:name="Standard" style:family="paragraph" style:class="text">
      <style:paragraph-properties fo:margin-top="0cm" fo:margin-bottom="0.212cm"/>
      <style:text-properties fo:font-family="Georgia" fo:font-size="11pt"/>
    </style:style>
    <style:style style:name="Title" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:margin-top="0cm" fo:margin-bottom="0.2cm"/>
      <style:text-properties fo:font-size="26pt" fo:font-weight="bold" fo:color="#8a6d1f"/>
    </style:style>
    <style:style style:name="Subtitle" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:margin-bottom="0.4cm"/>
      <style:text-properties fo:font-size="11pt" fo:font-style="italic" fo:color="#6b6b6b"/>
    </style:style>
    <style:style style:name="Heading_20_1" style:display-name="Heading 1" style:family="paragraph" style:parent-style-name="Standard" style:default-outline-level="1">
      <style:paragraph-properties fo:margin-top="0.5cm" fo:margin-bottom="0.2cm"/>
      <style:text-properties fo:font-size="17pt" fo:font-weight="bold" fo:color="#8a6d1f"/>
    </style:style>
    <style:style style:name="Heading_20_2" style:display-name="Heading 2" style:family="paragraph" style:parent-style-name="Standard" style:default-outline-level="2">
      <style:paragraph-properties fo:margin-top="0.35cm" fo:margin-bottom="0.15cm"/>
      <style:text-properties fo:font-size="12pt" fo:font-weight="bold" style:text-transform="uppercase" fo:color="#6b6b6b"/>
    </style:style>
    <style:style style:name="Heading_20_3" style:display-name="Heading 3" style:family="paragraph" style:parent-style-name="Standard" style:default-outline-level="3">
      <style:paragraph-properties fo:margin-top="0.3cm" fo:margin-bottom="0.1cm"/>
      <style:text-properties fo:font-size="13pt" fo:font-weight="bold" fo:color="#8a6d1f"/>
    </style:style>
    <style:style style:name="Heading_20_4" style:display-name="Heading 4" style:family="paragraph" style:parent-style-name="Standard" style:default-outline-level="4">
      <style:paragraph-properties fo:margin-top="0.25cm" fo:margin-bottom="0.1cm"/>
      <style:text-properties fo:font-size="10pt" fo:font-weight="bold" style:text-transform="uppercase" fo:color="#6b6b6b"/>
    </style:style>
    <style:style style:name="GmCopy" style:family="paragraph" style:parent-style-name="Standard">
      <style:text-properties fo:font-weight="bold" fo:color="#b91c1c"/>
    </style:style>
    <style:style style:name="Time" style:family="text">
      <style:text-properties fo:font-size="9pt" fo:color="#808080"/>
    </style:style>
    <style:style style:name="Secret" style:family="text">
      <style:text-properties fo:font-style="italic" fo:color="#b91c1c"/>
    </style:style>
    <style:style style:name="Contents_20_Heading" style:display-name="Contents Heading" style:family="paragraph" style:parent-style-name="Standard">
      <style:text-properties fo:font-size="15pt" fo:font-weight="bold" fo:color="#8a6d1f"/>
    </style:style>
    <style:style style:name="Contents_20_1" style:display-name="Contents 1" style:family="paragraph" style:parent-style-name="Standard"/>
    <style:style style:name="List_20_Bullet" style:display-name="List Bullet" style:family="paragraph" style:parent-style-name="Standard"/>
    <style:style style:name="Speaker" style:family="text">
      <style:text-properties fo:font-weight="bold" fo:color="#8a6d1f"/>
    </style:style>
    <style:style style:name="Internet_20_Link" style:display-name="Internet Link" style:family="text">
      <style:text-properties fo:color="#b8860b" style:text-underline-style="solid"/>
    </style:style>
  </office:styles>
</office:document-styles>`;
}

function buildMetaXml(doc: StoryDocument): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document-meta ${OFFICE_NS} office:version="1.3">
  <office:meta>
    <meta:generator>Open Game Master</meta:generator>
    <dc:title>${escapeXml(doc.scopeLabel ? `${doc.title}: ${doc.scopeLabel}` : doc.title)}</dc:title>
    <dc:creator>Open Game Master</dc:creator>
    <meta:creation-date>${escapeXml(doc.meta.exportedAt)}</meta:creation-date>
    <dc:date>${escapeXml(doc.meta.exportedAt)}</dc:date>
  </office:meta>
</office:document-meta>`;
}

function buildManifestXml(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">
  <manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="application/vnd.oasis.opendocument.text"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`;
}

export async function renderStoryOdt(doc: StoryDocument): Promise<Uint8Array> {
  const zip = new JSZip();
  // The mimetype part must be the first entry and stored uncompressed.
  zip.file("mimetype", "application/vnd.oasis.opendocument.text", { compression: "STORE" });
  zip.file("content.xml", buildContentXml(doc));
  zip.file("styles.xml", buildStylesXml());
  zip.file("meta.xml", buildMetaXml(doc));
  zip.file("META-INF/manifest.xml", buildManifestXml());
  return zip.generateAsync({ type: "uint8array" });
}
