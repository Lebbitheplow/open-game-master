import { getCampaignById, listMembers } from "@/lib/db/campaigns";
import { listChapters } from "@/lib/db/chapters";
import { actRecapFor, actTitle, romanNumeral, sagaIndexOf } from "@/lib/dm/arc-logic";
import { listAllMessages, listMessagesInSeqRange } from "@/lib/db/messages";
import { translate } from "@/lib/messages-logic";
import { listSheets } from "@/lib/db/sheets";
import { listQuests } from "@/lib/db/quests";
import { isPrologue } from "@/lib/dm/ooc-question";
import { questLogForExport } from "@/lib/dm/quest-logic";
import { slugOf } from "@/lib/language/text-logic";
import { ENGLISH_LABELS, type ExportFormat, type ExportItem, type ExportLabels, type ExportSection } from "@/lib/export/export-model";

// A serializer-independent view of a campaign's story, gathered once from the
// database and then handed to the HTML/ODT/DOCX renderers. Player-safe by
// construction: it never reads the DM outline, story arc, or private notes.

type ChapterT = (key: string, vars?: Record<string, string | number>) => string;
const ENGLISH_T: ChapterT = (key, vars) => translate("en", key, vars);

export type TranscriptLine = {
  speaker: string;
  kind: "dm" | "player";
  text: string;
};

export type StoryChapter = {
  index: number;
  // Set on the first chapter of each act (issue #31): "Act II: The Drowned
  // Road" and the spoiler-free recap recorded when that act ended, so the
  // document carries the saga's shape, not a flat run of chapters.
  actHeading?: string;
  actRecap?: string;
  // Full heading text, e.g. "Chapter 1: The Sunless Road" or the in-progress
  // label for the open chapter.
  heading: string;
  status: "open" | "closed";
  summary: string;
  highlights: string[];
  transcript: TranscriptLine[];
};

export type StoryDocument = {
  title: string;
  premise: string;
  meta: {
    theme: string;
    difficulty: string;
    startingLevel: number;
    status: string;
    exportedAt: string;
  };
  questLog: string[];
  chapters: StoryChapter[];
  // The sections in print order (src/lib/export/export-model.ts), the story
  // among them. Absent on a document built the older way, which prints its
  // quest log and its chapters (documentSections below).
  sections?: ExportSection[];
  labels?: ExportLabels;
  // "gm": the GM's copy, which holds secrets and says so at the top.
  copy?: "player" | "gm";
  // "Session 3" for one session's export; absent for the whole campaign.
  scopeLabel?: string;
  locale?: string;
};

// The chapters of a campaign as the export prints them, optionally only
// those that overlap a stretch of the chronicle (one session), each with
// its lines when the reader asked for the whole story.
export function buildChapters(
  campaignId: string,
  options: { range?: { from: number; to: number | null }; withLines: boolean; t?: ChapterT },
): StoryChapter[] {
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return [];
  }
  const range = options.range;
  const chapters = listChapters(campaignId).filter(
    (chapter) => !range || ((range.to === null || chapter.seqStart <= range.to) && (chapter.seqEnd ?? Number.MAX_SAFE_INTEGER) >= range.from),
  );
  // One session's lines are read alone; the whole story reads every line.
  const messages = !options.withLines
    ? []
    : range
      ? listMessagesInSeqRange(campaignId, range.from, range.to ?? Number.MAX_SAFE_INTEGER)
      : listAllMessages(campaignId);
  return chaptersOf(campaign, chapters, messages, range, options.t);
}

// Reads every player-safe narrative source for a campaign and folds it into a
// StoryDocument. The caller is responsible for membership authorization.
export function buildStoryDocument(campaignId: string): StoryDocument | null {
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return null;
  }

  const chapters = chaptersOf(campaign, listChapters(campaignId), listAllMessages(campaignId));

  return {
    title: campaign.title,
    premise: campaign.description ?? "",
    meta: {
      theme: campaign.theme ?? "",
      difficulty: campaign.difficulty,
      startingLevel: campaign.startingLevel,
      status: campaign.status,
      exportedAt: new Date().toISOString(),
    },
    // The party's quest log and how each quest ended, not the stale copy on
    // the campaign row (issue 581); never a GM-only or hidden quest.
    questLog: questLogForExport(listQuests(campaignId)),
    chapters,
  };
}

