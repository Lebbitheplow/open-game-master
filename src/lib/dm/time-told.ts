// Carries out the rest or the hours the narration that stands told with
// nothing behind it, once the correction for it is spent (time-told-logic.ts),
// as fight-told.ts ends the fight a story ended.

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { insertFact, listActiveFacts, setFactStatus } from "@/lib/db/facts";
import { clockStood } from "@/lib/dm/claims";
import type { NarrationClaim } from "@/lib/dm/claims-logic";
import { untoldTime } from "@/lib/dm/engine-boundary";
import { normalizeSubject } from "@/lib/dm/fact-logic";
import { timeCall, timeToldNote, UNTOLD_TIME, type TimeCall } from "@/lib/dm/time-told-logic";
import { publishEphemeral } from "@/lib/events";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";

export async function settleTimeTold(
  campaign: Campaign,
  turn: DmTurn,
  sheets: readonly CharacterSheet[],
  claims: readonly NarrationClaim[],
  posts: readonly string[],
  run: (call: TimeCall) => Promise<Record<string, unknown>>,
): Promise<void> {
  let changed = false;
  for (const fact of listActiveFacts(campaign.id).filter((entry) => entry.subject === normalizeSubject(UNTOLD_TIME))) {
    setFactStatus(fact.id, "retired");
    changed = true;
  }
  const told = textKey(turn.narrationParts.join("\n\n"));
  // Only what the narration that stands still tells: the guard may have cut it.
  const claim = getActiveEncounter(campaign.id) || !clockStood(campaign.id, sheets, turn) ? null : untoldTime(claims.filter((entry) => (entry.kind === "rested" || entry.kind === "elapsed") && told.includes(textKey(entry.quote))));
  if (claim) {
    const call = timeCall(claim, posts);
    const result = call ? await run(call) : null;
    const refused = typeof result?.error === "string" ? result.error : null;
    console.warn(`[time-told] turn ${turn.id}: the story told ${claim.kind === "rested" ? `a ${claim.rest} rest` : `${claim.hours} hour(s)`} with no clock behind it after its correction; ${!call ? "the GM reads a note next turn" : refused ? `the engine refused it (${refused})` : `the server made the ${call.name} call`}`);
    if (!call || refused) {
      insertFact({ campaignId: campaign.id, category: "party", subject: UNTOLD_TIME, fact: timeToldNote(claim, refused), knownBy: "dm", source: "manual" });
      changed = true;
    }
  }
  if (changed) {
    publishEphemeral(campaign.id, "facts_updated", {});
  }
}
