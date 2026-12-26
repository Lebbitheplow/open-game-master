import { getCampaignById } from "@/lib/db/campaigns";
import { getDatabase } from "@/lib/db/core";
import { recordTurnCorrection } from "@/lib/db/turn-ledger";
import {
  claimFailedDmTurn,
  getAwaitingTurn,
  getDmTurn,
  getLatestDmTurnId,
  listPendingForTurn,
  saveDmTurn,
} from "@/lib/db/dm-turns";
import { clearMessageDmTurn, findMessageForDmTurn } from "@/lib/db/messages";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { enqueueDmJob } from "@/lib/dm/queue";
import { narrationShown, takeNarrationSeq } from "@/lib/dm/narration-slot";
import { setDmStatus } from "@/lib/dm/status";
import { withoutRollMarkers } from "@/lib/dm/tool-text";
import { isLanguageNote } from "@/lib/dm/table-language-logic";
import { MAX_MODEL_CALLS, reenterDmTurn, startDmTurn } from "@/lib/dm/turn";
import { answerLandedCards } from "@/lib/dm/turn-roll-answers";
import { probeStoryWindow } from "@/lib/dm/context-retrieval";
import { storyContextTokens, storyWindowAssumed } from "@/lib/model-client";
import { isUnbuiltTurn } from "@/lib/dm/turn-halt";
import {
  assistantTextOf,
  carriedDirectorBlock,
  checkRetryEligible,
  danglingToolCallIds,
  orphanAnswersAsNews,
  retryCallIndex,
  promptOutgrown,
  rewindHaltedCall,
} from "@/lib/dm/retry-turn-logic";

// Retrying a halted DM turn. When a turn throws, finalize() writes the
// "DM ran into a problem" notice and parks the row at status 'failed' with
// its whole conversation intact: system prompt, game state, every tool call
// and every tool result. The party's action is already in the transcript, so
// the fix is to re-enter THAT turn rather than ask anyone to retype anything.
//
// Whispers: a failed turn deliberately leaves the player whispers it carried
// pending (finalize() returns before markPlayerWhispersAnswered), so the next
// turn retries them. The retry reuses the same turn row, so playerWhisperIds
// and answeredWhisperCharacterIds come back with it: ensureWhisperReplies
// only chases the senders still unanswered, and finalize() only marks the
// ones that got a reply. Eligibility also refuses a turn that is no longer
// the campaign's latest, which is what stops a newer turn and a retry from
// both answering the same whisper.

// Handed to the model on re-entry. Some tools run before turn.ts echoes the
// assistant message that called them, so a crash can leave real, applied
// changes with no trace in the conversation; the model needs to know that
// rather than redo them.
const RETRY_NOTE =
  "[System] Your last attempt at this turn was interrupted by an internal error and nothing you wrote then reached the table. Pick the scene back up and narrate it now. Some bookkeeping from that attempt may already have taken effect (a move, a recorded event, a closed beat): if a tool reports something is already done, accept it and keep going rather than repeating it.";

// userId: who asked, for the correction ledger (issue #460); left out,
// nothing is recorded.
export type RetryRequest = { campaignId: string; turnId: string; userId?: string };
export type RetryResult = { ok: true; turnId: string; correctionId?: string | null } | { ok: false; status: number; error: string };