function chaptersOf(
  campaign: NonNullable<ReturnType<typeof getCampaignById>>,
  chapters: ReturnType<typeof listChapters>,
  messages: ReturnType<typeof listAllMessages>,
  range?: { from: number; to: number | null },
  t: ChapterT = ENGLISH_T,
): StoryChapter[] {
  // Name resolution for transcript attribution.
  const memberNames = new Map(listMembers(campaign.id).map((m) => [m.userId, m.username]));
  const sheetNames = new Map(listSheets(campaign.id).map((s) => [s.id, s.name]));

  const arc = campaign.storyArc;
  let lastActKey = "";
  return chapters.map((chapter) => {
    const seqEnd = chapter.seqEnd ?? Number.MAX_SAFE_INTEGER;
    // The act heading rides on the first chapter that belongs to each act.
    const actKey = chapter.act ? `${chapter.saga ?? 1}:${chapter.act}` : "";
    let actHeading: string | undefined;
    let actRecap: string | undefined;
    if (actKey && actKey !== lastActKey) {
      lastActKey = actKey;
      const recap = arc ? actRecapFor(arc, chapter.act!, chapter.saga ?? 1) : null;
      const title = recap?.title || (arc && (chapter.saga ?? 1) === sagaIndexOf(arc) ? actTitle(arc, chapter.act!) : "");
      const act = t("Act {act}", { act: romanNumeral(chapter.act!) });
      actHeading = `${act}${title ? `: ${title}` : ""}`;
      actRecap = recap?.recap || undefined;
    }
    const transcript: TranscriptLine[] = messages
      .filter(
        (message) =>
          message.seq >= Math.max(chapter.seqStart, range?.from ?? 0) &&
          message.seq <= Math.min(seqEnd, range?.to ?? Number.MAX_SAFE_INTEGER) &&
          message.authorType !== "system" &&
          message.content.trim().length > 0,
      )
      .map((message) => ({
        kind: message.authorType === "dm" ? "dm" : "player",
        speaker:
          message.authorType === "dm"
            ? isPrologue(message) ? t("Prologue") : t("Game Master")
            : (message.characterId && sheetNames.get(message.characterId)) ||
              (message.userId && memberNames.get(message.userId)) ||
              t("Adventurer"),
        text: message.content.trim(),
      }));

    const title = chapter.title?.trim();
    const heading =
      chapter.status === "open"
        ? t("Chapter {n} (in progress)", { n: chapter.index })
        : t("Chapter {n}: {title}", { n: chapter.index, title: title || t("Untitled") });

    return {
      index: chapter.index,
      ...(actHeading ? { actHeading } : {}),
      ...(actRecap ? { actRecap } : {}),
      heading,
      status: chapter.status,
      summary: chapter.summary ?? "",
      highlights: chapter.highlights ?? [],
      transcript,
    };
  });
}

// The story as sections in print order: the document's own when it was
// built with them, else (an older caller) its quest log then its chapters.
export function documentSections(doc: StoryDocument): ExportSection[] {
  if (doc.sections) {
    return doc.sections;
  }
  return [
    ...(doc.questLog.length ? [{ id: "quests", title: "Quest Log", items: [{ bullets: doc.questLog }] }] : []),
    storySection(doc.chapters, { id: "story", title: "Chapters", summaries: true, transcriptHeading: (doc.labels ?? ENGLISH_LABELS).transcript }),
  ];
}

// The chapters as one section: each act's heading and recap, then each
// chapter's highlights and summary (`summaries`) and its lines (when the
// chapters carry them).
export function storySection(
  chapters: readonly StoryChapter[],
  options: { id: string; title: string; intro?: string; summaries: boolean; transcriptHeading: string },
): ExportSection {
  const items: ExportItem[] = [];
  for (const chapter of chapters) {
    // The open chapter with nothing to print under it (no summary yet, and
    // no lines asked for or none told) was a heading over nothing, under an
    // act heading of its own when it opened one (arc run 2026-12-26, F209).
    const filled = (options.summaries && (chapter.highlights.length > 0 || chapter.summary.trim() !== "")) || chapter.transcript.length > 0;
    if (chapter.status === "open" && !filled) {
      continue;
    }
    if (chapter.actHeading) {
      items.push({ level: 1, heading: chapter.actHeading, ...(options.summaries && chapter.actRecap ? { body: chapter.actRecap } : {}) });
    }
    items.push({
      heading: chapter.heading,
      ...(options.summaries && chapter.highlights.length ? { bullets: chapter.highlights } : {}),
      ...(options.summaries && chapter.summary.trim() ? { body: chapter.summary } : {}),
      ...(chapter.transcript.length ? { linesHeading: options.transcriptHeading, lines: chapter.transcript } : {}),
    });
  }
  return { id: options.id, title: options.title, ...(options.intro ? { intro: options.intro } : {}), items };
}

// A url/filename-safe name: the campaign, the session when it is one, and
// "gm" on the GM's copy, so it is not mistaken for the one to hand round.
export function exportFilename(doc: Pick<StoryDocument, "title" | "scopeLabel" | "copy">, ext: ExportFormat): string {
  const parts = [slugOf(doc.title), doc.scopeLabel ? slugOf(doc.scopeLabel) : "story", doc.copy === "gm" ? "gm" : ""];
  return `${parts.filter((part) => part !== "").join("-")}.${ext}`;
}

export function campaignDataFilename(data: { campaign: { title: string }; copy: "player" | "gm" }): string {
  return `${[slugOf(data.campaign.title), "campaign", data.copy === "gm" ? "gm" : ""].filter((part) => part !== "").join("-")}.json`;
}

// Escapes text for insertion into HTML or XML text/attribute nodes. ODF and
// OOXML are both XML, so the same five-entity escape serves all three formats.
export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
