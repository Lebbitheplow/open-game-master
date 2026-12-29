// Wait for the table (gameSettings.waitForTable): the half that reads the
// database and keeps the timer. The decision itself is pure and lives in
// ./table-wait-logic.ts.
//
// The window a held turn answers opens where the last AI turn began reading
// the transcript, so a post made while the DM was still writing counts for
// the next turn rather than waking a follow-up the moment the narration
// lands. That point is kept in memory; after a restart it is read back from
// the row of the turn that did the reading (rememberWhatWasRead).
//
// Passes are persisted table_pass events, so the agent webhook state
// (src/lib/agents/webhooks.ts) can read a pass the same way it reads a post.
import { campaignSeats, getCampaignById, type Campaign } from "@/lib/db/campaigns";
import { getDatabase, nowIso } from "@/lib/db/core";
import { latestReadingTurnAt } from "@/lib/db/dm-turns";
import { getLatestDmMessage } from "@/lib/db/messages";
import { listSheets } from "@/lib/db/sheets";
import { fieldedSheets } from "@/lib/dm/roster";
import { heroFell } from "@/lib/characters/fallen-logic";
import { playerIdOf } from "@/lib/lent-character-logic";
import { coverInEffect } from "@/lib/dm/delegation";
import { UNBUILT_TURN_MARK } from "@/lib/dm/agent-mark";
import { getDmStatus } from "@/lib/dm/status";
import { hasHumanDm } from "@/lib/dm/viewer";
import { wakeDm } from "@/lib/dm/wake";
import { detachFromTurn } from "@/lib/dm/job-control";
import { latestEventOfType, onlineUserIds, publishEphemeral, publishPersisted } from "@/lib/events";
import { tableBreakOn } from "@/lib/dm/table-break";
import { sessionHoldOn } from "@/lib/dm/session-hold";
import { breakRefusal } from "@/lib/dm/table-break-logic";
import { runsAiTurns } from "@/lib/workshop/kind";
import { decideTableWait, seatKey, type TableSeat, type TableWaitDecision, type TableWaitView } from "./table-wait-logic";
import { sessionRefusal } from "@/lib/dm/session-hold-logic";

export type { TableWaitView } from "./table-wait-logic";

// heardFrom: where the window before this one opened, so that the posts between
// it and readSeq are those the last narration answered.
type WaitMemory = { readSeq?: number; heardFrom?: number; timer?: ReturnType<typeof setTimeout>; deadline?: number; published?: string };

declare global {
  var __odmTableWait: Map<string, WaitMemory> | undefined;
}

function memory(campaignId: string): WaitMemory {
  const all = (globalThis.__odmTableWait ??= new Map<string, WaitMemory>());
  let entry = all.get(campaignId);
  if (!entry) {
    entry = {};
    all.set(campaignId, entry);
  }
  return entry;
}

// Whether this table holds its AI turns for the table at all, whatever the
// floor is doing. A person in the DM seat reads each post as it lands, so
// only an AI-run table (or a running cover) waits.
//
// A table break (src/lib/dm/table-break.ts) stands the wait aside: nobody
// can answer while the table is paused, so no clock runs and nothing fires;
// Resume settles the table again, with the clock counted from then. The
// time between sessions (src/lib/dm/session-hold.ts) does the same.
export function waitsForTable(campaign: Campaign): boolean {
  if (!campaign.gameSettings.waitForTable || !runsAiTurns(campaign) || campaign.status !== "active" || tableBreakOn(campaign.id) || sessionHoldOn(campaign.id)) {
    return false;
  }
  const covering = coverInEffect(campaign.gameSettings.dmMode, campaign.gameSettings.dmAssist, campaign.dmCover);
  return !hasHumanDm(campaignSeats(campaign)) || covering;
}

