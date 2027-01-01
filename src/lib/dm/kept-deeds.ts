// What a player said their hero does in the post that set a fight off, kept
// for that hero's first turn. The post is answered by start_encounter, the
// initiative is rolled, and only the hero up first acts on it: the others'
// words were older than the narration by the time their turns came, so "I cast
// Hex on the captain" was refused as said before the fight, or read as nothing
// said at all, and nobody told the player (arc run 2026-12-28, G30 and G110).
//
// Kept on the fight as the ids of the player's own messages, so what counts is
// what they wrote, read again against the fight as it then stands: a deed
// whose foe has fallen declares nothing any more. The other half, which
// decides what is kept, is fight-deeds.ts. Reads the database only.

import { getActiveEncounter, type Encounter } from "@/lib/db/encounters";
import { listRecentMessages, type CampaignMessage } from "@/lib/db/messages";
import { isNarration } from "@/lib/dm/ooc-question";
import { clipText } from "@/lib/language/text-logic";

// How far back the post that opened the fight can lie by a hero's first turn.
const LOOK_BACK = 200;
// A surprised hero takes their first turn in the second round. Past it the
// fight is another one than the post was written for.
const LAST_ROUND = 2;
const SHOWN = 160;

type Spent = Pick<NonNullable<Encounter["turnBudget"]>, "actionUsed" | "bonusUsed" | "attacksMade">;

const untouched = (budget: Spent | null) => !budget || (!budget.actionUsed && !budget.bonusUsed && !budget.attacksMade);

// The player's lines kept for this hero, or none: on their own first turn
// only, and until the GM has answered them (something spent, and the story
// told since).
export function keptLines(campaignId: string, characterId: string): CampaignMessage[] {
  const encounter = getActiveEncounter(campaignId);
  const ids = encounter?.legendary.kept?.[characterId];
  if (!encounter?.orderReady || !ids?.length || encounter.round > LAST_ROUND) {
    return [];
  }
  const current = encounter.order[encounter.turnIndex];
  if (current?.kind !== "pc" || current.characterId !== characterId) {
    return [];
  }
  const messages = listRecentMessages(campaignId, LOOK_BACK);
  const budget = encounter.turnBudget?.ownerId === characterId ? encounter.turnBudget : null;
  const lines = messages.filter((message) => ids.includes(message.id));
  const told = after(messages, lines).some(isNarration);
  // Cards played and nothing else said: a potion's bonus action leaves the
  // plan where it was, and only the action it needed being gone ends it.
  const since = saidAfter(messages, characterId, lines);
  const spent = since.length && since.every((line) => line.intent?.card) ? Boolean(budget?.actionUsed || budget?.attacksMade) : !untouched(budget);
  return told && spent ? [] : lines;
}

const after = (messages: CampaignMessage[], lines: readonly Pick<CampaignMessage, "id">[]) =>
  messages.slice(messages.findLastIndex((message) => lines.some((line) => line.id === message.id)) + 1);

// What the hero's player has put in since those lines, cards included. A
// reaction answers somebody else's turn, and a card handed back never was.
const saidAfter = (messages: CampaignMessage[], characterId: string, lines: readonly Pick<CampaignMessage, "id">[]) =>
  after(messages, lines).filter(
    (message) => message.authorType === "player" && message.characterId === characterId && !message.content.startsWith("(ooc)") && message.intent?.card !== "reaction" && !message.cardReturned,
  );

// Whether the hero's newest line after these was a card from the Hand. A card
// is only that card: "I stow my Longbow" had the GM also play the plan from
// before the fight, which took the hero's action (arc run 2027-01-01). The
// plan then waits for the player's word, and stays kept until they give it.
export function cardSince(campaignId: string, characterId: string, lines: readonly Pick<CampaignMessage, "id">[]): boolean {
  return Boolean(saidAfter(listRecentMessages(campaignId, LOOK_BACK), characterId, lines).at(-1)?.intent?.card);
}

// The deed as the table and the GM read it back, or null.
export function keptDeed(campaignId: string, characterId: string): string | null {
  return shownDeed(keptLines(campaignId, characterId));
}

export function shownDeed(lines: readonly Pick<CampaignMessage, "content">[]): string | null {
  const said = lines.map((line) => line.content.replace(/\s+/g, " ").trim()).filter(Boolean).join(" ");
  return said ? clipText(said, SHOWN) : null;
}

// What the turn's announcement adds for the player.
export function keptForTable(campaignId: string, characterId: string): string {
  const deed = keptDeed(campaignId, characterId);
  return deed ? ` Kept from before the fight: “${deed}” Say go to do it, or say something else.` : "";
}

// What the GM reads as that turn comes: in end_turn's result, and in GAME
// STATE for as long as it holds. `waits`: a card was played since (cardSince).
export function keptForGm(name: string, deed: string, waits = false): string {
  if (waits) {
    return `${name}'s player has played a card: do that card and no more. What they said before the fight waits for their word and has not happened, so play none of it: “${deed}”`;
  }
  return `${name}'s player said before the fight what ${name} does with this turn: “${deed}” It has not happened yet. Play it now with its tools, unless their newer words say otherwise.`;
}
