import { getCampaignById, listActiveCampaignIds } from "@/lib/db/campaigns";
import { isHeldMove, runHeldMove } from "@/lib/dm/turn-hold";
import {
  getDmTurn,
  getLatestAiTurnId,
  getLatestAiTurnState,
  listOrphanedParkedTurns,
  listPendingForTurn,
  listRunningAiTurns,
  listWaitingParkedTurns,
  saveDmTurn,
  listOpenWatchStops,
  resolvePendingWatch,
  type DmTurn,
} from "@/lib/db/dm-turns";
import { failPendingLocationMaps } from "@/lib/db/locations";
import { listRecentMessages } from "@/lib/db/messages";
import { isAgentTurn } from "@/lib/dm/agent-turn";
import { backstopTurn } from "@/lib/dm/backstop-calls";
import { rearmWatchRelease } from "@/lib/dm/foresight-release";
import { oweTurnAfterRestart, requestDmTurn } from "@/lib/dm/loop";
import { restoreNarrationSlot } from "@/lib/dm/narration-slot";
import { lineAwaitsGm } from "@/lib/dm/ooc-question";
import { dmQueueDepth, enqueueDmJob } from "@/lib/dm/queue";
import { REACTION_POWER } from "@/lib/dm/reaction-stop";
import { restoreXCardPauses } from "@/lib/dm/safety";
import { restoreTableBreaks, tableBreakOn } from "@/lib/dm/table-break";
import { waitsForTable } from "@/lib/dm/table-wait";
import { restoreSessionHolds, sessionHoldOn } from "@/lib/dm/session-hold";
import { resumeSessionUploads } from "@/lib/session-upload/job";
import { resumeSessionRecaps } from "@/lib/dm/session-recap";
import { rearmAfterRollKeeps } from "@/lib/dm/after-roll-timer";
import { rearmOpportunityAsks } from "@/lib/dm/opportunity-ask-timer";
import { haltDmTurn, resumeDmTurn } from "@/lib/dm/turn";
import { runsAiTurns } from "@/lib/workshop/kind";

// What a restart leaves wrong in the DM's state, put right once when a
// server process starts (src/instrumentation.ts), before it answers its
// first request. The queue, the status line, the X-card's pause and a table
// break live in memory and die with a process; the turns and the safety events are in the
// database and outlive it, so the database is read for what the memory
// held.
//
// Running once a process, before any request, is what keeps this off a
// turn a live process owns: this process has started none yet, and one
// server per database is already what the in-memory queue assumes (a
// second process on the same file would run two turns at once regardless).
// Under `next dev` the flag on globalThis keeps a reloaded module from
// running it again.

declare global {
  var __odmDmRecovered: boolean | undefined;
}

// What the table reads in the notice of a turn a restart cut short.
export const RESTART_HALT = "The server restarted while the Game Master was working on this turn.";

// What a place's map placeholder reads when a restart dropped its render.
export const RESTART_MAP_FAILED = "The server restarted before this map was drawn.";

export type RestartRecovery = {
  // Tables whose raised X-card was raised again.
  xCards: number;
  // Tables on a break, paused again.
  breaks: number;
  // Tables between sessions, held again until the next one starts.
  sessions: number;
  // Turns the last process was running, now failed with a Retry notice.
  halted: number;
  // Parked turns whose last roll was in, resumed through the queue.
  resumed: number;
  // Parked turns with every roll in that the story has moved past, or with
  // no model to hand the rolls to, closed.
  closed: number;
  // Map renders the last process had queued or running, now failed.
  maps: number;
  // Tables whose newest line had lost the turn it asked for, asked again.
  asked: number;
  // Session recaps the last process had queued or under way, started again.
  recaps: number;
};

