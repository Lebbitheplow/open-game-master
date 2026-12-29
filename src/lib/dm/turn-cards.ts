// The cards the players sent from the Hand since the GM last spoke: which the
// engine resolves itself, which are still to settle, and which go back.
import { spellMechanicsFor } from "@/lib/content";
import type { DmTurn } from "@/lib/db/dm-turns";
import { markCardReturned, type CampaignMessage } from "@/lib/db/messages";
import { publishPersisted } from "@/lib/events";
import type { DmCallResult } from "@/lib/dm/model";
import { directContextFor } from "@/lib/dm/direct-context";
import { DIRECT_CALL_ID_PREFIX, directCardCalls, intentNeedsTool, returnReason, type MessageIntent, type PlayedCard, type TurnCall } from "@/lib/dm/intent-logic";
import { cardStillDue } from "@/lib/dm/direct-card-logic";
import { cardMoment } from "@/lib/dm/intent-check";
import type { SpellMech } from "@/lib/srd/spell-mech-types";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { playerLinesSinceDm, turnRolls, type TurnContext } from "@/lib/dm/turn-context";
import { typedFeatureCall } from "@/lib/dm/typed-features";

// A card's spell mechanics when the content knows them: the resolution names
// the spell's tool and tells a slot spent from a spell cast; the area keeps a
// Fireball aimed at one creature with the model.
function cardMech(context: TurnContext, intent: MessageIntent): SpellMech | null {
  const spell = intent.card === "spell" || intent.card === "reaction" ? intent.spell : undefined;
  return spell ? (spellMechanicsFor({ spell, userIds: spellAuthorsFor(context.campaign) })?.mech ?? null) : null;
}

// A player message's card as the turn answers it, with how its spell
// resolves when the content knows it.
function playedCard(context: TurnContext, message: CampaignMessage & { intent: MessageIntent }): PlayedCard {
  const sheet = message.characterId ? context.sheetsById.get(message.characterId) : undefined;
  return {
    intent: message.intent,
    characterId: message.characterId ?? null,
    name: sheet?.name ?? "The player",
    resolution: cardMech(context, message.intent)?.resolution ?? null,
    messageId: message.id,
  };
}

// The cards behind the actions this turn answers: the player messages since
// the DM last spoke that came from the Hand as an attack or a cast.
// A card the GM already resolved as played from the console (issue 685,
// src/lib/dm/resolve-card.ts) is answered: an AI turn under cover neither
// plays it again nor chases it.
export function cardsPlayed(context: TurnContext): PlayedCard[] {
  return playerLinesSinceDm(context.campaign.id).flatMap((message) =>
    message.intent && !message.cardResolvedAt && !message.cardReturned && intentNeedsTool(message.intent) ? [playedCard(context, { ...message, intent: message.intent })] : [],
  );
}

// The short form of a message id a direct card's call carries in its own id
// (cardReply), and the messages whose cards the engine played that way.
const cardCallKey = (messageId: string) => messageId.replace(/-/g, "").slice(0, 12);
export const directCardKey = (id: string | undefined) => (id?.startsWith(DIRECT_CALL_ID_PREFIX) ? id.slice(DIRECT_CALL_ID_PREFIX.length).split("_")[0] : null);
function directlyPlayed(conversation: DmTurn["conversation"]): Set<string> {
  const keys = new Set<string>();
  for (const message of conversation) {
    for (const raw of Array.isArray(message.tool_calls) ? message.tool_calls : []) {
      const id = (raw as { id?: unknown }).id;
      if (typeof id === "string" && id.startsWith(DIRECT_CALL_ID_PREFIX)) {
        keys.add(id.slice(DIRECT_CALL_ID_PREFIX.length).split("_")[0]);
      }
    }
  }
  return keys;
}

// Whether the engine played one of the turn's cards itself and dice were
// thrown for it: the reply then tells that roll, whatever it reads like.
export const cardRolledHere = (turn: DmTurn): boolean => directlyPlayed(turn.conversation).size > 0 && turnRolls(turn).length > 0;

