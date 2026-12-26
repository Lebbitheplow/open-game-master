// What a turn left refused, kept for the next one (refused-calls-logic.ts
// refusedLastTurnNote). Tool calls and their answers are dropped from the
// story's history once a turn is told, so the next turn knew nothing of a
// refusal: asked out of character why Guidance had been refused, the narrator
// concluded it had invented the refusal (arc run 2026-12-26, cap 0077).
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { insertFact, listActiveFacts, setFactStatus } from "@/lib/db/facts";
import { FACT_MAX_CHARS, normalizeSubject } from "@/lib/dm/fact-logic";
import { refusedLastTurnNote } from "@/lib/dm/refused-calls-logic";
import type { TurnCall } from "@/lib/dm/intent-logic";
import { publishEphemeral } from "@/lib/events";

const REFUSED_LAST_TURN = "Refused last turn";

function isRefusedNote(subject: string): boolean {
  return subject === normalizeSubject(REFUSED_LAST_TURN);
}

// The note as it stands, for a reader whose prompt holds no GM facts (the
// out-of-character answer): what was refused is no secret from the table.
export function refusedNoteFor(campaignId: string): string | null {
  return listActiveFacts(campaignId).find((fact) => isRefusedNote(fact.subject))?.fact ?? null;
}

// A note lasts the one exchange it was written for, as the note of a thing
// the story moved does (item-claims.ts): each finished turn takes the last
// one away and leaves its own, if it was refused anything it never made good.
export function noteRefusedCalls(campaign: Campaign, turn: Pick<DmTurn, "id">, calls: readonly TurnCall[], known: ReadonlyArray<{ id: string; name: string }>): boolean {
  let changed = false;
  for (const fact of listActiveFacts(campaign.id).filter((entry) => isRefusedNote(entry.subject))) {
    setFactStatus(fact.id, "retired");
    changed = true;
  }
  const note = refusedLastTurnNote(calls, known, FACT_MAX_CHARS);
  if (note) {
    insertFact({ campaignId: campaign.id, category: "party", subject: REFUSED_LAST_TURN, fact: note, knownBy: "dm", source: "manual" });
    changed = true;
  }
  if (changed) {
    publishEphemeral(campaign.id, "facts_updated", {});
  }
  return Boolean(note);
}
