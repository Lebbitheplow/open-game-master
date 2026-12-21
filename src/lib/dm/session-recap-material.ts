import { getDatabase } from "@/lib/db/core";
import { listMembers, type Campaign } from "@/lib/db/campaigns";
import { listChapters } from "@/lib/db/chapters";
import { listActiveFacts } from "@/lib/db/facts";
import { getCurrentLocation } from "@/lib/db/locations";
import { listMessagesInSeqRange } from "@/lib/db/messages";
import { listQuests } from "@/lib/db/quests";
import { listRollsSince } from "@/lib/db/rolls";
import { listSheets, sheetNamesById } from "@/lib/db/sheets";
import { listTranscriptSince } from "@/lib/db/voice-transcript";
import { listWhispersForUser } from "@/lib/db/dm-whispers";
import { sessionHighlights, type FightRow } from "@/lib/discord/discord-logic";
import { transcriptSpeaker } from "@/lib/dm/scene-logic";
import { forEachEventSince } from "@/lib/events";
import { hiddenFromSeat } from "@/lib/table-delivery";
import { renderTranscript } from "@/lib/voice/transcript";
import { campaignSeats } from "@/lib/db/campaigns";
import type { Attendee } from "@/lib/db/session-recaps";
import { rollWorthALine, type ScopedFact, type SessionEventRow, type SessionSpan } from "@/lib/dm/session-recap-logic";

// What a session's recap is written from, read out of the record. Every
// line here is what the whole table was shown: the session's own lines with
// the creatures nobody has seen kept out (as a player's screen has them),
// what was said aloud at a transcribed table, and the chapters the Story
// panel shows. What one seat alone may know (its whispers, its own rolls
// and the facts only its character learned) is read per seat, and the GM's
// secrets only for the GM's track.

export type SessionMaterial = {
  // characterId: the character a line was written as, "" for the GM's and
  // what was said aloud.
  lines: Array<{ seq: number; text: string; characterId: string }>;
  narration: string[];
  chapters: ReturnType<typeof listChapters>;
  facts: ScopedFact[];
  highlights: Array<{ name: string; lines: string[] }>;
  location: string;
  attendees: Attendee[];
  seats: Attendee[];
};

// Every ended session's events, in order, for the spans.
export function sessionEvents(campaignId: string): SessionEventRow[] {
  const rows = getDatabase()
    .prepare(
      `SELECT seq, type, created_at, payload_json FROM campaign_events
        WHERE campaign_id = ? AND type IN ('session_started', 'session_ended') ORDER BY seq ASC`,
    )
    .all(campaignId) as Array<{ seq: number; type: string; created_at: string; payload_json: string }>;
  return rows.map((row) => {
    let number = 0;
    try {
      number = Number((JSON.parse(row.payload_json) as { number?: unknown })?.number) || 0;
    } catch {
      number = 0;
    }
    return { seq: row.seq, type: row.type, createdAt: row.created_at, number };
  });
}

// When the campaign's first line was written: the first session's start.
export function firstLineAt(campaignId: string): string {
  const row = getDatabase()
    .prepare(`SELECT created_at FROM campaign_messages WHERE campaign_id = ? ORDER BY seq ASC LIMIT 1`)
    .get(campaignId) as { created_at: string } | undefined;
  return row?.created_at ?? "";
}

export function gatherSession(campaign: Campaign, span: SessionSpan): SessionMaterial {
  const campaignId = campaign.id;
  const messages = hiddenFromSeat(campaignId, false, listMessagesInSeqRange(campaignId, span.fromSeq, span.toSeq));
  const names = sheetNamesById(campaignId);
  const story = messages.filter((message) => message.authorType !== "system" && !message.content.startsWith("(ooc)"));
  const lines = story.map((message) => ({
    seq: message.seq,
    text: `${transcriptSpeaker(message, names)}: ${message.content.replace(/\s+/g, " ").trim()}`,
    characterId: message.characterId ?? "",
  }));
  // A table that plays aloud (or N1's uploaded recording) has its words in
  // the voice transcript: read after the typed lines, as chapter close does.
  const heard = listTranscriptSince(campaignId, span.startedAt || "1970", 800).filter((line) => !span.endedAt || line.startedAt <= span.endedAt);
  const spoken = heard.length ? renderTranscript(heard, 40_000) : "";
  if (spoken) {
    lines.push(...spoken.split("\n").filter(Boolean).map((text) => ({ seq: span.toSeq, text: `(said aloud) ${text}`, characterId: "" })));
  }
  const narration = story.filter((message) => message.authorType === "dm").map((message) => message.content.trim()).filter(Boolean);

  const fights: FightRow[] = [];
  forEachEventSince(campaignId, span.fromSeq - 1, (event) => {
    if (event.seq > span.toSeq || event.type !== "encounter_summary") return;
    const summary = (event.payload as { summary?: Partial<FightRow> } | null)?.summary;
    if (summary && typeof summary.outcome === "string") {
      fights.push({ outcome: summary.outcome, rounds: Number(summary.rounds) || 0, kills: Number(summary.kills) || 0, fled: Number(summary.fled) || 0, spared: Number(summary.spared) || 0 });
    }
  });
  const chapters = listChapters(campaignId);
  const highlights = sessionHighlights({
    fights,
    deeds: deedsInSpan(campaignId, span).map((deed) => ({ kind: deed.kind, summary: deed.summary })),
    quests: listQuests(campaignId),
    chapters,
    span: { fromSeq: span.fromSeq, toSeq: span.toSeq, startedAt: messages[0]?.createdAt ?? span.startedAt },
  });
  const facts: ScopedFact[] = listActiveFacts(campaignId, 400).map((fact) => ({ subject: fact.subject, fact: fact.fact, knownBy: fact.knownBy, sourceSeq: fact.sourceSeq }));

  const { seats, attendees } = seatsFor(campaign, messages, span);
  return { lines, narration, chapters, facts, highlights, location: getCurrentLocation(campaignId)?.name ?? "", attendees, seats };
}