// The cards the turn must carry out or give back (issue 570): every attack,
// spell and reaction card it answers, and any card the engine played
// straight from the Hand, whose call can come back for a retry. Only lines
// posted before the turn began: a card played while it narrates is the
// next turn's.
export function cardsToSettle(context: TurnContext, turn: DmTurn): PlayedCard[] {
  const direct = directlyPlayed(turn.conversation);
  const began = Date.parse(turn.createdAt);
  return playerLinesSinceDm(context.campaign.id).flatMap((message) => {
    if (!message.intent || message.cardResolvedAt || message.cardReturned || Date.parse(message.createdAt) > began) {
      return [];
    }
    return intentNeedsTool(message.intent) || direct.has(cardCallKey(message.id)) ? [playedCard(context, { ...message, intent: message.intent })] : [];
  });
}

// The cards no call carried out go back to their players: each one's line
// says why, for every seat at once (issue 570).
export function giveCardsBack(campaignId: string, cards: readonly PlayedCard[], calls: readonly TurnCall[]): void {
  for (const card of cards) {
    const updated = card.messageId ? markCardReturned(card.messageId, returnReason(card, calls)) : null;
    if (updated) {
      publishPersisted(campaignId, "message_updated", { message: updated });
    }
  }
}

// The cards the engine resolves before the narrator is asked: every player
// message since the DM last spoke that came from the Hand with every choice
// made (directCardCall), in the order they were played. The Hand posts a
// card with its own sentence and nothing
// more, so no free text rides with it that the model would have to weigh
// ("only if he draws first" is typed, and a typed line carries no card).
// A casting shared out among creatures is one call each (directCardCalls),
// numbered after the first so every call keeps its own id.
type DirectCard = { messageId: string; index: number; name: string; args: Record<string, unknown> };
export function directCards(context: TurnContext): DirectCard[] {
  const authors = spellAuthorsFor(context.campaign);
  return playerLinesSinceDm(context.campaign.id).flatMap((message) => {
    // A limited feature used in plain words is a card in all but the tap.
    const typed = typedFeatureCall(context, message);
    if (typed) {
      return [{ messageId: message.id, index: 0, ...typed }];
    }
    if (!message.intent || !message.characterId || message.cardResolvedAt || message.cardReturned) {
      return [];
    }
    const calls = directCardCalls(message.intent, message.characterId, directContextFor(context.campaign.id, message.intent, authors, message.characterId));
    return (calls ?? []).map((call, index) => ({ messageId: message.id, index, ...call }));
  });
}

// The cards a stopped turn left behind that the fight has since moved past
// (issue 931): read as the player lines since the GM last spoke, a round-1
// off-hand card was rolled in round 2 after the lead skipped its turn. They go
// back to their players before the turn reads them, on the line the table
// sees and in the history the prompt is built from, so nothing plays them.
const STALE_CARD_REASON = "The fight moved on before the GM answered it, so it was not played and nothing was spent. Play it again if it still fits.";
export function returnStaleCards(campaignId: string, history: CampaignMessage[]): void {
  const now = cardMoment(campaignId);
  for (const message of playerLinesSinceDm(campaignId)) {
    if (!message.intent || message.cardResolvedAt || message.cardReturned || cardStillDue(message.intent, now)) {
      continue;
    }
    const updated = markCardReturned(message.id, STALE_CARD_REASON);
    if (!updated) {
      continue;
    }
    publishPersisted(campaignId, "message_updated", { message: updated });
    const at = history.findIndex((entry) => entry.id === message.id);
    if (at >= 0) {
      history[at] = updated;
    }
  }
}

// The reply the turn loop reads for the direct cards, shaped as the model's
// own would be: their tool calls and no prose, so the engine runs them in
// order, echoes each with its result, and the next call narrates from the
// results.
export function cardReply(cards: DirectCard[]): DmCallResult {
  return {
    message: {
      content: "",
      tool_calls: cards.map((card) => ({
        id: `${DIRECT_CALL_ID_PREFIX}${cardCallKey(card.messageId)}${card.index ? `_${card.index}` : ""}`,
        type: "function",
        function: { name: card.name, arguments: JSON.stringify(card.args) },
      })),
    },
    finishReason: "tool_calls",
  };
}
