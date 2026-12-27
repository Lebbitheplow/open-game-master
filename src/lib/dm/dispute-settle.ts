import { allocateSeq } from "@/lib/db/campaigns";
import { getDatabase } from "@/lib/db/core";
import { settleDispute, publicDispute, type RulingDispute } from "@/lib/db/disputes";
import { getCampaignMessage, insertCampaignMessage } from "@/lib/db/messages";
import { recordTurnCorrection } from "@/lib/db/turn-ledger";
import { storyNameOf } from "@/lib/characters/story-name";
import { dcNamedIn, disputeTranscriptLine, type StandingCheck } from "@/lib/dm/dispute-logic";
import { setCheckMemory } from "@/lib/db/check-memory";
import { getDmTurn } from "@/lib/db/dm-turns";
import { getRoll, type StoredRoll } from "@/lib/db/rolls";
import { sheetNamesById } from "@/lib/db/sheets";
import { checkMemory } from "@/lib/dm/check-memory";
import { checkKey } from "@/lib/dm/check-memory-logic";
import { rollAbility, rollSkill } from "@/lib/roll-parts";
import { findSkill } from "@/lib/srd";
import { ABILITY_NAMES } from "@/lib/srd/legality/types";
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
  // The checks rolled under an overruled ruling stand, judged against the DC
  // the table's ruling puts them at (dispute-logic.ts standingCheckLine).
  const checks = status === "overruled" ? standingChecks(campaignId, dispute, seq) : [];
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
      checks,
    }),
  });
  publishWithSeq(campaignId, seq, "message_added", { message });
  publishPersisted(campaignId, "ruling_resolved", { dispute: publicDispute(settled) });
  return { settled, correctionId };
}

// The party's checks of the disputed turn, each with the DC the ruling puts
// it at: the one the dispute's reason names, where it names one and the turn
// rolled one check; else the DC the task stood at before the GM raised it.
// Each is marked in the table's check memory, so the same check asked again
// is answered with the roll that stands, or made as that roll was
// (check-memory.ts overruledAnswer).
function standingChecks(campaignId: string, dispute: RulingDispute, seq: number): StandingCheck[] {
  const turnId = getCampaignMessage(dispute.messageId)?.dmTurnId ?? null;
  const turn = turnId ? getDmTurn(turnId) : null;
  if (!turn) {
    return [];
  }
  const names = sheetNamesById(campaignId);
  const rolled = turn.rollIds
    .map((id) => getRoll(id))
    .filter((roll): roll is StoredRoll => roll !== null && (roll.kind === "skill_check" || roll.kind === "ability_check") && roll.characterId !== null && names.has(roll.characterId));
  if (!rolled.length) {
    return [];
  }
  const named = rolled.length === 1 ? dcNamedIn(dispute.reason) : null;
  const memory = checkMemory(campaignId);
  const checks = rolled.map((roll) => {
    const skill = rollSkill(roll);
    const ability = rollAbility(roll);
    const key = checkKey({ skill, ability });
    const at = memory.findLastIndex((memo) => memo.turnId === turn.id && memo.characterId === roll.characterId && memo.check === key);
    const judgedAt = named ?? (at >= 0 ? (memory[at].raisedFrom ?? null) : null);
    if (at >= 0) {
      memory[at] = {
        ...memory[at],
        ...(judgedAt !== null ? { dc: judgedAt, success: roll.total >= judgedAt } : {}),
        overruled: {
          seq,
          stands: judgedAt !== null,
          advantage: roll.advantage === "advantage",
          dice: roll.breakdown.terms.flatMap((term) => (term.kind === "dice" && term.sides !== 20 && term.sign > 0 ? [`${term.count}d${term.sides}`] : [])),
        },
      };
    }
    return {
      who: names.get(roll.characterId as string) ?? "Someone",
      check: skill ? `${findSkill(skill)?.name ?? skill} check` : `${ABILITY_NAMES[ability ?? ""] ?? "ability"} check`,
      total: roll.total,
      rolledAt: roll.dc,
      judgedAt,
    };
  });
  setCheckMemory(campaignId, memory);
  return checks;
}
