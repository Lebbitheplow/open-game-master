// What the parts of a DM turn share: the campaign and sheets it runs on, the
// calls it has made, the lines its players wrote and the narration before it.
import type { DirectQuestion } from "@/lib/dm/direct-npc-question";
import { saidAloud } from "@/lib/dm/ooc-question";
import { getCampaignById, listMembers, type Campaign } from "@/lib/db/campaigns";
import { getDmTurn, type DmTurn } from "@/lib/db/dm-turns";
import { tableAuthors } from "@/lib/db/homebrew";
import { languagesOnShelves } from "@/lib/language/table-dictionaries";
import { listRecentMessages, toldMessages, type CampaignMessage } from "@/lib/db/messages";
import { getRoll, listRecentRolls, type StoredRoll } from "@/lib/db/rolls";
import { listSheets } from "@/lib/db/sheets";
import { listNpcs } from "@/lib/db/npcs";
import { heldRollUserIds } from "@/lib/dice/held-rolls";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { isNarration, isOocAnswer } from "@/lib/dm/ooc-question";
import type { TurnLine } from "@/lib/dm/left-out-logic";
import type { ParsedToolCall } from "@/lib/dm/rolls";
import { collectExchanges } from "@/lib/dm/engine-boundary";
import { REPEAT_LOOKBACK } from "@/lib/dm/narration-tidy-logic";
import { companionQuestionOnly } from "@/lib/dm/dialogue-turn-logic";
import type { TurnCall } from "@/lib/dm/intent-logic";
import { elsewhereBySheet, sceneHistory } from "@/lib/dm/party-split";
import { MUTATION_TOOL_NAMES } from "@/lib/dm/mutations";
import { ENCOUNTER_TOOL_NAMES } from "@/lib/dm/encounter-tools";
import { heroFell } from "@/lib/characters/fallen-logic";

export const MUTATION_NAMES = new Set<string>(MUTATION_TOOL_NAMES);
export const ENCOUNTER_NAMES = new Set<string>(ENCOUNTER_TOOL_NAMES);

export type TurnContext = {
  campaign: Campaign;
  sheets: CharacterSheet[];
  sheetsById: Map<string, CharacterSheet>;
  directQuestion?: DirectQuestion | null;
  realDiceUserIds: Set<string>;
};

export function loadContext(campaign: Campaign): TurnContext {
  const sheets = listSheets(campaign.id);
  const members = listMembers(campaign.id);
  const realDiceUserIds = heldRollUserIds(campaign.gameSettings.dicePolicy, members);
  return {
    campaign,
    sheets,
    sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])),
    realDiceUserIds,
  };
}

// The rolls the prompt lists as recent (prompt.ts RECENT_ROLLS_HEADING), and
// so the ones a reply may tell again.
export function recentRollsShown(campaignId: string): StoredRoll[] {
  return listRecentRolls(campaignId, 8).filter((roll) => roll.visibility !== "secret").slice(-5);
}

// Every roll the turn has recorded so far: those its own calls made, and
// those written straight to its stored row with no call holding the turn
// (src/lib/dm/roll-record.ts).
export function turnRolls(turn: DmTurn): StoredRoll[] {
  const ids = new Set([...turn.rollIds, ...(getDmTurn(turn.id)?.rollIds ?? [])]);
  return [...ids].map((id) => getRoll(id)).filter((roll): roll is StoredRoll => roll !== null);
}

// Every tool the turn has called so far, from its conversation.
export function calledToolNames(conversation: DmTurn["conversation"]): string[] {
  return collectExchanges(conversation).map((exchange) => exchange.name).filter(Boolean);
}

