import { campaignSeats, type Campaign } from "@/lib/db/campaigns";
import { getParty } from "@/lib/db/party";
import { currentAct, sagaIndexOf } from "@/lib/dm/arc-logic";
import { actHoardKey } from "@/lib/dm/hoard-logic";
import { ledgerTakenBack } from "@/lib/dm/turn-marks";
import { hasHumanDm } from "@/lib/dm/viewer";

// The ledger entry a turn that left the act's hoard keeps (hoard.ts).
export const HOARD = "treasure:hoard";

// Whether an act's hoard was left and the turn that left it still stands.
// Apart from hoard.ts, which hands it out through the sheets' own tools: the
// GM's prompt asks too, and those tools are built on the prompt.
export function hoardLeft(campaignId: string, key: string): boolean {
  return getParty(campaignId).hoards.some((entry) => entry.key === key && !(entry.turnId && ledgerTakenBack(campaignId, entry.turnId, HOARD)));
}

// Whether the act in play still has its treasure to find. Where a person runs
// the game they hand out what they like, and the plan reminds them of nothing.
export function actHoardWaits(campaign: Campaign): boolean {
  const arc = campaign.storyArc;
  return Boolean(arc) && !hasHumanDm(campaignSeats(campaign)) && !hoardLeft(campaign.id, actHoardKey(sagaIndexOf(arc!), currentAct(arc!)));
}
