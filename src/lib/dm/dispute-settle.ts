import { allocateSeq } from "@/lib/db/campaigns";
import { getDatabase } from "@/lib/db/core";
import { settleDispute, publicDispute, type RulingDispute } from "@/lib/db/disputes";
import { getCampaignMessage, insertCampaignMessage } from "@/lib/db/messages";
import { recordTurnCorrection } from "@/lib/db/turn-ledger";
import { storyNameOf } from "@/lib/characters/story-name";
import { disputeTranscriptLine } from "@/lib/dm/dispute-logic";
import { publishPersisted, publishWithSeq } from "@/lib/events";

// A disputed ruling settled: by whoever steers the story, by the table's
// vote, or by the vote's last voter leaving the table (issue 997,
// src/lib/dm/leave-table.ts). Moved here from the disputes route so both
// settle it the one way.
//
// Settling writes one system line into the transcript, so the table reads
// the outcome where the ruling was, and the narrator reads it on its next
// turn. The fix itself (undo, revert the turn) stays the steerer's call.
export function settleRuling(
  campaignId: string,
  dispute: RulingDispute,
  status: "upheld" | "overruled" | "withdrawn",
  decidedBy: string | null,
  byVote: boolean,
): { settled: RulingDispute; correctionId: string | null } | null {
  // An overruled ruling is the AI's narration ruled wrong (the issue's
  // "upheld dispute": the objection stood). Its correction ledger row
  // (issue #460) goes in with the ruling, tied to the turn that narrated
  // the passage. "Upheld" keeps the ruling: nothing was corrected.
  const { settled, correctionId } = getDatabase().transaction(() => {
    const done = settleDispute(dispute.id, status, decidedBy);
    const turnId = done && status === "overruled" ? getCampaignMessage(dispute.messageId)?.dmTurnId ?? null : null;
    return {
      settled: done,
      correctionId: turnId
        ? recordTurnCorrection({
            campaignId,
            turnId,
            attribution: "direct",
            kind: "dispute_overruled",
            messageId: dispute.messageId,
            userId: decidedBy ?? dispute.raisedByUserId,
          })
        : null,
    };
  })();
  if (!settled) {
    return null;
  }
  // The narrator reads this line on its next turn: it names the hero of
  // whoever raised it, never their account (#658).
  const raiser = storyNameOf(campaignId, dispute.raisedByUserId);
  const seq = allocateSeq(campaignId);
  const message = insertCampaignMessage({
    campaignId,
    seq,
    authorType: "system",
    glyph: "cue-bell",
    content: disputeTranscriptLine({
      status,
      raisedBy: raiser ? `${raiser}'s player` : "A player",
      reason: dispute.reason,
      byVote,
    }),
  });
  publishWithSeq(campaignId, seq, "message_added", { message });
  publishPersisted(campaignId, "ruling_resolved", { dispute: publicDispute(settled) });
  return { settled, correctionId };
}