export function argsObject(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

// The calls the turn has made, with their arguments and the engine's
// answers, and the calls of the reply being read, which have not run yet.
export function turnCalls(conversation: DmTurn["conversation"], pending: readonly ParsedToolCall[]): TurnCall[] {
  return [
    ...collectExchanges(conversation)
      .filter((exchange) => exchange.name)
      .map((exchange) => ({ name: exchange.name, args: argsObject(exchange.arguments), result: exchange.result })),
    ...pending.map((call) => ({ name: call.name, args: argsObject(call.rawArguments), result: null })),
  ];
}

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

// What each character's player wrote in character this turn, before it
// began, under the character's name, and whether it was said aloud
// (left-out-logic.ts). Table talk is no move, and a card is the engine's to
// answer.
export function turnLines(context: TurnContext, turn: DmTurn): TurnLine[] {
  const began = Date.parse(turn.createdAt);
  return playerLinesSinceDm(context.campaign.id).flatMap((message) => {
    const sheet = message.characterId ? context.sheetsById.get(message.characterId) : undefined;
    return sheet && !message.intent && !isOocAnswer(message.content) && Date.parse(message.createdAt) <= began
      ? [{ name: sheet.name, content: message.content, spoken: saidAloud(message.content) }]
      : [];
  });
}

// Whether this turn is only a question the players put to a companion who
// is in the scene (dialogue-turn-logic.ts). Never a turn that owes a tool
// call whatever the words say: a card played from the Hand beside the
// question (left out of the lines, it went to a model that was not
// thinking), a whisper waiting for its private answer, a roll the turn is
// held on. Nor a question to a companion who fell, is a summon or is
// elsewhere, as the direct-question path has it: they do not stand there to
// answer.
export function companionQuestionTurn(context: TurnContext, turn: DmTurn): boolean {
  if (turn.playerWhisperIds.length || turn.rollIds.length) {
    return false;
  }
  const began = Date.parse(turn.createdAt);
  const lines = playerLinesSinceDm(context.campaign.id).filter((line) => Date.parse(line.createdAt) <= began);
  if (lines.some((line) => line.intent)) {
    return false;
  }
  const elsewhere = elsewhereBySheet(context.campaign.id, context.sheets);
  return companionQuestionOnly(
    lines.map((line) => line.content),
    context.sheets.filter((sheet) => sheet.isCompanion && !sheet.summon && !heroFell(sheet) && !elsewhere.has(sheet.id)).map((sheet) => sheet.name),
    context.campaign.gameSettings.tableLanguage,
  );
}

// The lines a character's player posted this turn, before it began.
export function linesOf(context: TurnContext, turn: DmTurn, characterId: string): CampaignMessage[] {
  const began = Date.parse(turn.createdAt);
  return playerLinesSinceDm(context.campaign.id).filter((message) => message.characterId === characterId && Date.parse(message.createdAt) <= began);
}

// The tool list each running turn's calls were last sent (runAdvance). A
// call of the turn that must only write prose (the tool-leak rescue, the
// guard's rewrite, the out-of-character answer) sends the same list with
// toolChoice "none" rather than none at all: the tools ride in the prompt's
// first message, and a local narrator (llama.cpp) that read the prompt
// without them reads it all again, and again on the next turn (measured on
// a BC-250, 2026-10-25: 38 s for the rescue and 97 s for the turn after it,
// with the list kept in both cases 0.5 s). The model is still told not to
// call anything, and a call it makes anyway is dropped as before.
const toolsSentByTurn = new Map<string, unknown[]>();
export function rememberToolsSent(turnId: string, tools: unknown[]): void {
  toolsSentByTurn.set(turnId, tools);
}
export function forgetToolsSent(turnId: string): void {
  toolsSentByTurn.delete(turnId);
}
export function proseOnlyTools(turnId: string): unknown[] {
  return toolsSentByTurn.get(turnId) ?? [];
}

// The GM's newest passages, oldest first, that a reply is held against
// (narration-tidy-logic.ts repeatsEarlierNarration).
export function recentGmNarrations(campaignId: string): string[] {
  const passages = listRecentMessages(campaignId, REPEAT_LOOKBACK * 4)
    .filter((message) => message.authorType === "dm")
    .slice(-REPEAT_LOOKBACK);
  // As they were told: a new reply is held against the GM's own words.
  return toldMessages(passages).map((message) => message.content);
}

// What the table itself writes, for the foreign script check
// (narration-tidy-logic.ts withoutForeignScript): the names of its heroes and
// its people and its own languages (a line whose label was taken for a slip
// lost it, and its words went out to everyone), and the lines its players wrote
// lately with the premise they play. A script found there is theirs, never the
// model's slip.
export function tableSpelling(campaign: Campaign): { names: string[]; written: string[] } {
  return {
    names: [...listSheets(campaign.id).map((sheet) => sheet.name), ...listNpcs(campaign.id).map((npc) => npc.name), ...languagesOnShelves(tableAuthors(campaign.id)).map((entry) => entry.name)],
    written: [
      ...listRecentMessages(campaign.id, 60)
        .filter((message) => message.authorType === "player")
        .map((message) => message.content),
      campaign.description,
      campaign.scene,
    ].filter(Boolean),
  };
}

// Every message of the GM's last stretch of the story, for the paragraph
// check (narration-tidy-logic.ts withoutRepeatedParagraphs): a paragraph
// pasted from a scene's early turns lies far beyond the newest eight.
const PARAGRAPH_WINDOW = 40;
export function recentGmMessages(campaignId: string): string[] {
  const passages = listRecentMessages(campaignId, PARAGRAPH_WINDOW * 4)
    .filter((message) => message.authorType === "dm")
    .slice(-PARAGRAPH_WINDOW);
  // As they were told, or a paragraph with a line in a language of the world
  // was never known again.
  return toldMessages(passages).map((message) => message.content);
}