export function recoverDmAfterRestart(): RestartRecovery | null {
  if (globalThis.__odmDmRecovered) {
    return null;
  }
  globalThis.__odmDmRecovered = true;
  // First, so anything queued below waits at the gate the table left up.
  const xCards = restoreXCardPauses().length;
  const breaks = restoreTableBreaks().length;
  const sessions = restoreSessionHolds().length;
  const halted = haltInterruptedTurns();
  // A stop before a roll has outlived its moment, and its timer did not
  // survive: the roll goes ahead when its turn resumes just below.
  //
  // Not a reaction's stop (reaction-stop.ts). It asks a player whether to
  // answer a hit that has already landed, and alone at the table they are
  // waited on with no clock: let go here, the held swing was rolled at boot
  // and the Shield on the card they still saw was refused as already gone
  // ahead. So it stays open, its turn stays parked on it, and the pick runs
  // the reaction and then the held calls as it would have. One on a clock
  // gets the time it had left, as a roll waiting on its player's choice does
  // (after-roll-timer.ts rearmAfterRollKeeps).
  for (const stop of listOpenWatchStops()) {
    if (stop.watch?.power === REACTION_POWER) {
      rearmWatchRelease(stop);
      continue;
    }
    resolvePendingWatch(stop.id, null);
    // A held pointer move is no GM turn's to resume: it runs now, with
    // nothing chosen (turn-hold.ts).
    if (isHeldMove(stop)) {
      enqueueDmJob(stop.campaignId, () => runHeldMove(stop.id), { kind: "turn" });
    }
  }
  const { resumed, closed } = resumeOrphanedParkedTurns();
  restoreWaitingNarrations();
  // A roll waiting on its player's choice keeps waiting, on a timer again; its
  // turn resumes when it lands, so it is armed after the parked turns above.
  rearmAfterRollKeeps();
  // So does an opportunity attack's ask, whose clock takes the swing.
  rearmOpportunityAsks();
  // The map queue was in memory too: a place still waiting on a render
  // would chart forever under the narration that introduced it.
  const maps = failPendingLocationMaps(RESTART_MAP_FAILED);
  // Last, so a table with a turn halted, resumed or still parked above is
  // read as it now stands.
  const asked = askForLostTurns();
  // A session recap the last process was writing is written again from its
  // start: its model calls died with it.
  const recaps = resumeSessionRecaps();
  const recovery = { xCards, breaks, sessions, halted, resumed, closed, maps, asked, recaps };
  // Sessions being brought in from elsewhere carry on from their last
  // stored step (src/lib/session-upload/job.ts), after the holds above.
  const uploads = resumeSessionUploads();
  const done = [
    xCards ? `${xCards} raised X-card(s) raised again` : "",
    breaks ? `${breaks} table break(s) paused again` : "",
    sessions ? `${sessions} table(s) between sessions held again` : "",
    halted ? `${halted} interrupted turn(s) halted for Retry` : "",
    resumed ? `${resumed} parked turn(s) resumed with the rolls already in` : "",
    closed ? `${closed} parked turn(s) the story has moved past closed` : "",
    maps ? `${maps} interrupted map render(s) marked failed` : "",
    asked ? `${asked} table(s) with a line still waiting on the GM asked for its turn again` : "",
    uploads ? `${uploads} session upload(s) resumed` : "",
    recaps ? `${recaps} session recap(s) taken up again` : "",
  ].filter(Boolean);
  if (done.length) {
    console.log(`[dm] after the restart: ${done.join("; ")}`);
  }
  return recovery;
}

// No process owns a 'running' AI turn once the one running it has stopped:
// its model call and its queue job died with it. Left alone, such a turn
// refuses Retry as already being worked on, and the next player action
// reaps it ten minutes on (failStaleRunningTurns), silently and behind a
// newer turn, so Retry is refused again as the story having moved on, and a
// physical roll it was resuming with is never narrated. So the
// storyteller's turn gets the notice finalize writes for a turn that
// failed, with the link that offers the lead Retry, and the retry hands on
// the answers of the roll cards already in (src/lib/dm/retry-turn.ts).
//
// A turn with no conversation (a monster pass a person delegated) has
// nothing to retry and is closed as failed without a notice, as is a turn
// at a table no longer playing. An agent program's turn is left alone: the
// program outlives the restart and its next call carries on with it.
function haltInterruptedTurns(): number {
  let halted = 0;
  for (const turn of listRunningAiTurns()) {
    if (isAgentTurn(turn)) {
      continue;
    }
    const storyteller = turn.conversation[0]?.role === "system";
    if (storyteller && getCampaignById(turn.campaignId)?.status === "active") {
      haltDmTurn(turn.campaignId, turn, RESTART_HALT);
      halted += 1;
      continue;
    }
    turn.status = "failed";
    saveDmTurn(turn);
  }
  return halted;
}

// The resume a table's last roll queued lived in the queue's memory, so a
// restart before it ran (another job held the queue, or the X-card or a
// break was up) left the turn parked with every roll in and nothing left to
// enter: submitting again is refused as already resolved, and Retry as
// waiting on dice. The table's newest AI turn is resumed now, as the roll
// would have resumed it, behind any X-card or break restored above;
// resumeDmTurn's own checks make a second run a no-op. An older one the story has moved past (a newer
// AI turn narrated since) is failed instead, with no model call and no
// notice, the same "moved on" a retry is refused with: its roll was
// published and applied when it was entered, and narrating it now would
// land in a later scene. That also stops the row reading as a table waiting
// on dice, which held the player-webhook state and the rollback warning.
//
// A turn with no conversation (a monster pass a person delegated) has no
// model to hand its rolls to: they already applied what they apply, so it
// closes as done, as resumeDmTurn closes a turn at a table a person runs.
function resumeOrphanedParkedTurns(): { resumed: number; closed: number } {
  let resumed = 0;
  let closed = 0;
  for (const orphan of listOrphanedParkedTurns()) {
    const turn = getDmTurn(orphan.id);
    if (!turn) {
      continue;
    }
    if (turn.conversation.length && getLatestAiTurnId(orphan.campaignId) === orphan.id) {
      restoreNarration(turn);
      enqueueDmJob(orphan.campaignId, () => resumeDmTurn(orphan.campaignId, orphan.id), { kind: "turn" });
      resumed += 1;
      continue;
    }
    turn.status = turn.conversation.length ? "failed" : "done";
    saveDmTurn(turn);
    closed += 1;
  }
  return { resumed, closed };
}