// The player seats, one per person, named by their character in play (the
// selected one under "One active"), else their first, or by the first one
// still alive once that one has fallen: a player who brought in a new hero
// (src/lib/characters/hero-door.ts) is waited on by the new hero's name, not
// the dead one's. A seat whose every hero has fallen is kept, marked, so the
// table can leave it out: the dead answer nothing. joinedAt is when the
// seat's hero sat down, so an answer from before a new hero arrived (a pass
// made while the old one lay dead) is not theirs.
//
// Under "All active" every fielded character is a seat of its own (issue
// 1185): a player running two heroes owes the beat two answers, and a post
// as one of them used to answer for both, so the turn fired once anyone else
// posted and the second hero was skipped.
type PlayerSeat = TableSeat & { fell: boolean; joinedAt: number };

function seatsPerCharacter(campaign: Campaign): boolean {
  return campaign.gameSettings.multiCharacter === "all_active";
}

function playerSeats(campaign: Campaign): PlayerSeat[] {
  const sheets = listSheets(campaign.id).filter((sheet) => !sheet.isCompanion && sheet.userId && sheet.userId !== campaign.dmUserId);
  const toSeat = (sheet: (typeof sheets)[number], characterId?: string): PlayerSeat => {
    const joinedAt = Date.parse(sheet.createdAt);
    return {
      // Whoever plays the hero now (audit F5): a stand-in posts and passes as
      // themselves, so a seat kept under the hero's own player was never
      // answered while that player's tab was open, and was no seat at all
      // while they were away.
      userId: playerIdOf(sheet),
      name: sheet.name,
      ...(characterId ? { characterId } : {}),
      fell: heroFell(sheet),
      joinedAt: Number.isFinite(joinedAt) ? joinedAt : 0,
    };
  };
  if (seatsPerCharacter(campaign)) {
    return sheets.map((sheet) => toSeat(sheet, sheet.id));
  }
  // The one in play leads, so a player seated under "One active" is named
  // by the hero they are playing.
  const fielded = new Set(fieldedSheets(campaign, sheets).map((sheet) => sheet.id));
  const ordered = [...sheets.filter((sheet) => fielded.has(sheet.id)), ...sheets.filter((sheet) => !fielded.has(sheet.id))];
  const seats = new Map<string, PlayerSeat>();
  for (const sheet of ordered) {
    const player = playerIdOf(sheet);
    const held = seats.get(player);
    if (!held || (held.fell && !heroFell(sheet))) {
      seats.set(player, toSeat(sheet));
    }
  }
  return [...seats.values()];
}

// Players reached through a live agent subscription (a webhook or a poll
// link) are at the table even with no tab open.
function agentUserIds(campaignId: string): string[] {
  const rows = getDatabase()
    .prepare(
      `SELECT DISTINCT g.user_id AS userId FROM player_webhooks w JOIN agent_grants g ON g.id = w.grant_id
       WHERE w.campaign_id = ? AND g.revoked_at IS NULL AND g.expires_at > ?`,
    )
    .all(campaignId, nowIso()) as Array<{ userId: string }>;
  return rows.map((row) => row.userId);
}

// The seq after which posts and passes count for the held turn, and when the
// window opened. Null when there is no narration to answer yet.
function windowFor(campaignId: string): { since: number; openedAt: number; narratedAt?: number } | null {
  const narration = getLatestDmMessage(campaignId);
  const readSeq = memory(campaignId).readSeq;
  if (!narration) {
    // No narration yet: the table's first turn halted (a backend timeout on
    // the opening, play test 2026-12-20) and wrote only its notice. The
    // first post is never held (isFirstAction), but every post after it was,
    // with no window to gather in, so nothing ever fired and the table sat
    // silent until Retry. The window opens after what the halted turn read,
    // with its clock from the newest notice.
    // What the turn read is kept in memory only. After a restart, or when the
    // halted turn was a Retry (which re-enters its own turn and starts no new
    // one), it is not known, and the window opens at the notice instead:
    // counted from the start of the transcript, the post the halted turn had
    // already read passed for a fresh answer, a second turn started by
    // itself, and Retry was refused because the story had "moved on".
    const notice = getDatabase()
      .prepare(`SELECT seq, created_at AS createdAt FROM campaign_messages WHERE campaign_id = ? AND author_type = 'system' ORDER BY seq DESC LIMIT 1`)
      .get(campaignId) as { seq: number; createdAt: string } | undefined;
    if (!notice && readSeq === undefined) {
      return null;
    }
    const noticedAt = notice ? new Date(notice.createdAt).getTime() : 0;
    return { since: readSeq ?? notice?.seq ?? 0, openedAt: Number.isFinite(noticedAt) ? noticedAt : 0 };
  }
  // A break taken since the narration spent none of the table's time: the
  // clock counts from the latest Resume when that came later.
  const resumed = Number((latestEventOfType(campaignId, ["table_resumed"])?.payload as { at?: unknown } | null)?.at);
  const narratedAt = new Date(narration.createdAt).getTime();
  return { since: readSeq ?? narration.seq, openedAt: Math.max(narratedAt, Number.isFinite(resumed) ? resumed : 0), narratedAt };
}

