// The board put right after a call, at the door every caller shares (the AI's
// turn, the console, a connected program): what follows from where creatures
// stand and what they are now, which no one call owns.

import { getBattleMapForEncounter } from "@/lib/db/battle-maps";
import { getCampaignById } from "@/lib/db/campaigns";
import { getActiveBoard } from "@/lib/db/encounters";
import { settlePetTokens } from "@/lib/dm/pet-token";
import { callToHeel } from "@/lib/dm/pet-walk";
import { settleSqueezing } from "@/lib/dm/token-state";
import { publishEphemeral } from "@/lib/events";

// What the pets that went with their owners met on the way, and where each
// stood before it, for the walk its owner may take back.
export function settleBoard(campaignId: string): ReturnType<typeof callToHeel> {
  const campaign = getCampaignById(campaignId);
  const board = getActiveBoard(campaignId);
  const map = board ? getBattleMapForEncounter(board.id) : null;
  const changed = map ? settlePetTokens(map) : false;
  const went = campaign && map ? callToHeel(campaign) : { notes: [], moved: [] };
  settleSqueezing(campaignId);
  if (changed) {
    publishEphemeral(campaignId, "battle_map_updated", {});
  }
  return went;
}
