import { OGM_SITE } from "@/lib/share/caption-logic";
import { ENGLISH_LABELS, paragraphsOf, type ExportItem } from "@/lib/export/export-model";
import { documentSections, type StoryDocument } from "@/lib/export/story-document";

// Renders a StoryDocument as Markdown: plain text that reads well as it is
// and drops into a notes app, a wiki or a Discord post. Headings make the
// outline (# title, ## section, ### entry); the story's lines are a quote
// per speaker.

// Text written by the table is kept as written, except what Markdown would
// read as its own: a leading "#", ">" or list mark, and the inline marks.
function escapeMarkdown(text: string): string {
  return text
    .replace(/([\\`*_[\]<>|])/g, "\\$1")
    .replace(/^(\s*)([#>+-]|\d+\.)(\s)/gm, "$1\\$2$3");
}

function block(text: string): string {
  return paragraphsOf(text)
    .map((paragraph) => escapeMarkdown(paragraph).replace(/\n/g, "  \n"))
    .join("\n\n");
}

function itemMarkdown(item: ExportItem, secretLabel: string): string {
  if (item.level === 1) {
    return [`### ${escapeMarkdown(item.heading ?? "")}`, item.body ? block(item.body) : ""].filter(Boolean).join("\n\n");
  }
  const parts: string[] = [];
  if (item.heading) {
    parts.push(`#### ${escapeMarkdown(item.heading)}${item.secret ? ` *(${escapeMarkdown(secretLabel)})*` : ""}`);
  }
  if (item.meta) {
    parts.push(`*${escapeMarkdown(item.meta)}*`);
  }
  if (item.bullets?.length) {
    parts.push(item.bullets.map((bullet) => `- ${escapeMarkdown(bullet)}`).join("\n"));
  }
  if (item.body) {
    parts.push(block(item.body));
  }
  if (item.lines?.length) {
    if (item.linesHeading) {
      parts.push(`**${escapeMarkdown(item.linesHeading)}**`);
    }
    parts.push(
      item.lines
        .map((line) => {
          const time = line.time ? `${escapeMarkdown(line.time)} ` : "";
          const text = escapeMarkdown(line.text.trim()).replace(/\n+/g, " ");
          return `> ${time}**${escapeMarkdown(line.speaker)}:** ${text}`;
        })
        .join("\n>\n"),
    );
  }
  return parts.join("\n\n");
}

export function renderStoryMarkdown(doc: StoryDocument): string {
  const labels = doc.labels ?? ENGLISH_LABELS;
  const sections = documentSections(doc);
  const metaBits = [doc.scopeLabel ?? "", doc.meta.theme, `Level ${doc.meta.startingLevel} start`, doc.meta.difficulty, doc.meta.status].filter(Boolean);
  const out: string[] = [`# ${escapeMarkdown(doc.title)}`, `*${metaBits.map(escapeMarkdown).join(" · ")}*`];
  if (doc.copy === "gm") {
    out.push(`> **${escapeMarkdown(labels.gmCopy)}**`);
  }
  if (doc.premise.trim()) {
    out.push(block(doc.premise));
  }
  if (sections.length > 1) {
    out.push(`**${escapeMarkdown(labels.contents)}**`, sections.map((section, index) => `${index + 1}. ${escapeMarkdown(section.title)}`).join("\n"));
  }
  for (const section of sections) {
    out.push(`## ${escapeMarkdown(section.title)}`);
    if (section.intro) {
      out.push(`*${escapeMarkdown(section.intro)}*`);
    }
    for (const item of section.items) {
      const text = itemMarkdown(item, labels.secret);
      if (text) out.push(text);
    }
  }
  const date = new Date(doc.meta.exportedAt).toLocaleString(doc.locale ?? "en");
  out.push("---", `*${escapeMarkdown(labels.exportedOn.replace("{date}", date))} ${escapeMarkdown(labels.madeWith)} [Open Game Master](${OGM_SITE}).*`);
  return `${out.join("\n\n")}\n`;
}