function decisionFor(campaignId: string, now: number): TableWaitDecision | null {
  const campaign = getCampaignById(campaignId);
  if (!campaign || !waitsForTable(campaign) || campaign.floor.mode !== "open") {
    return null;
  }
  const window = windowFor(campaignId);
  if (!window) {
    return null;
  }
  const db = getDatabase();
  const perCharacter = seatsPerCharacter(campaign);
  const allSeats = playerSeats(campaign);
  const seatOf = new Map(allSeats.map((seat) => [seatKey(seat), seat]));
  const seats: TableSeat[] = allSeats
    .filter((seat) => !seat.fell)
    .map((seat) => ({ userId: seat.userId, name: seat.name, ...(seat.characterId ? { characterId: seat.characterId } : {}) }));
  const names = new Map(seats.map((seat) => [seat.userId, seat.name]));
  const sheetNames = new Map(listSheets(campaignId).map((sheet) => [sheet.id, sheet.name]));
  // An answer counts for the seat's living hero only: not from a player
  // whose heroes have all fallen, and not from before their new hero sat
  // down, so a replacement starts the beat unanswered.
  const counts = (answer: TableSeat & { at: number }) => {
    const seat = seatOf.get(perCharacter ? seatKey(answer) : answer.userId);
    return !seat || (!seat.fell && answer.at >= seat.joinedAt);
  };
  // Where seats are characters, an answer is named by its character.
  const nameOf = (userId: string, characterId: string | null | undefined) =>
    (perCharacter ? sheetNames.get(characterId ?? "") : undefined) ?? names.get(userId) ?? sheetNames.get(characterId ?? "") ?? "A player";
  const { heardFrom, readSeq } = memory(campaignId);
  const postsBetween = (after: number, upTo: number) =>
    db
      .prepare(
        `SELECT user_id AS userId, character_id AS characterId, created_at AS createdAt FROM campaign_messages
         WHERE campaign_id = ? AND seq > ? AND seq <= ? AND author_type = 'player' AND user_id IS NOT NULL AND content NOT LIKE '(ooc) %'
         ORDER BY seq ASC`,
      )
      .all(campaignId, after, upTo) as Array<{ userId: string; characterId: string | null; createdAt: string }>;
  const heard = new Set(heardFrom === undefined || readSeq === undefined ? [] : postsBetween(heardFrom, readSeq).map((row) => (perCharacter ? seatKey(row) : row.userId)));
  const posts = postsBetween(window.since, Number.MAX_SAFE_INTEGER).map((row) => ({
    userId: row.userId,
    ...(row.characterId ? { characterId: row.characterId } : {}),
    name: nameOf(row.userId, row.characterId),
    at: new Date(row.createdAt).getTime(),
  })).filter(counts);
  const passes = (
    db
      .prepare(`SELECT payload_json AS payload, created_at AS createdAt FROM campaign_events WHERE campaign_id = ? AND type = 'table_pass' AND seq > ? ORDER BY seq ASC`)
      .all(campaignId, window.since) as Array<{ payload: string; createdAt: string }>
  )
    .flatMap((row) => {
      const payload = JSON.parse(row.payload) as { userId?: unknown; characterIds?: unknown };
      const userId = String(payload.userId ?? "");
      const at = new Date(row.createdAt).getTime();
      if (!userId) {
        return [];
      }
      if (!perCharacter) {
        return [{ userId, name: nameOf(userId, null), at }];
      }
      // A pass names the characters it was made for. One naming none (made
      // before seats could be characters) passes for each of the player's.
      const named = Array.isArray(payload.characterIds) ? payload.characterIds.map(String) : null;
      const characterIds = named ?? allSeats.filter((seat) => seat.userId === userId).map((seat) => seat.characterId ?? "");
      return characterIds.filter(Boolean).map((characterId) => ({ userId, characterId, name: nameOf(userId, characterId), at }));
    })
    .filter(counts);
  const here = new Set([...onlineUserIds(campaignId), ...agentUserIds(campaignId)]);
  return decideTableWait({
    present: seats.filter((seat) => here.has(seat.userId)),
    posts,
    passes,
    openedAt: window.openedAt,
    narratedAt: window.narratedAt,
    heard,
    seconds: campaign.gameSettings.waitForTableSeconds,
    now,
    perCharacter,
  });
}