// The place a parked turn's narration holds in the transcript was in memory
// (src/lib/dm/narration-slot.ts), and so was the turn owed to a line posted
// while it waited (src/lib/dm/loop.ts). A turn still parked gets both back
// from its row: a line posted before the restart, or after it, then stands
// under that narration and is answered by the turn after it, as with no
// restart. Only the storyteller's turn, and only while its narration is
// still to come: a turn the enemy-turn backstop parked has told its own
// (src/lib/dm/backstop-calls.ts), and nothing would fill a place held for it.
function restoreNarration(turn: DmTurn) {
  if (turn.conversation[0]?.role !== "system" || backstopTurn(listPendingForTurn(turn.id))) {
    return;
  }
  if (restoreNarrationSlot(turn.campaignId, turn.id)) {
    oweTurnAfterRestart(turn.campaignId);
  }
}

// The turns still waiting on a card or a stop. One the story has moved past
// (a newer AI turn answered since) holds no place: its card is stale.
function restoreWaitingNarrations() {
  for (const parked of listWaitingParkedTurns()) {
    const turn = getLatestAiTurnId(parked.campaignId) === parked.id ? getDmTurn(parked.id) : null;
    if (turn) {
      restoreNarration(turn);
    }
  }
}

// A line whose turn had no row yet when the process stopped: still in the
// queue behind other work (a chapter closing, the arc being planned), or in
// its own opening reads. The queue and the "turn requested" mark were memory,
// and everything above reads the turns table, so nothing was halted, no
// notice offered Retry, the status read idle and the line was answered only
// if somebody posted again (audit 2026-12-06, E7). The turn is asked for
// again, through the door the post itself used (src/lib/dm/loop.ts), whose
// own guards still hold: a table a person runs, a workshop, a turn already
// asked for. Behind a raised X-card it waits at the gate, as any turn does.
//
// Only a table that is playing and owes the line an answer now:
//   - not on a break or between sessions, where nobody is being answered;
//   - not one that waits for everyone: its own rule holds the line until the
//     table has answered or its time is up, and a wait already past its
//     deadline fires as the server starts (table-wait.ts rearmTableWaits);
//   - not while the floor is held for the lead or a spotlight still waits on
//     someone it names: the release asks for the turn;
//   - not with a turn in flight: one resumed above or still parked on dice
//     answers for itself (restoreNarration), and an agent program's goes on.
// And only a line no turn has read: one posted before the newest AI turn
// began was in that turn's prompt, and a turn that then failed has its
// notice and Retry, while one that answered in private owes nothing more.
// How old a line may be and still be answered at boot. The turn is asked for
// so a line sent just before the process went is not left under an idle GM;
// a day covers an app closed overnight. A line older than that belongs to a
// table nobody is sitting at: on a server of many campaigns the first boot
// would otherwise spend a model turn on each one left that way, and the
// player's next post asks for the turn as it always has.
const LOST_TURN_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function lostItsTurn(campaignId: string): boolean {
  const campaign = getCampaignById(campaignId);
  if (!campaign || !runsAiTurns(campaign) || tableBreakOn(campaignId) || sessionHoldOn(campaignId) || waitsForTable(campaign)) {
    return false;
  }
  if (campaign.floor.mode === "hold" || campaign.floor.mode === "spotlight" || dmQueueDepth(campaignId) > 0) {
    return false;
  }
  const newest = getLatestAiTurnState(campaignId);
  if (newest?.inFlight) {
    return false;
  }
  const lines = listRecentMessages(campaignId, 20);
  const line = lines.findLast((entry) => entry.authorType !== "system");
  if (!line || Date.now() - Date.parse(line.createdAt) > LOST_TURN_MAX_AGE_MS) {
    return false;
  }
  return lineAwaitsGm(lines) && (!newest || line.createdAt > newest.createdAt);
}

function askForLostTurns(): number {
  let asked = 0;
  for (const campaignId of listActiveCampaignIds()) {
    if (lostItsTurn(campaignId) && requestDmTurn(campaignId)) {
      asked += 1;
    }
  }
  return asked;
}
