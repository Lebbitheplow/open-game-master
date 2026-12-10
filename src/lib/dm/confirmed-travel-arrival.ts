import type { Campaign } from "@/lib/db/campaigns";
import { getCurrentLocation } from "@/lib/db/locations";
import { listMessagesBefore, type CampaignMessage } from "@/lib/db/messages";
import { movedParty, type GuardMessage } from "@/lib/dm/engine-boundary";
import { tableT } from "@/lib/dm/lend-character";
import { saidAloud } from "@/lib/dm/ooc-question";
import { trimUnconfirmedArrival } from "@/lib/language/text-logic";

export function withoutUnconfirmedArrival(text: string, playerLine: string, actual: string | null, language: string, notice: string): string {
  return saidAloud(playerLine) || playerLine.startsWith("(ooc)")
    ? text
    : trimUnconfirmedArrival(text, playerLine, actual, language, notice);
}

// The newest player line the narration at `seq` answered: the last one after
// the GM's narration before it.
function answeredLine(campaignId: string, seq: number): CampaignMessage | null {
  const before = listMessagesBefore(campaignId, seq, 40).messages;
  const lastDm = before.findLastIndex((message) => message.authorType === "dm");
  return before.slice(lastDm + 1).findLast((message) => message.authorType === "player") ?? null;
}

// A reroll's take and a continuation are told after the turn with no tools,
// so nothing they tell can move the party: an arrival either one tells that
// the turn did not make is held to the map as the turn's own narration is
// (turn.ts finalize). Without this a reroll of a turn that stayed put could
// stand the party at the harbour the map never reached: the guard of PR 1294
// covered only the first take (issue 1315).
export function takeWithoutUnconfirmedArrival(
  campaign: Campaign,
  message: Pick<CampaignMessage, "seq">,
  conversation: readonly GuardMessage[],
  text: string,
): string {
  if (movedParty(conversation)) {
    return text;
  }
  const line = answeredLine(campaign.id, message.seq);
  return line
    ? withoutUnconfirmedArrival(
        text,
        line.content,
        getCurrentLocation(campaign.id)?.name ?? null,
        campaign.gameSettings.tableLanguage,
        tableT(campaign)("The change of location has not been confirmed on the map."),
      )
    : text;
}
