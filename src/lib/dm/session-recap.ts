import { randomUUID } from "node:crypto";
import { storyConfigured, storytellerConfigured } from "@/lib/capabilities";
import { allocateSeq, getCampaignById, listMembers, type Campaign } from "@/lib/db/campaigns";
import { getNoteById, insertNote } from "@/lib/db/notes";
import { notifyUsers } from "@/lib/db/notifications";
import { listQuests } from "@/lib/db/quests";
import {
  getRecapRow,
  listRecapRows,
  listSeats,
  listUnfinishedRecaps,
  saveRecapText,
  saveSeat,
  setRecapStatus,
  setSeatNote,
  upsertRecapJob,
  type Attendee,
  type StoredRecap,
} from "@/lib/db/session-recaps";
import { requestUtilityMessage } from "@/lib/dm/model";
import { firstLineAt, gatherSession, seatMaterial, sessionEvents, type SessionMaterial } from "@/lib/dm/session-recap-material";
import {
  PARTY_REPLY_TOKENS,
  PART_REPLY_TOKENS,
  PART_SYSTEM,
  SEAT_REPLY_TOKENS,
  gmRecap,
  groupNotes,
  highlightNote,
  notesFit,
  ownFactsIn,
  parsePartyReply,
  parseSeatReply,
  partyFactsIn,
  partyIsEmpty,
  partyRecapSystem,
  planSession,
  recapSpanTokens,
  recapSteps,
  recordRecap,
  recordSeatRecap,
  seatRecapSystem,
  sessionTallySentence,
  sessionSpans,
  withTallyLine,
  type PartyRecap,
  type RecapProgress,
  type SeatRecap,
  type SessionSpan,
} from "@/lib/dm/session-recap-logic";
import { withLanguage } from "@/lib/dm/table-language-logic";
import { stripToolText } from "@/lib/dm/tool-text";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { arcTextTimeoutMs, utilityContextTokens } from "@/lib/model-client";
import { extractStoryText, stripReasoningArtifacts } from "@/lib/story-prompt";
import { estimateTokens } from "@/lib/dm/context-budget";
import { localeOfTableLanguage } from "@/lib/i18n/locale";
import { pluralOf, translate } from "@/lib/messages-logic";
import { sessionTallies } from "@/lib/tallies";

// Session recaps: when a session ends, its recap is
// written at once in the background, beside the table and never on the GM's
// queue (the session's hold has just paused that queue). One job runs at a
// time across the whole server, because a home server's one local model is
// also the table's storyteller. The job reads the session in parts a 48K
// window holds, writes the party's recap from the parts, then each seat's
// own; with no model, or a call that fails, the recap is written from the
// record instead, still in the same three parts.
//
// The module other features read recaps through (R2's Discord post, N1's
// uploaded sessions, the export): getSessionRecap, listSessions and
// onSessionRecapReady. Nothing outside it reads the tables directly.

export type SessionSummary = {
  number: number;
  startedAt: string;
  endedAt: string;
  status: StoredRecap["status"] | "none";
  progress: RecapProgress | null;
  attendees: Attendee[];
  source: StoredRecap["source"];
  // The party's "Where we left off", safe for every seat; "" until written.
  leftOff: string;
};

type Job = { campaignId: string; number: number; quiet: boolean };
// `quiet` is a recap written without news (an earlier session's backfill, or
// one written again): a listener that tells people about it, as the Discord
// post does, leaves it be.
type ReadyListener = (event: { campaignId: string; number: number; recap: PartyRecap; quiet: boolean }) => void | Promise<void>;

declare global {
  var __odmSessionRecaps: { boot: string; queue: Job[]; running: Promise<void> | null; listeners: Set<ReadyListener> } | undefined;
}

function runner() {
  return (globalThis.__odmSessionRecaps ??= { boot: randomUUID(), queue: [], running: null, listeners: new Set() });
}

// ---- the module's public face ----

// Called once a session's recap is ready (written, or written again). The
// recap handed over is the party's, safe for every seat. A listener that
// throws is logged and does not stop the others.
export function onSessionRecapReady(listener: ReadyListener): () => void {
  runner().listeners.add(listener);
  return () => runner().listeners.delete(listener);
}

