// A Word document's body (word/document.xml inside the .docx zip) read as
// Markdown, so the adventure import reads it with the same text reader it
// reads Markdown and pasted text with (src/lib/text-import): headings by
// their paragraph style, bold runs as **...**, lists as "- ", tables as
// "| a | b |" rows, and a shaded paragraph (a read-aloud box) as "> ".
// Read from the XML directly: a document's words are all there is to take,
// and no library is needed for that. Pure.

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function decodeXml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const value = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(value) && value > 0 && value < 0x110000 ? String.fromCodePoint(value) : "";
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

// Which paragraph styles are headings, by the style's id: "Heading1" in an
// English document, "berschrift1" or "Titre1" in others, so the names in
// styles.xml decide ("heading 1", "Title").
export function headingStyles(stylesXml: string): Map<string, number> {
  const out = new Map<string, number>([
    ["Title", 1],
    ["Subtitle", 2],
  ]);
  for (let level = 1; level <= 6; level += 1) out.set(`Heading${level}`, level);
  for (const style of stylesXml.matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g)) {
    const name = /<w:name\s+w:val="([^"]+)"/.exec(style[2])?.[1]?.toLowerCase() ?? "";
    const heading = /^heading\s*(\d)$/.exec(name);
    if (heading) out.set(style[1], Math.min(6, Number(heading[1])));
    else if (name === "title") out.set(style[1], 1);
    else if (name === "subtitle") out.set(style[1], 2);
  }
  return out;
}

const isOn = (props: string, tag: string) => {
  const match = new RegExp(`<w:${tag}(?:\\s+w:val="([^"]*)")?\\s*/>`).exec(props);
  return Boolean(match) && !/^(0|false|off|none)$/i.test(match?.[1] ?? "");
};

// One paragraph's words, with its bold runs marked.
function paragraphText(xml: string): { text: string; allBold: boolean } {
  const parts: Array<{ text: string; bold: boolean }> = [];
  for (const run of xml.matchAll(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g)) {
    const props = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(run[1])?.[1] ?? "";
    const bold = isOn(props, "b");
    let text = "";
    for (const piece of run[1].matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\s*\/>|<w:br\s*\/>|<w:cr\s*\/>/g)) {
      if (piece[0].startsWith("<w:tab")) text += " ";
      else if (piece[0].startsWith("<w:br") || piece[0].startsWith("<w:cr")) text += "\n";
      else text += decodeXml(piece[1] ?? "");
    }
    if (!text) continue;
    const last = parts[parts.length - 1];
    if (last && last.bold === bold) last.text += text;
    else parts.push({ text, bold });
  }
  const words = parts.filter((part) => part.text.trim());
  const allBold = words.length > 0 && words.every((part) => part.bold);
  const text = parts
    .map((part) => {
      if (!part.bold || !part.text.trim()) return part.text;
      const lead = /^\s*/.exec(part.text)![0];
      const tail = /\s*$/.exec(part.text)![0];
      return `${lead}**${part.text.trim()}**${tail}`;
    })
    .join("")
    .replace(/[ \t]+/g, " ");
  return { text, allBold };
}

function paragraphMarkdown(xml: string, headings: Map<string, number>): string {
  const props = /<w:pPr>([\s\S]*?)<\/w:pPr>/.exec(xml)?.[1] ?? "";
  const { text, allBold } = paragraphText(xml);
  const lines = text.split("\n").map((line) => line.trim());
  if (!lines.some(Boolean)) return "";
  const style = /<w:pStyle\s+w:val="([^"]+)"/.exec(props)?.[1] ?? "";
  const level = headings.get(style);
  if (level) return `${"#".repeat(level)} ${lines.join(" ").replace(/\*\*/g, "").trim()}`;
  // A bold line on its own is a title at the size of the body, as a book
  // sets a room's or a creature's name.
  const body = allBold && lines.length === 1 ? `**${lines[0].replace(/\*\*/g, "").trim()}**` : lines.filter(Boolean).join("\n");
  if (/<w:numPr>/.test(props)) return body.split("\n").map((line) => `- ${line}`).join("\n");
  const fill = /<w:shd\b[^>]*w:fill="([0-9A-Fa-f]{6})"/.exec(props)?.[1];
  if (fill && !/^(ffffff|auto)$/i.test(fill)) return body.split("\n").map((line) => `> ${line}`).join("\n");
  return body;
}

function tableMarkdown(xml: string): string {
  const rows: string[] = [];
  for (const row of xml.matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)) {
    const cells: string[] = [];
    for (const cell of row[1].matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g)) {
      const words = [...cell[1].matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)].map((paragraph) => paragraphText(paragraph[0]).text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim()).filter(Boolean);
      cells.push(words.join(" ").replace(/\|/g, "/"));
    }
    if (cells.some(Boolean)) rows.push(`| ${cells.join(" | ")} |`);
  }
  if (!rows.length) return "";
  // A header rule after the first row, as Markdown has it.
  const columns = rows[0].split("|").length - 2;
  return [rows[0], `|${" --- |".repeat(Math.max(1, columns))}`, ...rows.slice(1)].join("\n");
}

// The document as Markdown, paragraph by paragraph with a blank line
// between, in the order the body holds them.
export function docxToMarkdown(documentXml: string, stylesXml = ""): string {
  const headings = headingStyles(stylesXml);
  const body = /<w:body\b[^>]*>([\s\S]*)<\/w:body>/.exec(documentXml)?.[1] ?? documentXml;
  const out: string[] = [];
  for (const piece of body.matchAll(/<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*\/>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g)) {
    const xml = piece[0];
    const markdown = xml.startsWith("<w:tbl") ? tableMarkdown(xml) : paragraphMarkdown(xml, headings);
    if (markdown) out.push(markdown);
  }
  return out.join("\n\n");
}

// A document's title as Word keeps it (docProps/core.xml), or "".
export function docxTitle(coreXml: string): string {
  return decodeXml(/<dc:title>([^<]*)<\/dc:title>/.exec(coreXml)?.[1] ?? "").trim().slice(0, 200);
}
