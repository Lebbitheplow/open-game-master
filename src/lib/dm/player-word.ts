// A player character acts on their own turn when their player says so
// (issue 17: a character that attacked with no command given). The DM turn
// that opens a character's turn often has no word from its player (another
// player pressed End Turn, a wake), and the AI used to play the turn for
// them. So for the AI DM, every call that spends a character's turn (an
// attack, a spell they cast, an action, an item, a feature) or ends it is
// refused while it is that character's own turn and their player has not
// spoken in the input this DM turn answers. An absent player's turn is the lead's to
// skip (skipCurrentTurn), not the AI's to play. Companions are the AI's to
// play, unless a player commands one (src/lib/dm/companion-command.ts): then
// it waits for them the same way. Reactions and anything off the character's
// turn never come here.
// A person at the console keeps a free hand, as with every correction
// (src/lib/dm/enemy-turn-order.ts is the same rule for enemies).

import type { DmTurn } from "@/lib/db/dm-turns";
import { getCampaignById } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { listRecentMessages } from "@/lib/db/messages";
import { getSheetById } from "@/lib/db/sheets";
import { canAct } from "@/lib/dm/can-act";
import { aiPlaysSheet, borrowerNow } from "@/lib/dm/companion-command";
import { gearLeaving, lentGearRefusal } from "@/lib/lent-character-logic";
import { claimedBy } from "@/lib/dm/narration-slot";
import { isNarration, saidAloud } from "@/lib/dm/ooc-question";
import { resolveSheetRef } from "@/lib/dm/rolls";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { ToolError } from "@/lib/dm/tool-errors";
import type { Campaign } from "@/lib/db/campaigns";
import { listEnemies } from "@/lib/db/encounters";
import { askedDeedRefusal, askedSwayRefusal, heldRefusal, onlyAsked, readPlayerWord, swaySkill, unaskedRefusal, type PlayerWord } from "@/lib/dm/player-word-logic";
import { keptWordReading, readWords } from "@/lib/dm/player-word-read";
import { LEAD_NOTE_PREFIX } from "@/lib/campaign-types";

// The character's own words since the DM last spoke, table talk and
// reactions aside. A reaction card answers a hit in somebody else's turn
// (Shield, Uncanny Dodge): it says nothing of what the character does with
// a turn of their own. Counted, the hero up next who answered a hit in the
// enemies' pass had "declared", so the AI was let play that turn for them and
// the narration's hand-off moved it on unplayed (issue 685).
//
// `until` is when the DM turn asking began: a line posted after it was not
// in the prompt that turn answers. It is the next turn's, as a card played
// while a turn narrates is (turn.ts cardsToSettle).
function ownWordsSinceDm(campaignId: string, characterId: string, until?: string) {
  return wordsSinceDm(campaignId, until).filter((message) => message.characterId === characterId);
}

// Every line since the DM last spoke. An out-of-character answer in between
// leaves the move standing.
function sinceDm(campaignId: string) {
  const messages = listRecentMessages(campaignId, 50);
  return messages.slice(messages.findLastIndex(isNarration) + 1);
}

// Every player's words since the DM last spoke, table talk and reactions
// aside (ownWordsSinceDm says why a reaction is left out).
function wordsSinceDm(campaignId: string, until?: string) {
  const began = until ? Date.parse(until) : Number.NaN;
  return sinceDm(campaignId).filter(
    (message) =>
      message.authorType === "player" &&
      !message.content.startsWith("(ooc)") &&
      message.intent?.card !== "reaction" &&
      !(Date.parse(message.createdAt) > began),
  );
}

type SpeechTurn = Pick<DmTurn, "id" | "actor" | "createdAt">;

function speechTurnWords(campaignId: string, turn: SpeechTurn) {
  if (turn.actor !== "ai") return [];
  const bound = claimedBy(campaignId, turn.id);
  const inTurn = (message: { seq: number; createdAt: string }) =>
    (bound === null || message.seq < bound) && message.createdAt <= turn.createdAt;
  // A lead's direction is an explicit exception to speech-only handling.
  if (sinceDm(campaignId).some((message) =>
    message.authorType === "system" && inTurn(message) && message.content.startsWith(LEAD_NOTE_PREFIX),
  )) return [];
  return wordsSinceDm(campaignId, turn.createdAt).filter(inTurn);
}