// The stored recap of one session, or null when none was written. The
// party's part and the GM's track: a caller that shows it to a player shows
// `party` only (src/app/api/campaigns/[campaignId]/session-recaps has the
// per-seat reading).
export function getSessionRecap(campaignId: string, number: number): StoredRecap | null {
  return getRecapRow(campaignId, number);
}

// Every session the table has ended, newest first, with its recap's state.
export function listSessions(campaignId: string): SessionSummary[] {
  const recaps = new Map(listRecapRows(campaignId).map((row) => [row.number, row]));
  return endedSpans(campaignId)
    .map((span) => {
      const row = recaps.get(span.number);
      return {
        number: span.number,
        // The recap's own times when it has them: a session added afterwards
        // (N1's upload) says when it was played, not when it was added.
        startedAt: row?.startedAt || span.startedAt,
        endedAt: row?.endedAt || span.endedAt,
        status: row?.status ?? "none",
        progress: row?.progress ?? null,
        attendees: row?.attendees ?? [],
        source: row?.source ?? "",
        leftOff: row?.party?.leftOff ?? "",
      } satisfies SessionSummary;
    })
    .reverse();
}

export function endedSpans(campaignId: string): SessionSpan[] {
  return sessionSpans(sessionEvents(campaignId), firstLineAt(campaignId));
}

// Starts (or starts over) the recap of an ended session. `quiet` writes it
// without ringing the bell or marking it new: the backfill of sessions
// played before recaps existed. Returns false for a session that never ended.
export function queueSessionRecapWrite(campaignId: string, number: number, options: { quiet?: boolean } = {}): boolean {
  const span = endedSpans(campaignId).find((entry) => entry.number === number);
  if (!span) return false;
  const state = runner();
  upsertRecapJob({ campaignId, number, fromSeq: span.fromSeq, toSeq: span.toSeq, startedAt: span.startedAt, endedAt: span.endedAt, boot: state.boot });
  if (!state.queue.some((job) => job.campaignId === campaignId && job.number === number)) {
    state.queue.push({ campaignId, number, quiet: Boolean(options.quiet) });
  }
  announce(campaignId, number);
  kick();
  return true;
}

// The GM's "Write recaps for earlier sessions": every ended session with no
// recap, oldest first. Returns how many were queued.
export function queueBackfill(campaignId: string): number {
  const have = new Set(listRecapRows(campaignId).filter((row) => row.status !== "failed" && row.status !== "cancelled").map((row) => row.number));
  const missing = endedSpans(campaignId).filter((span) => !have.has(span.number));
  for (const span of missing) queueSessionRecapWrite(campaignId, span.number, { quiet: true });
  return missing.length;
}

export function sessionsMissingRecaps(campaignId: string): number {
  const have = new Set(listRecapRows(campaignId).map((row) => row.number));
  return endedSpans(campaignId).filter((span) => !have.has(span.number)).length;
}

// Stops a recap being written. The step under way finishes (a model call is
// not cut off mid-reply) and nothing after it runs; a recap written before
// (Write again) stays as it was.
export function cancelSessionRecap(campaignId: string, number: number): boolean {
  const row = getRecapRow(campaignId, number);
  if (!row || (row.status !== "queued" && row.status !== "writing")) return false;
  const state = runner();
  state.queue = state.queue.filter((job) => !(job.campaignId === campaignId && job.number === number));
  setRecapStatus(campaignId, number, { status: row.party && !partyIsEmpty(row.party) ? "ready" : "cancelled", progress: null });
  announce(campaignId, number);
  return true;
}

// After a restart: every job the last process had queued or under way is
// taken up again from its start. Called from restart-recovery.ts.
export function resumeSessionRecaps(): number {
  const unfinished = listUnfinishedRecaps();
  for (const row of unfinished) {
    queueSessionRecapWrite(row.campaignId, row.number, { quiet: false });
  }
  return unfinished.length;
}

// For tests and shutdown: resolves once no recap is queued or being written.
export async function sessionRecapsSettled(): Promise<void> {
  while (runner().running || runner().queue.length) {
    await runner().running;
    if (!runner().running && runner().queue.length) kick();
  }
}