// What the snapshot carries: who the DM waits on right now, or null when
// the table is not waiting (the setting is off, the floor is not open, or a
// turn is running).
export function currentTableWait(campaignId: string, now = Date.now()): TableWaitView | null {
  if (getDmStatus(campaignId) !== "idle") {
    return null;
  }
  const decision = decisionFor(campaignId, now);
  return decision?.gathering ? decision.view : null;
}

function publishView(campaignId: string, view: TableWaitView | null) {
  const entry = memory(campaignId);
  const serialized = JSON.stringify(view);
  if (entry.published === serialized) {
    return;
  }
  entry.published = serialized;
  publishEphemeral(campaignId, "table_wait", { wait: view });
}

function clearTimer(entry: WaitMemory) {
  if (entry.timer) {
    clearTimeout(entry.timer);
  }
  entry.timer = undefined;
  entry.deadline = undefined;
}

// Re-reads the table, tells every seat who the DM waits on, and keeps the
// timer on the deadline. Returns true when the held turn should run now;
// the caller wakes the DM (the timer wakes it itself).
//
// After a restart nobody's tab has reconnected yet, so an empty table there
// means "not back yet" rather than "everyone answered": holdUntilDeadline
// keeps such a table waiting for its clock.
export function settleTableWait(campaignId: string, now = Date.now(), holdUntilDeadline = false): boolean {
  // A turn is already requested or running (a released spotlight's answers,
  // say): it reads everything so far, and the gather opens again only once
  // its narration lands, when turn.ts settles the table. Other work (a
  // chapter closing, the arc being planned) settles nothing as it ends; the
  // queue running dry reads the table again (src/lib/dm/loop.ts, issue 636).
  if (getDmStatus(campaignId) !== "idle") {
    publishView(campaignId, null);
    return false;
  }
  const decided = decisionFor(campaignId, now);
  const decision =
    decided && decided.fire && holdUntilDeadline && decided.deadline !== null && now < decided.deadline
      ? { ...decided, fire: false }
      : decided;
  const entry = memory(campaignId);
  // A player alone at the table is answered as they post: no banner, no Pass.
  publishView(campaignId, decision && !decision.fire && decision.gathering ? decision.view : null);
  if (!decision || decision.fire || decision.deadline === null) {
    clearTimer(entry);
    return decision?.fire ?? false;
  }
  if (entry.deadline !== decision.deadline) {
    clearTimer(entry);
    entry.deadline = decision.deadline;
    // Node timers fire late, never early; the decision is re-read when it
    // does, so a table that changed in between is judged as it is then.
    // Set as a narration lands, inside its turn; the wait it ends is the
    // table's, and what it wakes belongs to no turn of the past (#622).
    const delay = Math.max(0, decision.deadline - now) + 50;
    entry.timer = detachFromTurn(() => setTimeout(() => {
      entry.timer = undefined;
      entry.deadline = undefined;
      if (settleTableWait(campaignId)) {
        wakeDm(campaignId);
      }
    }, delay));
    entry.timer.unref?.();
  }
  return false;
}

