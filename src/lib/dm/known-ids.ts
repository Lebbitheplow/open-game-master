// The ids a model may name in a call, and its calls with a miscopied one put
// right (id-copy-logic.ts says when an id is another's miscopy).
//
// Done where the calls are read, by the turn (turn.ts) and at the door every
// call passes (turn-tools.ts modelCallArguments), and not in each tool: a
// long id one letter off was refused by some, dropped in silence by
// request_player_input, and sent again the same way because the conversation
// kept it as it was (arc run 2026-12-28, #3).
import { getActiveEncounter, listEnemies } from "@/lib/db/encounters";
import { mendIds } from "@/lib/dm/id-copy-logic";

function knownIds(campaignId: string, sheets: readonly { id: string }[]): string[] {
  const fight = getActiveEncounter(campaignId);
  return [...sheets.map((sheet) => sheet.id), ...(fight ? listEnemies(fight.id).map((enemy) => enemy.id) : [])];
}

export function mendedArguments(campaignId: string, rawArguments: string, sheets: readonly { id: string }[]): string {
  return mendIds(rawArguments, knownIds(campaignId, sheets));
}

// A reply with the ids in its calls put right: the calls it made, and those
// it wrote out as text, which are read out of its content later.
export function mendReply(campaignId: string, reply: { content?: unknown; tool_calls?: unknown } | null | undefined, sheets: readonly { id: string }[]) {
  if (!reply) {
    return;
  }
  const ids = knownIds(campaignId, sheets);
  if (typeof reply.content === "string") {
    reply.content = mendIds(reply.content, ids);
  }
  for (const call of Array.isArray(reply.tool_calls) ? (reply.tool_calls as Array<{ function?: { arguments?: unknown } }>) : []) {
    if (typeof call?.function?.arguments === "string") {
      call.function.arguments = mendIds(call.function.arguments, ids);
    }
  }
}