// ---- the job ----

function announce(campaignId: string, number: number): void {
  const row = getRecapRow(campaignId, number);
  publishPersisted(campaignId, "session_recap_updated", { number, status: row?.status ?? "none" });
}

function kick(): void {
  const state = runner();
  if (state.running) return;
  const next = state.queue.shift();
  if (!next) return;
  state.running = runJob(next)
    .catch((error) => {
      console.error(`[recap] session ${next.number} failed: ${error instanceof Error ? error.message : String(error)}`);
      setRecapStatus(next.campaignId, next.number, { status: "failed", progress: null, error: "The recap could not be written. Try again." });
      announce(next.campaignId, next.number);
    })
    .finally(() => {
      state.running = null;
      kick();
    });
}

function stillWanted(job: Job): boolean {
  const row = getRecapRow(job.campaignId, job.number);
  return row?.status === "writing" || row?.status === "queued";
}

// The step under way, said to the table; false once the job is no longer
// wanted (stopped or deleted), and then nothing more is written.
function step(job: Job, value: RecapProgress): boolean {
  if (!stillWanted(job)) return false;
  setRecapStatus(job.campaignId, job.number, { status: "writing", progress: value });
  publishEphemeral(job.campaignId, "session_recap_progress", { number: job.number, ...value });
  return true;
}

async function modelReady(campaign: Campaign): Promise<boolean> {
  if (campaign.settings.textProvider === "none") return false;
  return storyConfigured(campaign.settings) || (await storytellerConfigured());
}

async function ask(campaign: Campaign, system: string, user: string, maxOutputTokens: number, task: string): Promise<string> {
  const { message, error } = await requestUtilityMessage(
    campaign.settings,
    [
      { role: "system", content: withLanguage(system, campaign.gameSettings.tableLanguage) },
      { role: "user", content: user },
    ],
    { timeoutMs: arcTextTimeoutMs(), thinking: false, maxOutputTokens, toolChoice: "none", meta: { task } },
  );
  if (error) return "";
  return stripToolText(stripReasoningArtifacts(extractStoryText(message?.content) ?? "")).trim();
}

