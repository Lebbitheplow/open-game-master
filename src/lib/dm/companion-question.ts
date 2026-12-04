import { getDmTurn } from "@/lib/db/dm-turns";
import { listRecentMessages } from "@/lib/db/messages";
import { claimedBy } from "@/lib/dm/narration-slot";
import { isNarration } from "@/lib/dm/ooc-question";
import { companionCastIsOnlyAQuestion } from "@/lib/dm/companion-question-logic";
import type { Campaign } from "@/lib/db/campaigns";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { ToolError } from "@/lib/dm/tool-errors";

// A later player command belongs to the next narration, not the turn
// answering the question. Use the held place, with the turn's timestamp as
// a fallback for a resumed turn that lost its in-memory place.
export function companionQuestionRefusal(
  campaign: Campaign,
  turnId: string,
  sheet: Pick<CharacterSheet, "name">,
): ToolError | null {
  const turn = getDmTurn(turnId);
  if (turn?.actor !== "ai" || turn.campaignId !== campaign.id) {
    return null;
  }
  const seq = claimedBy(campaign.id, turnId);
  const started = Date.parse(turn.createdAt);
  const messages = listRecentMessages(campaign.id, 50).filter((line) =>
    seq !== null ? line.seq < seq : Date.parse(line.createdAt) <= started,
  );
  const words = messages.slice(messages.findLastIndex(isNarration) + 1).filter((line) =>
    line.authorType === "player" && !line.content.startsWith("(ooc)"),
  );
  const english = (campaign.gameSettings.tableLanguage ?? "english") === "english";
  return companionCastIsOnlyAQuestion(words, sheet.name, english)
    ? {
      error: `The party asked about capability, not for a cast. Have ${sheet.name} answer in their own voice, explain which options their sheet allows, and wait for a request. No spell was cast and nothing was spent.`,
      // A choice only the players can make, as the other unasked refusals
      // are (player-word.ts): the game does not say no, the call was early.
      retry: true,
    }
    : null;
}