// Whether the table is still gathering its answers, whatever the GM is doing
// right now: the moves already in are held for the one turn that reads them
// all. An out-of-character question asked meanwhile is answered on its own
// and leaves them held (src/lib/dm/ooc-question.ts oocQuestionKind).
export function tableGathering(campaignId: string): boolean {
  const decision = decisionFor(campaignId, Date.now());
  return Boolean(decision?.gathering && !decision.fire);
}

// Whether a held beat has anything for the DM to answer yet: the lead's
// "go on now" (the floor route's release) wakes the DM only then.
export function tableWaitHasAnswers(campaignId: string): boolean {
  return getDmStatus(campaignId) === "idle" && (decisionFor(campaignId, Date.now())?.deadline ?? null) !== null;
}

// The DM turn is about to read the transcript: everything up to here is
// answered, and the next window opens after it.
export function tableWaitTurnStarted(campaignId: string, readSeq: number) {
  const entry = memory(campaignId);
  entry.heardFrom = entry.readSeq ?? getLatestDmMessage(campaignId)?.seq ?? 0;
  entry.readSeq = readSeq;
  clearTimer(entry);
  publishView(campaignId, null);
}

// A rewind took the transcript back to a chapter's start, and the turn that
// opened this window with it: the window opens again at the restored
// narration, so a move still waiting there counts (issue 636).
export function tableWaitRewound(campaignId: string) {
  const entry = memory(campaignId);
  entry.readSeq = undefined;
  entry.heardFrom = undefined;
  clearTimer(entry);
}

export type PassResult = { ok: true; fire: boolean } | { ok: false; status: number; error: string };

// A player says "go on without me" for this beat. Refused where there is no
// waiting to pass on, and once the player has already acted or passed.
//
// Where seats are characters (issue 1185) a pass is for the character named,
// else for every one of the player's still owed: one press of Pass says
// "nothing more from me", and an agent linked to one hero passes for that
// hero alone.
export function passTable(campaignId: string, userId: string, characterId?: string): PassResult {
  const campaign = getCampaignById(campaignId);
  const between = sessionHoldOn(campaignId);
  if (between) {
    return { ok: false, status: 409, error: sessionRefusal(between) };
  }
  const paused = tableBreakOn(campaignId);
  if (paused) {
    return { ok: false, status: 409, error: breakRefusal(paused) };
  }
  if (!campaign || !waitsForTable(campaign)) {
    return { ok: false, status: 409, error: "This table does not wait for everyone, so there is nothing to pass." };
  }
  if (campaign.floor.mode !== "open") {
    return { ok: false, status: 409, error: "Only an open table waits for passes." };
  }
  const status = getDmStatus(campaignId);
  if (status === "writing_chapter" || status === "plotting_arc") {
    // Nobody is being answered while a chapter closes; what was posted waits
    // for it to close (issue 636).
    return { ok: false, status: 409, error: "The GM is closing the chapter. Pass once it has closed if you have nothing to add." };
  }
  if (status !== "idle") {
    return { ok: false, status: 409, error: "The GM is answering now. Pass after the narration if you have nothing to add." };
  }
  const decision = decisionFor(campaignId, Date.now());
  if (!decision) {
    return { ok: false, status: 409, error: "The GM is not waiting on the table yet." };
  }
  if (!decision.gathering) {
    return { ok: false, status: 409, error: "Nobody else is at the table to wait for: your post is answered as it lands." };
  }
  const mine = playerSeats(campaign).filter((held) => held.userId === userId);
  if (!mine.length) {
    return { ok: false, status: 400, error: "You need a character to pass." };
  }
  if (!seatsPerCharacter(campaign)) {
    if (decision.view.answered.some((seat) => seat.userId === userId)) {
      return { ok: false, status: 409, error: "You have already answered this beat." };
    }
    // One seat per player here (playerSeats).
    const seat = playerSeats(campaign).find((held) => held.userId === userId);
    if (seat?.fell) {
      return { ok: false, status: 409, error: `${seat.name} has fallen, so the GM is not waiting on you. Bring in a new hero to rejoin the table.` };
    }
    publishPersisted(campaignId, "table_pass", { userId });
    return { ok: true, fire: settleTableWait(campaignId) };
  }
  const answered = new Set(decision.view.answered.map((seat) => seatKey(seat)));
  const named = characterId ? mine.find((seat) => seat.characterId === characterId) : null;
  if (characterId && !named) {
    return { ok: false, status: 400, error: "That is not one of your characters." };
  }
  if (named?.fell) {
    return { ok: false, status: 409, error: `${named.name} has fallen, so the GM is not waiting on them. Bring in a new hero to rejoin the table.` };
  }
  if (!named && mine.every((seat) => seat.fell)) {
    const names = mine.map((seat) => seat.name).join(", ");
    return { ok: false, status: 409, error: `${names}: all of yours have fallen, so the GM is not waiting on you. Bring in a new hero to rejoin the table.` };
  }
  const owed = (named ? [named] : mine).filter((seat) => !seat.fell && !answered.has(seatKey(seat)));
  if (!owed.length) {
    return { ok: false, status: 409, error: named ? `${named.name} has already answered this beat.` : "You have already answered this beat." };
  }
  publishPersisted(campaignId, "table_pass", { userId, characterIds: owed.map((seat) => seat.characterId) });
  return { ok: true, fire: settleTableWait(campaignId) };
}

