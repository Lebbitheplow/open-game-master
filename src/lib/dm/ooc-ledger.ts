// The dice the table has seen, for an out-of-character answer (full arc run
// 2026-12-28, #58). Asked whether an Eldritch Blast had thrown its second
// beam, the GM answered that "the server's log shows the second beam was
// rolled"; one attack had been. The turn's prompt lists five recent rolls, and
// nothing said that they were all there was. Only what every seat may see: a
// roll behind the screen is not for this answer.
import { listRecentRolls } from "@/lib/db/rolls";
import { getSheetById } from "@/lib/db/sheets";
import { partyLevelFacts } from "@/lib/dm/story-xp";
import { rollerName } from "@/lib/roll-labels";

const SHOWN = 14;

// What the record says for an answer out of character: the heroes' levels (a
// question about one was answered from the story's own pace, and wrong), and
// the dice.
export function oocLedger(campaignId: string): string {
  return [partyLevelFacts(campaignId), seenDice(campaignId)].filter(Boolean).join("\n");
}

function seenDice(campaignId: string): string {
  const rolls = listRecentRolls(campaignId, SHOWN * 2).filter((roll) => roll.visibility === "public").slice(-SHOWN);
  if (!rolls.length) {
    return "";
  }
  const who = (roll: (typeof rolls)[number]) => rollerName(roll, roll.characterId ? getSheetById(roll.characterId)?.name : undefined) ?? "someone";
  const said = rolls.map((roll) => `${who(roll)}, ${roll.kind.replace("_", " ")}, ${roll.detail}: ${roll.expression} = ${roll.total}${roll.success === null ? "" : roll.success ? " (success)" : " (failure)"}`);
  return `The dice the table has seen most recently, oldest first, exactly as the server rolled them: ${said.join("; ")}. If the question is about dice or what they did, answer from this list and GAME STATE only. What is not in it you cannot see: say so, and never describe a roll, a hit or a log entry that is not here.`;
}