async function runJob(job: Job): Promise<void> {
  const campaign = getCampaignById(job.campaignId);
  const row = getRecapRow(job.campaignId, job.number);
  if (!campaign || !row || !stillWanted(job)) return;
  const span: SessionSpan = { number: row.number, fromSeq: row.fromSeq, toSeq: row.toSeq, startedAt: row.startedAt, endedAt: row.endedAt };
  const material = gatherSession(campaign, span);
  const useModel = material.lines.length > 0 && (await modelReady(campaign));
  const window = useModel ? await utilityContextTokens(campaign.settings) : 0;
  const plan = planSession({ lines: material.lines, chapters: material.chapters, fromSeq: span.fromSeq, toSeq: span.toSeq, spanTokens: recapSpanTokens(window || 16_000) });
  // A seat's own recap is written for every character who did something this
  // session (a line, a deed, a roll, a whisper, a fact of their own); a
  // player who sat it out reads the party's. Whoever did something was there.
  const owned = new Map(
    material.seats
      .filter((seat) => seat.characterId)
      .map((seat) => [seat.userId, { own: seatMaterial(campaign.id, seat, span, material.lines), facts: ownFactsIn(material.facts, seat.characterId, span) }]),
  );
  // Each character's tallies for the session, worded in the table's
  // language by code: a character who only fought (rolled damage, took a
  // blow) still has something of their own to read.
  const locale = localeOfTableLanguage(campaign.gameSettings.tableLanguage);
  const tallies = new Map(
    sessionTallies(campaign.id, job.number).map((row) => [row.id, sessionTallySentence((key, vars) => translate(locale, key, vars), pluralOf({ locale }), row.counts)]),
  );
  const writers = material.seats.filter((seat) => {
    const entry = owned.get(seat.userId);
    return entry && (entry.own.own.length || entry.own.deeds.length || entry.own.rolls.length || entry.own.whispers.length || entry.facts.length || tallies.get(seat.characterId));
  });
  const attendees = [...material.attendees];
  for (const seat of writers) {
    if (!attendees.some((entry) => entry.userId === seat.userId)) attendees.push(seat);
  }
  const total = useModel ? recapSteps(plan, writers.length) : 1;
  let done = 0;
  if (!step(job, { done, total, step: "Reading the session" })) return;

  const record = () =>
    recordRecap({
      chapterSummaries: plan.chapterSummaries,
      highlights: material.highlights,
      partyFacts: partyFactsIn(material.facts, span),
      narration: material.narration,
      location: material.location,
    });

  let party: PartyRecap | null = null;
  if (useModel) {
    const notes: string[] = [];
    for (const [index, part] of plan.spans.entries()) {
      if (!step(job, { done, total, step: plan.spans.length > 1 ? `Reading part ${index + 1} of ${plan.spans.length}` : "Reading the session" })) return;
      const text = await ask(campaign, PART_SYSTEM, part.join("\n"), PART_REPLY_TOKENS, "session_recap_part");
      notes.push(text ? `Part ${index + 1}: ${text}` : `Part ${index + 1}: ${part.slice(-3).join(" ").slice(0, 600)}`);
      done += 1;
    }
    if (!step(job, { done, total, step: "Writing the recap" })) return;
    party = await writeParty(campaign, job.number, plan.chapterSummaries, notes, material, span, window);
    done += 1;
  }
  const source = party && !partyIsEmpty(party) ? "model" : "record";
  if (!party || partyIsEmpty(party)) party = record();

  // Each seat's own recap: the model writes it for whoever played a
  // character this session; everyone else reads the party's.
  const seatRecaps = new Map<string, SeatRecap>();
  for (const [index, seat] of writers.entries()) {
    if (!stillWanted(job)) return;
    const { own, facts } = owned.get(seat.userId)!;
    let recap: SeatRecap | null = null;
    if (useModel) {
      if (!step(job, { done, total, step: `Writing ${seat.characterName}'s recap (${index + 1} of ${writers.length})` })) return;
      const reply = await ask(campaign, seatRecapSystem(seat.characterName), seatPrompt(seat, party, own, facts), SEAT_REPLY_TOKENS, "session_recap_seat");
      recap = reply ? parseSeatReply(reply) : null;
      done += 1;
    }
    if (!recap || !recap.did.length) {
      const others = writers
        .filter((other) => other.userId !== seat.userId)
        .map((other) => ({ name: other.characterName, lines: owned.get(other.userId)?.own.own ?? [] }))
        .filter((other) => other.lines.length);
      recap = recordSeatRecap({ lines: own.own, deeds: own.deeds, rolls: own.rolls, facts, others, partyInShort: party.inShort });
    }
    seatRecaps.set(seat.userId, withTallyLine(recap, tallies.get(seat.characterId) ?? ""));
  }
  if (!stillWanted(job)) return;

  const gm = gmRecap({ facts: material.facts, span, arcs: campaign.storyArc?.worldArcs ?? [], quests: listQuests(campaign.id) });
  saveRecapText(campaign.id, job.number, { party, gm, source, attendees });
  const existing = new Map(listSeats(campaign.id, job.number).map((seat) => [seat.userId, seat]));
  for (const seat of material.seats) {
    saveSeat({
      campaignId: campaign.id,
      number: job.number,
      userId: seat.userId,
      characterId: seat.characterId,
      characterName: seat.characterName,
      seat: seatRecaps.get(seat.userId) ?? null,
      read: job.quiet,
    });
    writeHighlights(campaign, job.number, span, seat, seatRecaps.get(seat.userId), existing.get(seat.userId)?.noteId ?? "");
  }
  announce(campaign.id, job.number);
  if (!job.quiet) {
    notifyUsers(
      listMembers(campaign.id).map((member) => member.userId),
      {
        campaignId: campaign.id,
        kind: "session_recap",
        body: `${campaign.title}: the recap of session ${job.number} is ready.`,
        href: `/campaigns/${campaign.id}?recap=${job.number}`,
      },
    );
  }
  for (const listener of runner().listeners) {
    try {
      await listener({ campaignId: campaign.id, number: job.number, recap: party, quiet: job.quiet });
    } catch (error) {
      console.error("[recap] a listener failed", error);
    }
  }
}

