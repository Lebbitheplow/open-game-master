// The board put right after a call, at the door every caller shares (the AI's
// turn, the console, a connected program): what follows from where creatures
// stand and what they are now, which no one call owns.

import { settleSqueezing } from "@/lib/dm/token-state";

export function settleBoard(campaignId: string) {
  settleSqueezing(campaignId);
}
