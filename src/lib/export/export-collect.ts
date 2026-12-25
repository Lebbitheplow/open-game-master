import { getCampaignById, type Campaign } from "@/lib/db/campaigns";
import { listFactsVisibleTo } from "@/lib/db/facts";
import { listLoreEntries } from "@/lib/db/lore";
import { listNotesVisibleTo } from "@/lib/db/notes";
import { listQuests } from "@/lib/db/quests";
import { listSheets } from "@/lib/db/sheets";
import { campaignSessionSpans, listAllTranscriptLines } from "@/lib/db/voice-transcript";
import { loreReaderFor } from "@/lib/dm/lore-reader";
import { questsVisibleTo } from "@/lib/dm/quest-logic";
import { loreVisibleTo } from "@/lib/dm/world-lore-logic";
import { withinWindow, type ExportLabels, type ExportSection, type ExportSectionId } from "@/lib/export/export-model";
import { codexItems, factItems, loreItems, noteItems, questItems, transcriptItems, type T } from "@/lib/export/export-sections-logic";
import { sessionRecapItems } from "@/lib/export/recap-section";
import { buildChapters, storySection, type StoryDocument } from "@/lib/export/story-document";
import { localeOfTableLanguage } from "@/lib/i18n/locale";
import { pluralOf, translate } from "@/lib/messages-logic";
import { readCodex, readCodexBook, type CodexViewerContext } from "@/lib/codex/codex";
import { hiddenFromSeat } from "@/lib/table-delivery";
import { byWhenSaid, sessionOfLine, type SessionSpan } from "@/lib/voice/transcript-view-logic";

// The export's sections, read from the database and cut to what one reader
// may see, through the same scopes the table's own panels use: facts by who
// knows them (listFactsVisibleTo), lore by visibility and audience with the
// secret passages taken out (loreVisibleTo, stripSecretBlocks), the party's
// quests (questsVisibleTo), the notes the reader can open
// (listNotesVisibleTo), and the people and places as the reader's own Codex
// lists them (src/lib/codex/codex.ts). The GM's copy is asked for, never
// assumed.

export type ExportReader = {
  userId: string;
  // Whoever steers the story: the GM seat, or the lead at an AI table.
  steersStory: boolean;
  // The GM's copy, with secrets. Only for a reader who steers the story.
  gmCopy: boolean;
  // The storyteller's own secrets (src/lib/dm/viewer.ts), only in the GM's
  // copy of the seat that reads them.
  storytellerSecrets: boolean;
  // Sees every creature on the board; a seat that does not reads a hidden
  // one as "someone unseen", as at the table.
  fullMap: boolean;
};

export type ExportScope = { kind: "campaign" } | { kind: "session"; span: SessionSpan };

export type ExportRequest = {
  campaignId: string;
  reader: ExportReader;
  scope: ExportScope;
  sections: readonly ExportSectionId[];
};

export function tableT(campaign: Campaign): T {
  const locale = localeOfTableLanguage(campaign.gameSettings.tableLanguage);
  return (key, vars) => translate(locale, key, vars);
}

function ownedCharacterIds(campaignId: string, userId: string): string[] {
  return listSheets(campaignId)
    .filter((sheet) => sheet.userId === userId)
    .map((sheet) => sheet.id);
}

function codexViewer(reader: ExportReader, gm: boolean): CodexViewerContext {
  return { userId: reader.userId, steersStory: gm, storyteller: gm && reader.storytellerSecrets };
}

function inScope(unit: "session" | "chapter", seen: { numbers: number[] } | null, scope: ExportScope): boolean {
  return scope.kind !== "session" || (unit === "session" && Boolean(seen?.numbers.includes(scope.span.number)));
}

function windowOf(scope: ExportScope): { from: string | null; to: string | null } | null {
  return scope.kind === "session" ? { from: scope.span.startedAt, to: scope.span.endedAt } : null;
}