function isSpeechLine(message: ReturnType<typeof wordsSinceDm>[number]) {
  return message.speechOnly && !message.intent?.card;
}

// A saved composer choice, not a guess from punctuation. Used to check final
// narration only if every line the turn answers was dialogue.
export function speechOnlyWords(campaignId: string, turn: SpeechTurn) {
  const words = speechTurnWords(campaignId, turn);
  return words.every(isSpeechLine) ? words : [];
}

const TALK_READS = new Set(["read_card", "recall_story", "search_campaign_records", "search_lore"]);
// Informal informational questions need not end in a question mark (voice
// input often omits it). This supplements, not replaces, onlyAsked.
const IDEA_QUESTION = /^\s*[“„«"]?\s*(?:[^,.!?]{1,60},\s*)?(?:habt ihr|hast du|haben sie|do you have|does anyone have|any)\s+(?:(?:eine|ne|irgendeine|an|any)\s+)?(?:idee[n]?|ideas?|vorschl(?:ag|äge)|suggestions?)\b/iu;

export function speechOnlyRefusal(
  campaign: Campaign,
  turn: SpeechTurn,
  name: string,
  args: Record<string, unknown>,
  sheetsById: Map<string, CharacterSheet>,
): ToolError | null {
  if (TALK_READS.has(name)) return null;
  let words = speechTurnWords(campaign.id, turn);
  const social = name === "social_check" ||
    (name === "request_roll" && args.kind === "skill_check" && typeof args.skill === "string" && swaySkill(args.skill));
  if (!words.every(isSpeechLine)) {
    // At a multiplayer table, an actual action keeps the normal tools
    // available. It still cannot volunteer a different player's skill check.
    if (!social && name !== "group_check" && !(name === "request_roll" && args.kind === "skill_check")) return null;
    const sheets = [...sheetsById.values()];
    const refs = name === "group_check" ? args.characterIds : [args.characterId];
    const ids = new Set(Array.isArray(refs) && refs.length
      ? refs.flatMap((ref) => {
        const sheet = typeof ref === "string" ? resolveSheetRef(ref, sheets, sheetsById) : null;
        return sheet ? [sheet.id] : [];
      })
      : name === "group_check" ? sheetsById.keys() : []);
    const acted = new Set(words.filter((line) => !isSpeechLine(line)).map((line) => line.characterId));
    words = words.filter((line) => line.characterId && ids.has(line.characterId) && !acted.has(line.characterId) && isSpeechLine(line));
  }
  if (!words.length) return null;
  if (social) {
    const english = (campaign.gameSettings.tableLanguage ?? "english") === "english";
    if (!words.every((line) => IDEA_QUESTION.test(line.content) || onlyAsked([{ content: line.content, card: null }], english))) return null;
  }
  return {
    error: "Say mode is dialogue only. Nothing was rolled or performed for the speaker. Answer with the characters' words or suggestions. Do not narrate an action, a successful attempt, or new words for a player character. Use Act or a lead direction for an actual deed.",
    retry: true,
  };
}

// Whether the character's player sent another move after the DM turn that
// began at `since` (issue 1103): a card from the Hand, or a line that is more
// than speech. The reply under way never read it, so that reply ends nothing
// of the turn it belongs to. The server takes a move sent while the GM is
// answering and owes it a turn of its own (loop.ts requestDmTurn); ended
// here, the fight moved on, and the move came back as "the fight moved on
// before the GM answered it" or was answered on somebody else's turn. Table
// talk, a reaction's answer and a word said in character keep nothing open.
//
// Told by the place the turn's narration holds (narration-slot.ts): the
// first thing posted while a turn runs makes it claim one, and every line
// after has a later seq. When the turn's row was made says less: a turn a
// program or a person's cover drives answers lines posted after it.
export function sentMeanwhile(campaignId: string, characterId: string, turnId: string): boolean {
  const claimed = claimedBy(campaignId, turnId);
  if (claimed === null) {
    return false;
  }
  return listRecentMessages(campaignId, 50).some(
    (message) =>
      message.authorType === "player" &&
      message.characterId === characterId &&
      message.seq > claimed &&
      !message.content.startsWith("(ooc)") &&
      message.intent?.card !== "reaction" &&
      !message.cardReturned &&
      (Boolean(message.intent?.card) || !saidAloud(message.content)),
  );
}

// What the character's player's words since the DM last spoke let the AI do
// with their turn (src/lib/dm/player-word-logic.ts): whether they declare an
// action, and whether they keep the character where they stand. A line
// written before the running fight began counts only when it names
// something done in it; a line that only asks counts for nothing; at a table
// in another language the words are read by the utility model first
// (prepareWordFor).
export function playerWord(campaignId: string, characterId: string, until?: string): PlayerWord {
  const lines = ownWordsSinceDm(campaignId, characterId, until);
  if (!lines.length) {
    return readPlayerWord([], { fightStartedAt: null, english: true, names: [], read: null });
  }
  const campaign = getCampaignById(campaignId);
  const english = (campaign?.gameSettings.tableLanguage ?? "english") === "english";
  const encounter = getActiveEncounter(campaignId);
  const fight = encounter && encounter.kind !== "scene" ? encounter : null;
  const sheet = getSheetById(characterId);
  const names = [
    ...(fight ? listEnemies(fight.id).filter((enemy) => enemy.status === "alive").map((enemy) => enemy.displayName) : []),
    ...(sheet?.spellcasting ? [...sheet.spellcasting.prepared, ...sheet.spellcasting.known, ...sheet.spellcasting.cantrips] : []),
  ];
  const text = lines.filter((line) => !line.intent?.card).map((line) => line.content).join("\n\n");
  const read = !english && campaign && text.trim() ? keptWordReading(campaign, text) : null;
  return readPlayerWord(
    lines.map((line) => ({ content: line.content, createdAt: line.createdAt, card: line.intent?.card ?? null })),
    { fightStartedAt: fight?.createdAt ?? null, english, names, read },
  );
}

// Whether the character's player asked for something in the input this DM
// turn answers. A token never walks on a turn its player did not speak in
// (issue 17: a token that moved with no input).
export function declaredThisTurn(campaignId: string, characterId: string): boolean {
  return playerWord(campaignId, characterId).declares;
}

// The refusal of a walk for a player's character whose player keeps them
// where they stand, or null. The AI's turn only: the console keeps its free
// hand. Asked before anything is spent (`tail` says so).
export function walkHeld(campaignId: string, actor: Pick<DmTurn, "actor"> | null, sheet: Pick<CharacterSheet, "id" | "name">, tail?: string): ToolError | null {
  if (actor?.actor !== "ai") {
    return null;
  }
  const campaign = getCampaignById(campaignId);
  const full = getSheetById(sheet.id);
  if (!campaign || !full || aiPlaysSheet(campaign, full)) {
    return null;
  }
  const word = playerWord(campaignId, sheet.id);
  return word.holds ? { error: heldRefusal(sheet.name, word.holdQuote, tail), retry: true } : null;
}

// The refusal of a roll to sway someone (social_check, or a Persuasion,
// Deception or Intimidation check) for a player's character whose player
// only asked a question or listened since the DM last spoke, or null. In a
// fight or out of one: a player asked a companion something, and the AI
// rolled Persuasion against a DC for an attempt they never made (0.34.1
// report); a player sat down and said "I'm all ears", and the AI rolled
// Persuasion toward the one talking (issue #896).
// The AI's turn only, and never a character the AI plays; asked before
// anything is rolled or spent.
// `skill`: the check the call rolls; a question that asks for it by name is
// a request (player-word-logic.ts asksForCheck).
export function swayUnasked(campaignId: string, actor: Pick<DmTurn, "actor"> | null, sheet: Pick<CharacterSheet, "id" | "name">, skill?: string): ToolError | null {
  if (actor?.actor !== "ai") {
    return null;
  }
  const campaign = getCampaignById(campaignId);
  const full = getSheetById(sheet.id);
  if (!campaign || !full || aiPlaysSheet(campaign, full)) {
    return null;
  }
  const lines = ownWordsSinceDm(campaignId, sheet.id).map((line) => ({ content: line.content, card: line.intent?.card ?? null }));
  const english = (campaign.gameSettings.tableLanguage ?? "english") === "english";
  return onlyAsked(lines, english, skill) ? { error: askedSwayRefusal(full.name), retry: true } : null;
}

// The refusal of a deed's check (a climb, a leap, a sneak: player-word-logic.ts
// deedCheck) that no one at the table chose, or null: every line any player
// wrote since the DM last spoke only asks or listens, and a character the
// check is for wrote one of them. Issue 1189: "How do we get up there?" was
// answered with the party climbing and a roll for each of them. A question
// is answered from what the characters see and know, and the players then
// choose what to try. One player's "We climb" is everyone's choice, and so is
// the lead's direction; a character whose player said nothing may still be
// forced to a check by the scene. In a fight or out of one, for the AI's
// turn only and never a character the AI plays; asked before anything is
// rolled.
export function deedUnasked(campaignId: string, actor: Pick<DmTurn, "actor"> | null, sheets: readonly Pick<CharacterSheet, "id" | "name">[], skill?: string): ToolError | null {
  if (actor?.actor !== "ai") {
    return null;
  }
  const campaign = getCampaignById(campaignId);
  if (!campaign || sinceDm(campaignId).some((message) => message.authorType === "system" && message.content.startsWith(LEAD_NOTE_PREFIX))) {
    return null;
  }
  const lines = wordsSinceDm(campaignId);
  const english = (campaign.gameSettings.tableLanguage ?? "english") === "english";
  if (!onlyAsked(lines.map((line) => ({ content: line.content, card: line.intent?.card ?? null })), english, skill)) {
    return null;
  }
  const askers = sheets.filter((sheet) => {
    const full = getSheetById(sheet.id);
    return full && !aiPlaysSheet(campaign, full) && lines.some((line) => line.characterId === sheet.id);
  });
  return askers.length ? { error: askedDeedRefusal(askers.map((sheet) => sheet.name)), retry: true } : null;
}

// Reads the words of the character a call names at a table in another
// language, once, before the synchronous gates run (playerWord finds the
// reading kept). English needs no reading. Only the AI's calls are gated.
export async function prepareWordFor(campaign: Campaign, actor: Pick<DmTurn, "actor"> | null, rawArguments: string): Promise<void> {
  if (actor?.actor !== "ai" || (campaign.gameSettings.tableLanguage ?? "english") === "english") {
    return;
  }
  const encounter = getActiveEncounter(campaign.id);
  const current = encounter?.orderReady && encounter.kind !== "scene" ? encounter.order[encounter.turnIndex] : null;
  if (current?.kind !== "pc" || !current.characterId) {
    return;
  }
  let args: Record<string, unknown>;
  try {
    args = JSON.parse(rawArguments || "{}") as Record<string, unknown>;
  } catch {
    return;
  }
  const sheet = getSheetById(current.characterId);
  if (!sheet) {
    return;
  }
  const refs = ["characterId", "casterId", "casterCharacterId", "healerId", "token"].map((key) => args[key]).filter((ref): ref is string => typeof ref === "string");
  if (!refs.some((ref) => resolveSheetRef(ref, [sheet], new Map([[sheet.id, sheet]])))) {
    return;
  }
  const text = ownWordsSinceDm(campaign.id, sheet.id)
    .filter((line) => !line.intent?.card)
    .map((line) => line.content)
    .join("\n\n");
  if (text.trim()) {
    await readWords(campaign, text);
  }
}

// What the character's player wrote since the DM last spoke, table talk
// aside: the words a turn's end may be read from (src/lib/dm/claims.ts
// readTurnEndInWords).
export function wordsThisTurn(campaignId: string, characterId: string): string {
  return ownWordsSinceDm(campaignId, characterId)
    .map((message) => message.content)
    .join("\n\n");
}

// The character whose own turn waits on their player: a player's character
// (not a companion) who could act, and whose player has not spoken since the
// DM last did. GAME STATE says so (src/lib/dm/turn.ts buildEncounterState),
// and the refusal below holds the AI to it. A character who cannot act
// (down, stunned, surprised) has no turn to play: passing it plays nothing
// for them, and a spend is refused by its own handler with the reason.
export function characterAwaitingPlayer(campaignId: string): CharacterSheet | null {
  const encounter = getActiveEncounter(campaignId);
  if (!encounter || !encounter.orderReady || encounter.kind === "scene") {
    return null;
  }
  const current = encounter.order[encounter.turnIndex];
  const sheet = current.kind === "pc" ? getSheetById(current.characterId) : null;
  if (!sheet || aiPlaysSheet(getCampaignById(campaignId), sheet) || !canAct({ sheet, encounter, kind: "free" }).ok || declaredThisTurn(campaignId, sheet.id)) {
    return null;
  }
  return sheet;
}

// What GAME STATE says of a turn that waits on its player: the character's
// name, and whether their player only spoke in character (issue 1108), which
// the model is told apart from a player who has said nothing.
export function awaitingPlayerState(campaignId: string): { awaitingPlayer: string | null; awaitingSpoke?: true } {
  const sheet = characterAwaitingPlayer(campaignId);
  if (!sheet) {
    return { awaitingPlayer: null };
  }
  return { awaitingPlayer: sheet.name, ...(playerWord(campaignId, sheet.id).why === "spoke" ? { awaitingSpoke: true as const } : {}) };
}

// The character on their own turn whose player keeps them where they stand:
// GAME STATE says so, and the walks refuse (walkHeld).
export function characterHeld(campaignId: string): CharacterSheet | null {
  const encounter = getActiveEncounter(campaignId);
  if (!encounter || !encounter.orderReady || encounter.kind === "scene") {
    return null;
  }
  const current = encounter.order[encounter.turnIndex];
  const sheet = current.kind === "pc" ? getSheetById(current.characterId) : null;
  if (!sheet || aiPlaysSheet(getCampaignById(campaignId), sheet)) {
    return null;
  }
  return playerWord(campaignId, sheet.id).holds ? sheet : null;
}

// Read from a tool call's arguments (characterId for an attack or an
// action; casterCharacterId, heal's casterId or healerId where the character
// is not the target): the refusal, or null.
export function characterCallUnasked(
  campaignId: string,
  turn: Pick<DmTurn, "actor"> | null,
  rawArguments: string,
  key: "characterId" | "casterId" | "casterCharacterId" | "healerId",
  // end_turn: a player who chose to stay put and do nothing has ended
  // nothing yet, but the turn may pass on their word.
  ending = false,
): ToolError | null {
  if (turn?.actor !== "ai") {
    return null;
  }
  let ref: unknown;
  try {
    ref = (JSON.parse(rawArguments || "{}") as Record<string, unknown>)[key];
  } catch {
    return null;
  }
  const sheet = characterAwaitingPlayer(campaignId);
  if (typeof ref !== "string" || !sheet || !resolveSheetRef(ref, [sheet], new Map([[sheet.id, sheet]]))) {
    return null;
  }
  const word = playerWord(campaignId, sheet.id);
  if (ending && word.why === "held") {
    return null;
  }
  return { error: unaskedRefusal(sheet.name, word), retry: true };
}

// Whether this person wrote any of the lines the GM's turn answers, table
// talk included: what they asked for in play.
function spokeSinceDm(campaignId: string, userId: string): boolean {
  return sinceDm(campaignId).some((message) => message.authorType === "player" && message.userId === userId);
}

// The refusal of a call that would give away the gear of a character
// another player stands in for, when that stand-in is who the turn answers
// (issue 997, src/lib/lent-character-logic.ts gearLeaving): they play the
// hero with what it carries, and its own player keeps it. Asked of the AI's
// turn only (ai-gate.ts): a person at the console keeps a free hand. A turn
// whose input holds no line of the stand-in's (the owner's table talk, the
// enemies' turns) is not the stand-in asking. Null otherwise.
export function lentGearHeld(campaign: Campaign, name: string, args: Record<string, unknown>, sheetsById: Map<string, CharacterSheet>): ToolError | null {
  const ref = gearLeaving(name, args);
  const named = ref ? resolveSheetRef(ref, [...sheetsById.values()], sheetsById) : null;
  // Read fresh: the hand-over may have come after the turn read its sheets.
  const sheet = named ? getSheetById(named.id) : null;
  const holder = sheet ? borrowerNow(campaign, sheet) : null;
  if (!sheet || !holder || !spokeSinceDm(campaign.id, holder)) {
    return null;
  }
  return { error: lentGearRefusal(sheet.name), refused: "rules" };
}