async function writeParty(
  campaign: Campaign,
  number: number,
  chapterSummaries: string[],
  notes: string[],
  material: SessionMaterial,
  span: SessionSpan,
  window: number,
): Promise<PartyRecap | null> {
  const system = partyRecapSystem(number);
  const facts = partyFactsIn(material.facts, span);
  const context = [
    chapterSummaries.length ? `Chapters this session closed, in order:\n${chapterSummaries.join("\n\n")}` : "",
    facts.length ? `What the party learned:\n${facts.map((fact) => `- ${fact}`).join("\n")}` : "",
    material.highlights.length ? `Recorded this session:\n${material.highlights.map((entry) => `- ${entry.name}: ${entry.lines.join("; ")}`).join("\n")}` : "",
    material.location ? `Where the party is now: ${material.location}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  // The notes are what the recap call reads; a session so long that even
  // they would crowd the window is merged in groups first.
  const budget = Math.max(2_000, Math.floor((window || 16_000) / 2) - estimateTokens(system) - estimateTokens(context) - PARTY_REPLY_TOKENS);
  let parts = notes;
  while (!notesFit(parts, budget) && parts.length > 1) {
    const merged: string[] = [];
    for (const group of groupNotes(parts, budget)) {
      const text = await ask(campaign, PART_SYSTEM, group.join("\n\n"), PART_REPLY_TOKENS, "session_recap_part");
      merged.push(text || group.join(" ").slice(0, 1_200));
    }
    if (merged.length >= parts.length) break;
    parts = merged;
  }
  const user = [context, parts.length ? `The session in parts, in order:\n${parts.join("\n\n")}` : ""].filter(Boolean).join("\n\n");
  const reply = await ask(campaign, system, user || "(a quiet session with nothing recorded)", PARTY_REPLY_TOKENS, "session_recap");
  return reply ? parsePartyReply(reply) : null;
}

function seatPrompt(seat: Attendee, party: PartyRecap, own: ReturnType<typeof seatMaterial>, facts: string[]): string {
  const clip = (lines: string[], chars: number) => {
    const out: string[] = [];
    let used = 0;
    for (const line of [...lines].reverse()) {
      if (used + line.length > chars) break;
      out.unshift(line);
      used += line.length + 1;
    }
    return out;
  };
  return [
    `The character: ${seat.characterName}.`,
    `The session as the whole party saw it:\n${party.story.join("\n\n").slice(0, 8_000) || party.inShort.join("\n")}`,
    own.own.length ? `What ${seat.characterName} said and did:\n${clip(own.own, 8_000).join("\n")}` : "",
    own.deeds.length ? `What ${seat.characterName} found, earned or suffered:\n${own.deeds.map((line) => `- ${line}`).join("\n")}` : "",
    own.rolls.length ? `Rolls that mattered:\n${own.rolls.map((line) => `- ${line}`).join("\n")}` : "",
    own.whispers.length ? `Said in private between ${seat.characterName}'s player and the GM:\n${clip(own.whispers, 3_000).join("\n")}` : "",
    facts.length ? `What ${seat.characterName} learned apart from the party:\n${facts.map((line) => `- ${line}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

// Each character's notes gain a dated "Session N" entry from their seat's
// recap: private to the player (and read by the GM in the Sessions list),
// theirs to edit or delete. Written once: a recap written again leaves an
// entry the player already has, so their edits are never overwritten.
function writeHighlights(campaign: Campaign, number: number, span: SessionSpan, seat: Attendee, recap: SeatRecap | undefined, noteId: string): void {
  if (!seat.characterId || !recap?.did.length) return;
  if (noteId && getNoteById(noteId)) return;
  const date = span.endedAt ? new Date(span.endedAt) : null;
  const dateLabel = date && Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : "";
  const { title, body } = highlightNote({ number, dateLabel, recap });
  if (!body) return;
  const note = insertNote({
    campaignId: campaign.id,
    characterId: seat.characterId,
    authorUserId: seat.userId,
    authorKind: "dm",
    visibility: "private",
    status: "active",
    title,
    body,
    seq: allocateSeq(campaign.id),
  });
  setSeatNote(campaign.id, number, seat.userId, note.id);
}