export function requestTurnRetry(request: RetryRequest): RetryResult {
  const { campaignId, turnId } = request;
  const campaign = getCampaignById(campaignId);
  const turn = getDmTurn(turnId);
  const pendings = turn ? listPendingForTurn(turnId) : [];
  const eligibility = checkRetryEligible({
    campaignId,
    campaignActive: campaign?.status === "active",
    turn,
    latestTurnId: getLatestDmTurnId(campaignId),
    openPendingRollCount: pendings.filter((entry) => entry.status === "pending").length,
  });
  if (!eligibility.ok) {
    return eligibility;
  }
  if (!campaign) {
    // Unreachable once eligibility passed; narrows the type for the job below.
    return { ok: false, status: 404, error: "Campaign not found." };
  }

  // The claim, and the only race guard that matters: two players hitting
  // Retry at the same instant both pass the checks above, but this
  // conditional UPDATE only reports changes for one of them.
  // The claim and the correction ledger's row for the retry land together.
  const { claimed, correctionId } = getDatabase().transaction(() => {
    const taken = claimFailedDmTurn(turnId);
    return {
      claimed: taken,
      correctionId:
        taken && request.userId
          ? recordTurnCorrection({ campaignId, turnId, attribution: "direct", kind: "retry", userId: request.userId })
          : null,
    };
  })();
  if (!claimed) {
    return { ok: false, status: 409, error: "That turn is already being retried." };
  }

  // Drop the notice's turn link so the banner disappears for everyone at
  // once. If this retry fails too, finalize() writes a fresh notice carrying
  // the link again, so the affordance comes back without ever going stale.
  const notice = findMessageForDmTurn(turnId);
  if (notice) {
    const updated = clearMessageDmTurn(notice.id, turnId);
    if (updated) {
      publishPersisted(campaignId, "message_updated", { message: updated });
    }
  }

  // A turn that stopped before it had a prompt (src/lib/dm/turn-halt.ts) has
  // nothing to replay: the retry is the turn started over, which reads the
  // transcript afresh. Its row is closed; the new run makes its own.
  if (isUnbuiltTurn(claimed)) {
    claimed.status = "done";
    saveDmTurn(claimed);
    setDmStatus(campaignId, "thinking");
    enqueueDmJob(campaignId, () => startDmTurn(campaignId), { kind: "turn" });
    return { ok: true, turnId, correctionId };
  }

  // The turn as its prompt was built, before the repairs below touch it:
  // what the job decides from once it knows the narrator's window now.
  const asBuilt = {
    callIndex: claimed.callIndex,
    narrationParts: [...claimed.narrationParts],
    conversation: [...claimed.conversation],
    contextTrace: claimed.contextTrace,
  };

  // Undo the model call the crash swallowed: its narration never reached the
  // conversation, so the retried model would otherwise write that beat twice.
  const rewind = rewindHaltedCall({
    narrationParts: claimed.narrationParts,
    callIndex: claimed.callIndex,
    assistantText: withoutRollMarkers(assistantTextOf(claimed.conversation)),
  });
  claimed.narrationParts = rewind.narrationParts;
  // A turn that burned its whole call budget resumes at the forced-narration
  // call so the retry always produces prose instead of another tool loop.
  claimed.callIndex = retryCallIndex(rewind.callIndex, MAX_MODEL_CALLS);
  // A turn stored by an older build may hold a tool answer that names no
  // call, which a strict backend refuses the whole request for: that is what
  // halted it, and replayed as stored it halts the retry too (issue 1417).
  claimed.conversation = orphanAnswersAsNews(claimed.conversation);
  // A roll card whose dice landed on the halted turn was never handed on,
  // since nothing resumes a turn that failed. It is answered as a turn that
  // resumes answers it, by the same function: a plain card with its roll, a
  // card that held its whole call with what the call did. Each is listed as
  // answered, so a later resume of this turn does not answer it again. The
  // retry used to answer such a call itself, by its id and with the die
  // alone, which told the model the d20 of a held call and not its outcome
  // (issue #1073).
  answerLandedCards(claimed, pendings);
  // Repair what is left before the conversation goes back to the model: a
  // throw partway through the tool loop can persist an assistant message
  // whose tool_calls were only partly answered, and strict OpenAI-compatible
  // backends reject that shape outright.
  for (const toolCallId of danglingToolCallIds(claimed.conversation)) {
    claimed.conversation.push({
      role: "tool",
      tool_call_id: toolCallId,
      content: JSON.stringify({
        error:
          "The GM hit an internal error before this call finished. Do not call it again; continue from what you already have.",
      }),
    });
  }

  // Tool calls that ran before the crash are already applied (the party moved,
  // the event was recorded) but the conversation has no assistant echo of
  // them, so the model cannot see them. Say so plainly rather than let it
  // rediscover the same bookkeeping. Deduped: a second retry must not stack a
  // second copy of the note, which the failed call's table-language note
  // follows at a table that does not play in English.
  const lastMessage = claimed.conversation.findLast((message) => !isLanguageNote(message));
  if (lastMessage?.content !== RETRY_NOTE) {
    claimed.conversation.push({ role: "user", content: RETRY_NOTE });
  }
  saveDmTurn(claimed);

  // The narration holds its place from the click, as a turn's does from its
  // start: a line posted before the job below runs was in none of this
  // turn's prompt, so it belongs after this narration, and the turn it asks
  // for answers it. Opened only in the job (reenterDmTurn), the line took the
  // seq above the narration, the replay told the halted move under it, and
  // the follow-up turn found the GM's message last and answered nothing
  // (issue 1191).
  narrationShown(campaignId, turnId);

  setDmStatus(campaignId, "thinking");
  // Through the per-campaign serial queue like every other DM job, so a retry
  // can never run alongside a turn a player's action just started.
  enqueueDmJob(campaignId, async () => {
    // Re-read after the queue hands over: the row is the source of truth and
    // this job may have waited behind another. Anything that moved the turn
    // off 'running' (the stale reaper, a rollback) means the retry lost it.
    // The latest-turn test runs again here because dm_turns rows are only
    // created inside a queue job, so an action posted just before the Retry
    // click can have become a whole new turn while this one waited.
    const fresh = getDmTurn(turnId);
    const freshCampaign = getCampaignById(campaignId);
    if (
      !fresh ||
      fresh.status !== "running" ||
      freshCampaign?.status !== "active" ||
      getLatestDmTurnId(campaignId) !== turnId
    ) {
      abandonRetry(campaignId, turnId);
      return;
    }
    try {
      // A prompt packed against a window that has since grown, and that the
      // model never answered (issue #925), is built again from the
      // transcript rather than replayed: the per-call fit can drop lines
      // but never add back the ones the guess left out. The player's line
      // is in the transcript once and the old row is closed unnarrated, so
      // the table sees one turn; the director's steer it took rides along.
      await probeStoryWindow(freshCampaign.settings);
      const now = { tokens: storyContextTokens(freshCampaign.settings), assumed: storyWindowAssumed(freshCampaign.settings) };
      if (promptOutgrown(asBuilt, now)) {
        fresh.status = "done";
        saveDmTurn(fresh);
        // Started over from the transcript, the turn reads a line posted
        // since the click itself: the place held for this row goes.
        releaseNarrationSlot(campaignId, turnId);
        await startDmTurn(campaignId, { directorBlock: carriedDirectorBlock(asBuilt) });
        return;
      }
      await reenterDmTurn(freshCampaign, fresh);
    } catch (error) {
      // advance() finalizes its own failures, so this only catches a throw
      // from building the turn context. Without it the row would sit at
      // 'running' and the table would watch a DM that never speaks.
      console.error("[dm-retry] re-entry failed", error);
      abandonRetry(campaignId, turnId);
    }
  }, { kind: "turn" });

  return { ok: true, turnId, correctionId };
}

// Put an abandoned retry back where it found things: the turn failed (it never
// did narrate), the table not waiting on a DM that is not coming. No new
// notice is written, because the original one is still in the transcript; its
// turn link is gone, so no stale retry can be offered on a turn the story has
// passed.
function abandonRetry(campaignId: string, turnId: string) {
  const turn = getDmTurn(turnId);
  if (turn && turn.status === "running") {
    turn.status = "failed";
    saveDmTurn(turn);
  }
  releaseNarrationSlot(campaignId, turnId);
  // A turn parked on physical dice owns the status line; only the idle case is
  // ours to restore.
  setDmStatus(campaignId, getAwaitingTurn(campaignId) ? "awaiting_rolls" : "idle");
}

// The place a retry held for its narration, let go when nothing will fill
// it: the draft bubble a line posted meanwhile moved above it goes too, as a
// parked turn closed untold lets its place go (turn.ts closeUntold).
function releaseNarrationSlot(campaignId: string, turnId: string) {
  if (takeNarrationSeq(campaignId, turnId) !== null) {
    publishEphemeral(campaignId, "dm_draft_seq", { seq: null });
  }
}
