// The lines the players posted since the GM last narrated. Its own module, so
// a tool can read the card behind its call (card-aim.ts) without reaching the
// turn, which reaches every tool.
import { getCampaignById } from "@/lib/db/campaigns";
import { listRecentMessages, type CampaignMessage } from "@/lib/db/messages";
import { isNarration } from "@/lib/dm/ooc-question";
import { sceneHistory } from "@/lib/dm/party-split";

// The player lines this turn answers: every message since the DM last
// spoke, oldest first (issue 570: a card posted before a typed line, or two
// players' cards in a row, were left to the model, which only saw the last
// as a card). System lines are passed over, so the lines a halted turn left
// unanswered are still here for the retry.
export function playerLinesSinceDm(campaignId: string): CampaignMessage[] {
  const campaign = getCampaignById(campaignId);
  // Read as the scene reads them: a card played by someone elsewhere in a
  // split party is not this turn's to resolve (party-split-logic.ts).
  const recent = campaign ? sceneHistory(campaign, listRecentMessages(campaignId, 40)) : listRecentMessages(campaignId, 40);
  // Since the GM last narrated, not since it last spoke: an out-of-character
  // answer in the middle of a round is no reply to the moves posted before
  // it, which are still this turn's (their cards, their asked checks, the
  // lines the telling may not pass over).
  const from = recent.findLastIndex((message) => isNarration(message)) + 1;
  return recent.slice(from).filter((message) => message.authorType === "player");
}
