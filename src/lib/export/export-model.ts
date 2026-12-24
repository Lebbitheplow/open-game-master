// The story export's shape, shared by every format (HTML, Markdown, PDF,
// Word, OpenDocument): a document is an ordered run of sections, and a
// section is a run of items. A new kind of content (the session recaps, the
// codex) plugs in as one more section built from these pieces; no renderer
// changes for it. Pure: no database, so the renderers and their tests read
// it directly.

// The sections a reader can tick, in the order the document prints them.
// "story" holds the chapters' summaries; "chronicle" adds every line of the
// story under each chapter.
export const EXPORT_SECTION_IDS = ["recaps", "story", "chronicle", "quests", "people", "facts", "lore", "notes", "transcript"] as const;
export type ExportSectionId = (typeof EXPORT_SECTION_IDS)[number];

// "json" is the campaign as data (src/lib/export/campaign-data-logic.ts),
// always whole; the others are the story as a document made of sections.
export const EXPORT_FORMATS = ["html", "md", "pdf", "docx", "odt", "json"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export type DocumentFormat = Exclude<ExportFormat, "json">;

export const CONTENT_TYPES: Record<ExportFormat, string> = {
  html: "text/html; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  odt: "application/vnd.oasis.opendocument.text",
  json: "application/json; charset=utf-8",
};

// A spoken or written line under a heading: the story's own lines, a
// transcript's, a recap's quotes.
export type ExportLine = {
  speaker: string;
  text: string;
  kind: "dm" | "player" | "voice";
  // "8:42 PM", for the voice transcript.
  time?: string;
};

export type ExportItem = {
  // 1: a heading that stands between groups (an act); 2 (the default): an
  // entry (a chapter, a person, a quest).
  level?: 1 | 2;
  heading?: string;
  // A small line above or under the heading: "Met 12 March", "Done".
  meta?: string;
  // Paragraphs, a blank line apart.
  body?: string;
  bullets?: string[];
  // A heading over the lines ("Transcript"), and the lines.
  linesHeading?: string;
  lines?: ExportLine[];
  // In the GM's copy: this is kept from the players, and the document says so.
  secret?: boolean;
};

export type ExportSection = {
  id: ExportSectionId | string;
  title: string;
  // A sentence under the title: what this section holds and for whom.
  intro?: string;
  items: ExportItem[];
};

// The words the document itself prints, in the table's language.
export type ExportLabels = {
  contents: string;
  transcript: string;
  exportedOn: string;
  madeWith: string;
  secret: string;
  gmCopy: string;
};

export const ENGLISH_LABELS: ExportLabels = {
  contents: "Contents",
  transcript: "Transcript",
  exportedOn: "Exported on {date}.",
  madeWith: "Made with",
  secret: "Secret",
  gmCopy: "GM copy: holds secrets the players have not learned. Do not share it with them.",
};

// Every heading an export prints is short; a body is cut only where a
// pathological row would make one entry run for pages.
export const MAX_ITEM_BODY = 40_000;

export function anchorOf(sectionId: string, index?: number): string {
  // Section ids are the export's own (EXPORT_SECTION_IDS), safe in a URL.
  const base = `section-${sectionId}`;
  return index === undefined ? base : `${base}-${index}`;
}

export function paragraphsOf(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);
}

// Which sections a request asked for: the known ids, once each, in print
// order. Nothing named (or nothing known) means every section, the default.
export function pickSections(raw: readonly string[] | null | undefined): ExportSectionId[] {
  if (!raw || !raw.length) {
    return [...EXPORT_SECTION_IDS];
  }
  const wanted = new Set(raw);
  const picked = EXPORT_SECTION_IDS.filter((id) => wanted.has(id));
  return picked.length ? picked : [...EXPORT_SECTION_IDS];
}

// A lore body's secret passages, for the GM's copy: kept, and marked so a
// reader of the printout knows which lines never reached the table.
const SECRET_FENCE = /^[ \t]*:::secret[ \t]*\n([\s\S]*?)^[ \t]*:::[ \t]*$/gm;

export function markSecretFences(body: string, secretLabel: string): string {
  return body.replace(/\r\n/g, "\n").replace(SECRET_FENCE, (_match, inner: string) => `[${secretLabel}] ${inner.trim()}\n`);
}

// "8:42 PM" in the reader's own language, or the ISO text if the date is not
// one.
export function clockTime(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  try {
    return date.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  } catch {
    return date.toISOString().slice(11, 16);
  }
}

export function calendarDate(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  try {
    return date.toLocaleDateString(locale, { year: "numeric", month: "long", day: "numeric" });
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

// Within a session's window on the server's clock (open ends reach forever).
export function withinWindow(at: string, window: { from: string | null; to: string | null }): boolean {
  if (!at) {
    return false;
  }
  return (window.from === null || at > window.from) && (window.to === null || at <= window.to);
}