// What the checklist says each section is, for the reader it is built for.
export function sectionText(t: T, id: ExportSectionId, gmCopy: boolean): { title: string; hint: string } {
  switch (id) {
    case "recaps":
      return { title: t("Session recaps"), hint: t("What happened each session, as its recap tells it.") };
    case "story":
      return { title: t("Chapter summaries"), hint: t("Each chapter's title, highlights and summary, under its act.") };
    case "chronicle":
      return { title: t("The full story"), hint: t("Every line of narration and every move, chapter by chapter.") };
    case "quests":
      return { title: t("Quests"), hint: gmCopy ? t("Every quest, the GM's own marked.") : t("The quest log and how each quest ended.") };
    case "people":
      return {
        title: t("People and places"),
        hint: gmCopy ? t("The whole cast and every place, with who the party has not met marked.") : t("Everyone the party has met and every place it has been."),
      };
    case "facts":
      return { title: t("What the party knows"), hint: gmCopy ? t("Every fact, the secrets marked.") : t("Facts the party has learned, and what only your character knows.") };
    case "lore":
      return { title: t("Lore"), hint: gmCopy ? t("Every entry, secret passages marked.") : t("The world lore you can read.") };
    case "notes":
      return { title: t("Notes"), hint: t("The party's notes and your own private ones.") };
    case "transcript":
      return { title: t("Voice transcript"), hint: t("What was said aloud at the table, session by session.") };
  }
}

// One section, or null when the reader may see nothing of it.
export function collectSection(request: ExportRequest, id: ExportSectionId, campaign: Campaign, t: T): ExportSection | null {
  const { campaignId, reader, scope } = request;
  const gm = reader.gmCopy && reader.steersStory;
  const locale = localeOfTableLanguage(campaign.gameSettings.tableLanguage);
  const window = windowOf(scope);
  const { title } = sectionText(t, id, gm);
  const section = (items: ExportSection["items"], intro?: string): ExportSection | null =>
    items.length ? { id, title, ...(intro ? { intro } : {}), items } : null;
  const range = scope.kind === "session" ? { from: scope.span.fromSeq, to: scope.span.toSeq } : undefined;
  const facts = () =>
    listFactsVisibleTo(campaignId, ownedCharacterIds(campaignId, reader.userId), gm, gm && reader.storytellerSecrets).filter(
      (fact) => !window || withinWindow(fact.createdAt, window) || (fact.sourceSeq !== null && !!range && fact.sourceSeq >= range.from && (range.to === null || fact.sourceSeq <= range.to)),
    );

  switch (id) {
    case "recaps": {
      return section(sessionRecapItems(campaignId, reader, scope, t, locale));
    }
    case "story":
    case "chronicle": {
      // The two ticks print as one section: summaries, lines, or both.
      const wantsSummaries = request.sections.includes("story");
      const wantsLines = request.sections.includes("chronicle");
      if (id === "chronicle" && wantsSummaries) {
        return null;
      }
      const chapters = buildChapters(campaignId, { range, withLines: wantsLines, t });
      const built = storySection(chapters, {
        id: "story",
        title: wantsSummaries ? t("The story") : t("The full story"),
        summaries: wantsSummaries,
        transcriptHeading: wantsSummaries ? t("The story, line by line") : "",
      });
      return built.items.length ? built : null;
    }
    case "quests": {
      const quests = questsVisibleTo(listQuests(campaignId), gm).filter((quest) => !window || withinWindow(quest.updatedAt, window));
      return section(questItems(t, quests));
    }
    case "people": {
      // The reader's own Codex: a player's lists who the party has met and
      // where it has been, with what that player may know; the GM's lists
      // everyone, as the GM's Codex does. One session's copy holds whoever
      // turned up in that session.
      const book = readCodexBook(campaign, codexViewer(reader, gm));
      const entries = book.entries.filter((entry) => inScope(book.unit, entry.seen, scope));
      return section(codexItems(t, pluralOf({ locale }), { entries, unit: book.unit, gmCopy: gm }));
    }
    case "facts":
      return section(factItems(t, facts(), gm));
    case "lore": {
      // A reader's copy holds what the Lore panel shows them; the GM's copy,
      // what the GM's panel shows. An entry WorldForge holds back stays out
      // of a player's copy.
      const entries = loreVisibleTo(listLoreEntries(campaignId), gm, reader.userId)
        .filter((entry) => gm || !entry.unpublished)
        .filter((entry) => !window || withinWindow(entry.createdAt, window))
        .map((entry) => ({ ...entry, restricted: entry.audience !== null }));
      return section(loreItems(t, entries, gm, loreReaderFor(campaignId, reader.userId)));
    }
    case "notes": {
      const names = new Map(listSheets(campaignId).map((sheet) => [sheet.id, sheet.name]));
      const notes = listNotesVisibleTo(campaignId, reader.userId, false)
        .filter((note) => note.status === "active")
        // The storyteller's own prep (a storyboard's secret cards, a fight's
        // plan) is written as the GM; only the GM's copy carries it.
        .filter((note) => gm || note.visibility === "public" || note.authorKind !== "dm")
        .filter((note) => !window || withinWindow(note.createdAt, window));
      return section(noteItems(t, { notes, viewerId: reader.userId, characterNames: names, locale }));
    }
    case "transcript": {
      const spans = campaignSessionSpans(campaignId);
      const bySession = new Map<number, ReturnType<typeof listAllTranscriptLines>>();
      for (const line of listAllTranscriptLines(campaignId)) {
        const number = sessionOfLine(spans, line);
        if (scope.kind === "session" && number !== scope.span.number) continue;
        bySession.set(number, [...(bySession.get(number) ?? []), line]);
      }
      const sessions = [...bySession.entries()].sort((a, b) => a[0] - b[0]).map(([number, lines]) => ({ number, lines: [...lines].sort(byWhenSaid) }));
      return section(transcriptItems(t, sessions, locale));
    }
  }
}

