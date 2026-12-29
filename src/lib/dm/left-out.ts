// What a turn's narration passed over, kept for the next one when this one
// could no longer be asked for it (left-out-logic.ts passedOverNote): the
// GM is told which post got no answer.
import type { Campaign } from "@/lib/db/campaigns";
import { insertFact, listActiveFacts, setFactStatus } from "@/lib/db/facts";
import { FACT_MAX_CHARS, normalizeSubject } from "@/lib/dm/fact-logic";
import { passedOverNote, type TurnLine } from "@/lib/dm/left-out-logic";
import { publishEphemeral } from "@/lib/events";

export const PASSED_OVER = "Passed over last turn";

// A note lasts the one exchange it was written for, as the note of a call
// refused does (refused-calls.ts).
export function notePassedOver(campaign: Campaign, lines: readonly TurnLine[]): boolean {
  let changed = false;
  for (const fact of listActiveFacts(campaign.id).filter((entry) => entry.subject === normalizeSubject(PASSED_OVER))) {
    setFactStatus(fact.id, "retired");
    changed = true;
  }
  const note = passedOverNote(lines, FACT_MAX_CHARS);
  if (note) {
    insertFact({ campaignId: campaign.id, category: "party", subject: PASSED_OVER, fact: note, knownBy: "dm", source: "manual" });
    changed = true;
  }
  if (changed) {
    publishEphemeral(campaign.id, "facts_updated", {});
  }
  return Boolean(note);
}
