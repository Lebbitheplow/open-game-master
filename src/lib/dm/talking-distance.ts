// Where a fight opens when the story gave no distance and the enemy was in
// conversation with the party: at talking distance. A man who had sat on the
// step beside them, and a captain the party was bargaining with, opened 55 and
// 65 feet off, the board's own default, so every first round went on walking
// (arc run 2027-01-01). The reader of the opening reports a distance only
// where the words hold one (fight-placement-logic.ts), and two people talking
// is no distance in words.

import type { Campaign } from "@/lib/db/campaigns";
import { listRecentMessages } from "@/lib/db/messages";
import { isNarration } from "@/lib/dm/ooc-question";
import { npcsBesideParty } from "@/lib/dm/party-npcs-fight";

export const TALKING_FEET = 10;
// An exchange is the last two things the GM told, and what was said between.
const TOLD = 2;
const LOOK_BACK = 60;
const QUOTED = /["“”„«»「『]/u;

// The distance a fight with these people of the Cast opens at, or undefined
// where nothing says they were close: somebody walking or held with the party,
// or somebody who spoke in the last exchange while the party spoke too.
export function talkingFeet(campaign: Campaign, foeNpcIds: readonly string[]): number | undefined {
  if (!foeNpcIds.length) {
    return undefined;
  }
  if (npcsBesideParty(campaign, "").some((npc) => foeNpcIds.includes(npc.id))) {
    return TALKING_FEET;
  }
  const messages = listRecentMessages(campaign.id, LOOK_BACK);
  const told = messages.flatMap((message, index) => (isNarration(message) ? [index] : [])).slice(-TOLD);
  if (!told.length) {
    return undefined;
  }
  const exchange = messages.slice(told[0]);
  const spoke = exchange.some((message) => message.speech.some((line) => line.speaker.kind === "npc" && foeNpcIds.includes(line.speaker.id)));
  const answered = exchange.some((message) => message.authorType === "player" && !message.content.startsWith("(ooc)") && QUOTED.test(message.content));
  return spoke && answered ? TALKING_FEET : undefined;
}