function labelsFor(t: T): ExportLabels {
  return {
    contents: t("Contents"),
    transcript: t("Transcript"),
    exportedOn: t("Exported on {date}."),
    madeWith: t("Made with"),
    secret: t("Secret"),
    gmCopy: t("GM copy: holds secrets the players have not learned. Do not share it with them."),
  };
}

// The whole document for one reader. Gathered a section at a time with a
// pause between, so a campaign with a long history never holds the server
// for the length of the export, and each step can say how far it got.
export async function collectExport(
  request: ExportRequest,
  hooks: { onSection?: (index: number, total: number, title: string) => void; cancelled?: () => boolean } = {},
): Promise<StoryDocument | null> {
  const campaign = getCampaignById(request.campaignId);
  if (!campaign) {
    return null;
  }
  const t = tableT(campaign);
  const gm = request.reader.gmCopy && request.reader.steersStory;
  const sections: ExportSection[] = [];
  for (const [index, id] of request.sections.entries()) {
    if (hooks.cancelled?.()) {
      return null;
    }
    hooks.onSection?.(index, request.sections.length, sectionText(t, id, gm).title);
    await new Promise((resolve) => setImmediate(resolve));
    const built = collectSection(request, id, campaign, t);
    if (built) {
      sections.push(built);
    }
  }
  const doc: StoryDocument = {
    title: campaign.title,
    premise: campaign.description ?? "",
    meta: {
      theme: campaign.theme ?? "",
      difficulty: campaign.difficulty,
      startingLevel: campaign.startingLevel,
      status: campaign.status,
      exportedAt: new Date().toISOString(),
    },
    questLog: [],
    chapters: [],
    sections,
    labels: labelsFor(t),
    copy: gm ? "gm" : "player",
    locale: localeOfTableLanguage(campaign.gameSettings.tableLanguage),
    ...(request.scope.kind === "session" ? { scopeLabel: t("Session {n}", { n: request.scope.span.number }) } : {}),
  };
  // A creature the reader's seat has not seen stays unnamed in their copy,
  // as it does on their screen.
  return hiddenFromSeat(request.campaignId, request.reader.fullMap || gm, doc);
}

// How much each section would hold for this reader, for the checklist.
export function sectionCounts(request: Omit<ExportRequest, "sections">): Array<{ id: ExportSectionId; title: string; hint: string; count: number }> {
  const campaign = getCampaignById(request.campaignId);
  if (!campaign) {
    return [];
  }
  const t = tableT(campaign);
  const gm = request.reader.gmCopy && request.reader.steersStory;
  const ids: ExportSectionId[] = ["recaps", "story", "quests", "people", "facts", "lore", "notes", "transcript"];
  const out: Array<{ id: ExportSectionId; title: string; hint: string; count: number }> = [];
  for (const id of ids) {
    if (id === "people") {
      // The Codex's own list counts its entries; their detail (facts, lore,
      // links) is read only when the file is built.
      const codex = readCodex(campaign, codexViewer(request.reader, gm));
      out.push({ id, ...sectionText(t, id, gm), count: codex.entries.filter((entry) => inScope(codex.unit, entry.seen, request.scope)).length });
      continue;
    }
    const built = collectSection({ ...request, sections: id === "story" ? ["story"] : [id] }, id, campaign, t);
    const count = built ? built.items.filter((item) => item.level !== 1).length : 0;
    out.push({ id, ...sectionText(t, id, gm), count });
    if (id === "story") {
      // The full story rides on the chapters: as many chapters as there are.
      out.push({ id: "chronicle", ...sectionText(t, "chronicle", gm), count });
    }
  }
  return out;
}