// How old a line may be and still be answered as the server starts. The turn
// is asked for so a line sent just before the process went is not left under
// an idle GM; a day covers an app closed overnight. A line older than that
// belongs to a table nobody is sitting at: on a server of many campaigns the
// first boot would otherwise spend a model turn on each one left that way, and
// the player's next post asks for the turn as it always has.
export const LOST_TURN_MAX_AGE_MS = 24 * 60 * 60 * 1000;

// What the last turn read is memory, so a restart took it, and the window
// opened at the last narration again: a move a turn had read before it failed,
// or before the lead stopped it, passed for a fresh one whose clock had long
// run out, and every start of the server played it again by itself, a new
// notice under it each time and Retry refused. The turn's own row says when it
// began, and the lines posted by then are the ones it read.
function rememberWhatWasRead(campaignId: string) {
  const entry = memory(campaignId);
  const beganAt = entry.readSeq === undefined ? latestReadingTurnAt(campaignId, UNBUILT_TURN_MARK) : null;
  if (!beganAt) {
    return;
  }
  const read = getDatabase()
    .prepare(`SELECT MAX(seq) AS seq FROM campaign_messages WHERE campaign_id = ? AND created_at <= ?`)
    .get(campaignId, beganAt) as { seq: number | null };
  entry.readSeq = read.seq ?? undefined;
}

function lastMoveAt(campaignId: string): number {
  const row = getDatabase()
    .prepare(`SELECT created_at AS createdAt FROM campaign_messages WHERE campaign_id = ? AND author_type = 'player' ORDER BY seq DESC LIMIT 1`)
    .get(campaignId) as { createdAt: string } | undefined;
  return row ? Date.parse(row.createdAt) : 0;
}

// After a restart the timers are gone: re-read every waiting table once so
// a deadline that passed while the server was down fires now.
export function rearmTableWaits(): number {
  const rows = getDatabase()
    .prepare(`SELECT id FROM campaigns WHERE status = 'active' AND json_extract(game_settings_json, '$.waitForTable') = 1`)
    .all() as Array<{ id: string }>;
  let woken = 0;
  for (const row of rows) {
    rememberWhatWasRead(row.id);
    if (Date.now() - lastMoveAt(row.id) > LOST_TURN_MAX_AGE_MS) {
      continue;
    }
    if (settleTableWait(row.id, Date.now(), true)) {
      wakeDm(row.id);
      woken += 1;
    }
  }
  return woken;
}
