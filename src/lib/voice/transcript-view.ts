import { listSheets } from "@/lib/db/sheets";
import { getDatabase } from "@/lib/db/core";
import { listMessagesInSeqRange, type CampaignMessage } from "@/lib/db/messages";
import { campaignSessionSpans, listAllTranscriptLines } from "@/lib/db/voice-transcript";
import type { Campaign } from "@/lib/db/campaigns";
import { publishEphemeral } from "@/lib/events";
import { textKey } from "@/lib/language/text-logic";
import {
  byWhenSaid,
  lineMatches,
  mayDeleteLine,
  searchWords,
  sessionOfLine,
  speakerChoices,
  summarizeSessions,
  type SessionSummary,
  type ViewLine,
} from "@/lib/voice/transcript-view-logic";

// The Story > Transcript panel's reads: one session's lines, a search across
// every session, the names a speaker can be given, and the story told
// around a moment. Every member reads the transcript (they heard it); the
// routes decide who may change it.

export type ShownLine = {
  id: string;
  speaker: string;
  text: string;
  startedAt: string;
  clockLabel: string;
  session: number;
  edited: boolean;
  // The viewer may remove it: their own line, or any line for the GM.
  removable: boolean;
};

export type TranscriptPage = {
  sessions: SessionSummary[];
  session: number | null;
  lines: ShownLine[];
  total: number;
};

const SEARCH_LIMIT = 200;

// Every open Story > Transcript reads itself again: a line heard, corrected
// or removed there or in an upload's review, or an uploaded session landing.
export function announceTranscriptChange(campaignId: string): void {
  publishEphemeral(campaignId, "transcript_updated", { at: Date.now() });
}

function shown(line: ViewLine, session: number, viewer: { userId: string; steersStory: boolean }): ShownLine {
  return {
    id: line.id,
    speaker: line.speaker,
    text: line.text,
    startedAt: line.startedAt,
    clockLabel: line.clockLabel,
    session,
    edited: line.editedAt !== null,
    removable: mayDeleteLine(line, viewer),
  };
}

export function transcriptPage(campaignId: string, viewer: { userId: string; steersStory: boolean }, wanted: number | null): TranscriptPage {
  const spans = campaignSessionSpans(campaignId);
  const all = listAllTranscriptLines(campaignId);
  const sessions = summarizeSessions(spans, all);
  // The session asked for, else the newest one anything was said in.
  const session = wanted !== null && sessions.some((entry) => entry.number === wanted) ? wanted : sessions.length ? Math.max(...sessions.map((entry) => entry.number)) : null;
  const lines = session === null
    ? []
    : all.filter((line) => sessionOfLine(spans, line) === session).sort(byWhenSaid).map((line) => shown(line, session, viewer));
  return { sessions, session, lines, total: all.length };
}

// Every session searched at once, newest session first and in spoken order
// inside it, so "when did the smith mention the key" finds it wherever it was.
export function searchTranscript(campaignId: string, viewer: { userId: string; steersStory: boolean }, query: string): { lines: ShownLine[]; more: boolean } {
  const words = searchWords(query);
  if (!words.length) {
    return { lines: [], more: false };
  }
  const spans = campaignSessionSpans(campaignId);
  const found = listAllTranscriptLines(campaignId)
    .filter((line) => lineMatches(line, words))
    .map((line) => ({ line, session: sessionOfLine(spans, line) }))
    .sort((a, b) => b.session - a.session || byWhenSaid(a.line, b.line));
  return {
    lines: found.slice(0, SEARCH_LIMIT).map(({ line, session }) => shown(line, session, viewer)),
    more: found.length > SEARCH_LIMIT,
  };
}

// The names the GM picks a speaker from, and whose line each name makes it.
// Characters are named by their sheets; "GM" is the GM seat. Account names
// are never offered: a speaker is who they are at the table (#658).
export function speakerDirectory(campaign: Campaign, heard: readonly string[]): { choices: string[]; owners: Map<string, string> } {
  const sheets = listSheets(campaign.id).filter((sheet) => !sheet.isCompanion && sheet.userId);
  const owners = new Map<string, string>();
  for (const sheet of sheets) {
    owners.set(textKey(sheet.name), sheet.userId as string);
  }
  if (campaign.dmUserId) {
    owners.set(textKey("GM"), campaign.dmUserId);
  }
  return {
    choices: speakerChoices({ characters: sheets.map((sheet) => sheet.name), people: [], heard, gmLabel: "GM" }),
    owners,
  };
}

// What the story said around a moment: the last few lines of the chronicle
// written before it and the first after, by the server's clock (the one
// both the chronicle and the transcript are stamped with).
export function storyAround(campaignId: string, atIso: string, before = 3, after = 2): { before: CampaignMessage[]; after: CampaignMessage[] } {
  const db = getDatabase();
  const last = db
    .prepare(`SELECT MAX(seq) AS seq FROM campaign_messages WHERE campaign_id = ? AND created_at <= ? AND author_type != 'system'`)
    .get(campaignId, atIso) as { seq: number | null };
  const next = db
    .prepare(`SELECT MIN(seq) AS seq FROM campaign_messages WHERE campaign_id = ? AND created_at > ? AND author_type != 'system'`)
    .get(campaignId, atIso) as { seq: number | null };
  const anchor = last.seq ?? next.seq;
  if (anchor === null) {
    return { before: [], after: [] };
  }
  // A window of sequence numbers wide enough for the wanted lines once the
  // system notices between them are dropped.
  const rows = listMessagesInSeqRange(campaignId, Math.max(0, anchor - before * 6), anchor + after * 6 + 6).filter(
    (message) => message.authorType !== "system" && message.content.trim(),
  );
  const split = last.seq;
  return {
    before: split === null ? [] : rows.filter((message) => message.seq <= split).slice(-before),
    after: rows.filter((message) => split === null || message.seq > split).slice(0, after),
  };
}
