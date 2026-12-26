import { deliverableHidden, markFactionsHeard } from "@/lib/db/factions";
import { heardKey } from "@/lib/dm/cast-logic";
import type { Faction } from "@/lib/dm/faction-logic";
import { publishEphemeral } from "@/lib/events";

// A faction or a god the party has not heard of (Faction.hidden) is known to
// the table from the moment the table reads its name, the way a person of
// the cast is (src/lib/dm/cast.ts noteNamesHeard): in the GM's narration, a
// system line, or a fact the party holds. A word whispered to one player, a
// GM's secret and a player's own guess tell the table nothing.
export function noteFactionsHeard(campaignId: string, text: string): void {
  if (!deliverableHidden(campaignId)) return;
  factionsShown(campaignId, markFactionsHeard(campaignId, heardKey(text)));
}

// These are known from here on, by a passage or by whoever steers the story:
// every seat reads its list again, and what the party's standing had already
// earned with them, held back while they were a secret, is settled now.
export function factionsShown(campaignId: string, shown: readonly Faction[]): void {
  if (!shown.length) return;
  publishEphemeral(campaignId, "factions_updated", { at: Date.now() });
  if (!shown.some((faction) => faction.ranks.length)) return;
  // After the work in hand: the rank's own line is a table message, and the
  // passage that named them comes first.
  setImmediate(() => {
    void import("@/lib/dm/faction-ranks")
      .then((ranks) => ranks.settleShown(campaignId, shown.map((faction) => faction.id)))
      .catch((error: unknown) => {
        console.error(`[factions] ${campaignId}: ranks were not settled (${error instanceof Error ? error.message : "error"})`);
      });
  });
}
