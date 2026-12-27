// Compatibility entry point: the DM turn now lives in src/lib/dm/turn.ts as
// a persisted state machine (park/resume for physical dice). Callers keep
// using runDmTurn via the per-campaign queue.
import { campaignSeats, getCampaignById, latestSeq } from "@/lib/db/campaigns";
import { consumeDmCoverTurn } from "@/lib/db/dm-cover";
import { getAwaitingTurn, listPendingForTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { coverInEffect } from "@/lib/dm/delegation";
import { dmQueuePausedFor, enqueueDmJob, onDmQueueDrained } from "@/lib/dm/queue";
import { listRecentMessages } from "@/lib/db/messages";
import { getDmStatus, setDmStatus } from "@/lib/dm/status";
import { settleTableWait, tableWaitTurnStarted, waitsForTable } from "@/lib/dm/table-wait";
import { answersTableTalkOnly, startDmTurn } from "@/lib/dm/turn";
import { hasHumanDm } from "@/lib/dm/viewer";
import { lineAwaitsGm } from "@/lib/dm/ooc-question";
import { registerDmWaker } from "@/lib/dm/wake";
import { publishPersisted } from "@/lib/events";
import { runsAiTurns } from "@/lib/workshop/kind";
import { SESSION_REASON } from "@/lib/dm/session-hold-logic";
import { requestedTurns } from "@/lib/dm/turn-requested";

declare global {
  var __odmTurnOwedAfterDice: Set<string> | undefined;
}

// Kept in turn-requested.ts, where End turn can ask it without the loop.
const requested = requestedTurns;

// The tables owed a turn once the turn parked on a player's dice is told.
function owedAfterDice() {
  return (globalThis.__odmTurnOwedAfterDice ??= new Set<string>());
}

// After a restart (src/lib/dm/restart-recovery.ts). The mark above died with
// the last process, and so did the request it stood for: a line posted while
// the narration waited on dice was never answered once the dice landed in a
// new process (audit 2026-12-06, E6). The parked turn's row says a person
// posted while it waited (narration-slot.ts restoreNarrationSlot), so the
// table is owed again, and asked for a turn once that narration is told if a
// line still waits (the drained hook below).
//
// Only where the post asked for a turn as it landed. A table that waits for
// everyone held it for its own rule, which reads the post again as the
// narration lands (table-wait.ts); a floor that is not open is let go by its
// lead or its last answer; and a fight keeps its own ways, as below.
export function oweTurnAfterRestart(campaignId: string): void {
  const campaign = getCampaignById(campaignId);
  if (!campaign || campaign.gameSettings.waitForTable || campaign.floor.mode !== "open") {
    return;
  }
  const encounter = getActiveEncounter(campaignId);
  if (!encounter || encounter.kind === "scene") {
    owedAfterDice().add(campaignId);
  }
}

// Whether the table's narration waits on a player's dice outside a fight: a
// check the storyteller asked for, its card with the player. That turn has
// not written its narration yet; it does when the dice land
// (turn.ts resumeDmTurn). A fight keeps its own ways for a story that goes on
// past a card still open (open-roll-logic.ts), so it is not held here.
// Only while a card is still out: a row left at "awaiting rolls" with
// nothing open waits on nobody, and never holds the table.
function narrationWaitsOnDice(campaignId: string): boolean {
  const parked = getAwaitingTurn(campaignId);
  if (!parked || !listPendingForTurn(parked.id).some((pending) => pending.status === "pending")) {
    return false;
  }
  const encounter = getActiveEncounter(campaignId);
  return !encounter || encounter.kind === "scene";
}

// Coalesces DM turns so rapid-fire player actions cannot pile up N full
// turns on the queue. A turn reads the whole message history when it starts,
// so one pending turn answers every action that arrived before it began;
// actions landing mid-turn re-request and get exactly one follow-up turn.
//
// Returns true when this call is the one that enqueued a turn, and false when
// it folded into a turn already pending. Assisted mode's cover counts DM
// answers, not player actions, so one handed-over answer is spent here per
// enqueued turn and nothing on a coalesced one.
export function requestDmTurn(campaignId: string): boolean {
  if (requested().has(campaignId)) {
    return false;
  }
  // A workshop is a campaigns row that never plays (docs/workshop-plan.md).
  // Every route that reaches this function is a play route a workshop does
  // not render, so this is belt and braces; it lives here rather than at
  // each of those nine call sites because one guard on the way IN to the
  // model is the version that cannot be forgotten when a tenth appears.
  const campaign = getCampaignById(campaignId);
  if (campaign && !runsAiTurns(campaign)) {
    return false;
  }
  // Same guard, human-DM edition: with a person in the DM seat there is no
  // turn to wake, whatever route asked (an end-turn press, a whisper, a
  // companion edit). The activity sits in the transcript for the DM. The one
  // exception is a running cover stretch, where the AI answers on the DM's
  // behalf and each enqueued turn spends one of the handed-over answers.
  const covering = campaign
    ? coverInEffect(campaign.gameSettings.dmMode, campaign.gameSettings.dmAssist, campaign.dmCover)
    : false;
  if (campaign && hasHumanDm(campaignSeats(campaign)) && !covering) {
    return false;
  }
  // Between sessions no turn is asked for (src/lib/dm/session-hold.ts): a
  // question or a whisper left then waits in the transcript, rather than
  // showing the storyteller "thinking" for days and answering it, stale,
  // when the next session starts. That session's first post wakes it.
  if (dmQueuePausedFor(campaignId, SESSION_REASON)) {
    return false;
  }
  // A line posted while the narration waits on a player's dice belongs after
  // that narration (narration-slot.ts holds its place above the line), as a
  // line posted while a turn runs waits behind it in the queue. Nothing held
  // the queue for a parked turn, so the turn the line asked for ran at once:
  // its prompt read the move the parked turn answers with no reply under it,
  // and the GM told that move again (the book read twice, issue 1191) and
  // played its card again. The turn is owed instead, and asked for once the
  // parked one is told (the drained hook below).
  if (narrationWaitsOnDice(campaignId)) {
    owedAfterDice().add(campaignId);
    return false;
  }
  requested().add(campaignId);
  // Show players the DM noticed immediately, even while an earlier turn is
  // still holding the queue (do not stomp that turn's live status).
  if (getDmStatus(campaignId) === "idle") {
    setDmStatus(campaignId, "thinking");
  }
  if (covering) {
    const remaining = consumeDmCoverTurn(campaignId);
    publishPersisted(campaignId, "dm_cover_changed", { cover: remaining });
  }
  enqueueDmJob(campaignId, async () => {
    // Clear before the turn builds history: everything persisted up to this
    // point is covered by this turn; later arrivals re-request.
    requested().delete(campaignId);
    // A table that waits for everyone opens its next window here, so a post
    // made while this turn writes counts for the next one.
    // A turn that only answers table talk put to the GM reads no move: the
    // window stays, with the answers the table has already gathered in it.
    if (!answersTableTalkOnly(campaignId)) {
      tableWaitTurnStarted(campaignId, latestSeq(campaignId));
    }
    await startDmTurn(campaignId);
  }, { kind: "turn" });
  return true;
}

// Modules inside the turn (initiative landing on an AI companion) wake the
// DM through the registry instead of importing this module (cycle).
registerDmWaker(requestDmTurn);

// A table that waits for everyone holds a post made while the GM is busy for
// the narration under way, which settles the table as it lands. Work that is
// not a turn never does: a chapter closing, the arc being planned, an
// out-of-character answer, a whisper answered in private. A line posted while
// a chapter closed was never answered, though nothing was running after
// (issue 636). So once the queue runs dry the table is read again: a post it
// holds is answered now, or its clock is armed. The wait's own rules decide,
// so a person's table, table talk, a break, a hold, the time between
// sessions and a workshop still wake nothing.
onDmQueueDrained((campaignId) => {
  const campaign = getCampaignById(campaignId);
  if (campaign && waitsForTable(campaign) && settleTableWait(campaignId)) {
    requestDmTurn(campaignId);
  }
  // The turn a line asked for while the narration waited on dice, now that
  // it is told (or closed): asked for when a line still waits on the GM.
  if (owedAfterDice().has(campaignId) && !narrationWaitsOnDice(campaignId)) {
    owedAfterDice().delete(campaignId);
    if (lineAwaitsGm(listRecentMessages(campaignId, 20))) {
      requestDmTurn(campaignId);
    }
  }
});

// The AI just took over answering (a cover stretch began, or the table was
// handed to it) and players may already be waiting on the person who had
// the seat. Only a player's line that is still the newest wakes it, table
// notes such as a chapter's close aside (src/lib/dm/ooc-question.ts
// lineAwaitsGm), so a cover's handed-over answers are never spent on a table
// with nothing to answer. requestDmTurn's own guards still apply.
export function wakeForWaitingPlayers(campaignId: string, aiAnswersNow: boolean): boolean {
  if (!aiAnswersNow) {
    return false;
  }
  return lineAwaitsGm(listRecentMessages(campaignId, 20)) ? requestDmTurn(campaignId) : false;
}