// Every member of the table gets a seat (their own recap and the "Recap
// ready" mark), with the character they play; who was there is whoever
// wrote or rolled in the session, or the whole table when nobody typed (a
// table that plays aloud or elsewhere and keeps its story here).
function seatsFor(campaign: Campaign, messages: Array<{ userId: string | null }>, span: SessionSpan): { seats: Attendee[]; attendees: Attendee[] } {
  const sheets = listSheets(campaign.id).filter((sheet) => !sheet.isCompanion);
  const members = listMembers(campaign.id);
  const dmUserId = campaignSeats(campaign).humanDmUserId;
  const seats: Attendee[] = members.map((member) => {
    const sheet = sheets.find((entry) => entry.userId === member.userId && entry.id === member.activeCharacterId) ?? sheets.find((entry) => entry.userId === member.userId);
    return { userId: member.userId, name: member.username, characterId: sheet?.id ?? "", characterName: sheet?.name ?? "" };
  });
  const active = new Set(messages.map((message) => message.userId).filter((id): id is string => Boolean(id)));
  for (const roll of rollsInSpan(campaign.id, span)) {
    const owner = sheets.find((sheet) => sheet.id === roll.characterId)?.userId;
    if (owner) active.add(owner);
  }
  if (dmUserId) active.add(dmUserId);
  // Nobody typed or rolled (a table that plays aloud or elsewhere and keeps
  // its story here): the whole table was there. The job adds every seat
  // whose character did something.
  const there = seats.filter((seat) => active.has(seat.userId));
  return { seats, attendees: there.length > (dmUserId ? 1 : 0) ? there : seats };
}

export function deedsInSpan(campaignId: string, span: { fromSeq: number; toSeq: number }): Array<{ characterId: string; kind: string; summary: string }> {
  const rows = getDatabase()
    .prepare(
      `SELECT campaign_character_id AS characterId, kind, summary FROM character_events
        WHERE campaign_id = ? AND seq BETWEEN ? AND ? ORDER BY seq ASC LIMIT 300`,
    )
    .all(campaignId, span.fromSeq, span.toSeq) as Array<{ characterId: string; kind: string; summary: string }>;
  return rows;
}

function rollsInSpan(campaignId: string, span: SessionSpan) {
  if (!span.startedAt) return [];
  return listRollsSince(campaignId, span.startedAt).filter((roll) => !span.endedAt || roll.createdAt <= span.endedAt);
}

// What one seat alone may be told about its own session: its character's
// lines and deeds, the rolls it made that the table could see (or that it
// rolled for itself), the whispers it sent and received, and the facts its
// character learned apart from the party. Never a GM secret, never another
// seat's whisper.
export function seatMaterial(campaignId: string, seat: Attendee, span: SessionSpan, lines: SessionMaterial["lines"]) {
  const own = lines.filter((line) => line.characterId === seat.characterId).map((line) => line.text);
  const deeds = deedsInSpan(campaignId, span)
    .filter((deed) => deed.characterId === seat.characterId)
    .map((deed) => deed.summary.trim())
    .filter(Boolean);
  const rolls = rollsInSpan(campaignId, span)
    .filter((roll) => roll.characterId === seat.characterId && (roll.visibility === "public" || roll.visibility === "self"))
    .map((roll) => rollWorthALine({ kind: roll.kind, detail: roll.detail, breakdown: roll.breakdown, success: roll.success, dc: roll.dc }))
    .filter((line): line is string => Boolean(line));
  const whispers = listWhispersForUser(campaignId, seat.userId, 200)
    .filter((whisper) => (!span.startedAt || whisper.createdAt >= span.startedAt) && (!span.endedAt || whisper.createdAt <= span.endedAt))
    .map((whisper) => `${whisper.direction === "to_dm" ? "You to the GM" : "The GM to you"}: ${whisper.content.replace(/\s+/g, " ").trim()}`);
  return { own, deeds, rolls: [...new Set(rolls)].slice(0, 6), whispers: whispers.slice(-12) };
}
