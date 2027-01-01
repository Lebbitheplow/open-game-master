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

import { calledNames } from "@/lib/dm/encounter-logic";
import type { CampaignMessage } from "@/lib/db/messages";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getCampaignById } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { listRecentMessages } from "@/lib/db/messages";
import { getSheetById } from "@/lib/db/sheets";
import { canAct } from "@/lib/dm/can-act";
import { aiPlaysSheet, borrowerNow } from "@/lib/dm/companion-command";
import { gearLeaving, lentGearRefusal } from "@/lib/lent-character-logic";
import { claimedBy } from "@/lib/dm/narration-slot";
import { releasesReadiedOffTurn } from "@/lib/dm/held-turn";
import { isNarration, saidAloud } from "@/lib/dm/ooc-question";
import { resolveSheetRef } from "@/lib/dm/rolls";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { ToolError } from "@/lib/dm/tool-errors";
import type { Campaign } from "@/lib/db/campaigns";
import { getClock } from "@/lib/db/clock";
import { listEnemies } from "@/lib/db/encounters";
import { getCurrentLocation } from "@/lib/db/locations";
import { ridingAboard } from "@/lib/dm/march-state";
import { movedUnstatedRefusal, statesNoGoing, lookedOnlyRefusal, lookedLootRefusal, namesPlace, onlyLooks, onlyLooksOver, askedDeedRefusal, askedSpendRefusal, askedSwayRefusal, deedCheck, gearOnlyRefusal, heldOff, heldOffRefusal, heldRefusal, onlyAsked, onlyAskedAbout, onlySpoke, readPlayerWord, spokenDeedRefusal, unaskedRefusal, type PlayerWord } from "@/lib/dm/player-word-logic";
import { cardSince, keptLines } from "@/lib/dm/kept-deeds";
import { keptWordReading, readWords } from "@/lib/dm/player-word-read";
import { LEAD_NOTE_PREFIX } from "@/lib/campaign-types";
import { ENGLISH_ENDS_TURN, englishEndsTurn } from "@/lib/dm/claims-logic";
import { onlyEndsTurn, turnEndInWords } from "@/lib/dm/turn-end-words-logic";
import { textKey, words as wordsOf } from "@/lib/language/text-logic";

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

// The same lines whole, for what a fight's opening keeps of them.
export function linesSinceDm(campaignId: string, characterId: string): CampaignMessage[] {
  return ownWordsSinceDm(campaignId, characterId);
}

// And, on a hero's first turn of a fight, what their player said as it broke
// out (kept-deeds.ts), while they have said nothing newer.
function ownWordsNow(campaignId: string, characterId: string, until?: string) {
  const since = ownWordsSinceDm(campaignId, characterId, until);
  if (since.length) {
    return since;
  }
  const kept = keptLines(campaignId, characterId);
  return kept.length && cardSince(campaignId, characterId, kept) ? [] : kept;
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

// Everything the players wrote since the DM last spoke, table talk aside, for
// what the table asks for together (a rest and when it ends, rest-plan.ts).
export function partyWordsThisTurn(campaignId: string): string {
  return wordsSinceDm(campaignId)
    .map((message) => message.content)
    .join("\n");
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
  const lines = ownWordsNow(campaignId, characterId, until);
  if (!lines.length) {
    return readPlayerWord([], { fightStartedAt: null, english: true, names: [], read: null });
  }
  const campaign = getCampaignById(campaignId);
  const english = (campaign?.gameSettings.tableLanguage ?? "english") === "english";
  const encounter = getActiveEncounter(campaignId);
  const fight = encounter && encounter.kind !== "scene" ? encounter : null;
  const sheet = getSheetById(characterId);
  const names = [
    ...(fight ? listEnemies(fight.id).filter((enemy) => enemy.status === "alive").flatMap((enemy) => calledNames(enemy.displayName)) : []),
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

// A question spends nothing (audit of 2026-12-06, B5): out of a fight, the
// AI's use of an item or a feature for a player's character is refused while
// every line any player wrote since the GM last spoke only asks or listens,
// that character's player wrote one, and none asks leave to do it. In a fight
// the character's own turn is held to its words by characterCallUnasked.
export function spendUnasked(campaignId: string, actor: Pick<DmTurn, "actor"> | null, sheet: Pick<CharacterSheet, "id" | "name">): ToolError | null {
  if (actor?.actor !== "ai") {
    return null;
  }
  const campaign = getCampaignById(campaignId);
  const full = getSheetById(sheet.id);
  const encounter = getActiveEncounter(campaignId);
  if (!campaign || !full || aiPlaysSheet(campaign, full) || leadDirected(campaignId) || (encounter && encounter.kind !== "scene")) {
    return null;
  }
  const lines = wordsSinceDm(campaignId);
  const english = (campaign.gameSettings.tableLanguage ?? "english") === "english";
  if (!lines.some((line) => line.characterId === sheet.id)) {
    return null;
  }
  return onlyAskedAbout(lines.map((line) => ({ content: line.content, card: line.intent?.card ?? null })), english) ? { error: askedSpendRefusal(full.name), retry: true } : null;
}

// The calls a look-only line may not make (lookedOnly). Not grant_item: the
// world may hand a hero a thing whatever the player wrote.
export const LOOK_GATED = new Set(["remove_item", "handle_item", "modify_gold", "move_token"]);

// The losses refused once in a turn: the same one sent again is the world's
// (lookedOnlyRefusal).
const lossesHeld = new Map<string, Set<string>>();
const LOSSES_KEPT = 50;

function heldBefore(turnId: string, loss: string): boolean {
  const held = lossesHeld.get(turnId) ?? new Set<string>();
  if (held.has(loss)) {
    return true;
  }
  held.add(loss);
  lossesHeld.delete(turnId);
  lossesHeld.set(turnId, held);
  if (lossesHeld.size > LOSSES_KEPT) {
    lossesHeld.delete([...lossesHeld.keys()][0]);
  }
  return false;
}

// A state change for a character whose player only looked or asked is
// refused (Jan's hole case: "Ich schaue mir das Loch an" must only describe).
// A refusal at call time, the tool list never changes, so the prompt cache
// holds. Out of a fight only; in one characterCallUnasked holds the turn.
// `change` says which way coin or an item goes: a gain is held for a look or
// a count and never for a question, which a payment may answer, and a loss
// once a turn.
export function lookedOnly(campaignId: string, actor: Pick<DmTurn, "actor" | "id"> | null, sheet: Pick<CharacterSheet, "id" | "name"> | null, change?: { gain?: boolean; loss?: string }): ToolError | null {
  if (actor?.actor !== "ai") {
    return null;
  }
  const campaign = getCampaignById(campaignId);
  const full = sheet ? getSheetById(sheet.id) : null;
  const encounter = getActiveEncounter(campaignId);
  if (!campaign || !sheet || !full || aiPlaysSheet(campaign, full) || leadDirected(campaignId) || (encounter && encounter.kind !== "scene")) {
    return null;
  }
  const lines = wordsSinceDm(campaignId);
  if (!lines.some((line) => line.characterId === sheet.id)) {
    return null;
  }
  const english = (campaign.gameSettings.tableLanguage ?? "english") === "english";
  const said = lines.map((line) => ({ content: line.content, card: line.intent?.card ?? null }));
  const text = lines.map((line) => line.content).join("\n\n");
  const reading = english || said.some((line) => line.card) ? null : keptWordReading(campaign, text);
  if (!(change?.gain ? onlyLooksOver : onlyLooks)(said, english, reading?.looks === true)) {
    return null;
  }
  if (change?.loss && heldBefore(actor.id, `${sheet.id} ${change.loss}`)) {
    return null;
  }
  return { error: lookedOnlyRefusal(full.name, Boolean(change?.loss)), retry: true };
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
  if (!campaign || leadDirected(campaignId)) {
    return null;
  }
  const lines = wordsSinceDm(campaignId);
  const english = (campaign.gameSettings.tableLanguage ?? "english") === "english";
  const asked = onlyAsked(lines.map((line) => ({ content: line.content, card: line.intent?.card ?? null })), english, skill);
  // Or they only spoke, in words the reader found no deed in (spokenOnly).
  // With no reading kept (the reader failed) the check goes ahead as before.
  const spoken = asked ? null : spokenOnly(campaign, skill);
  if (!asked && !(spoken && keptWordReading(campaign, spoken)?.acts === false)) {
    return null;
  }
  const askers = sheets.filter((sheet) => {
    const full = getSheetById(sheet.id);
    return full && !aiPlaysSheet(campaign, full) && lines.some((line) => line.characterId === sheet.id);
  });
  const names = askers.map((sheet) => sheet.name);
  return askers.length ? { error: asked ? askedDeedRefusal(names) : spokenDeedRefusal(names), retry: true } : null;
}

// The refusal of the AI's move_party while every player line since the GM
// spoke only asks, listens or greets and one says they are not going yet, or
// null (player-word-logic.ts heldOff, issue 1320: "May we go in? We are not
// going in just yet." had the party walked inside). The lead's direction is
// the table's choice, and a person at the console keeps a free hand.
export function moveHeldOff(campaignId: string, actor: Pick<DmTurn, "actor"> | null): ToolError | null {
  if (actor?.actor !== "ai") {
    return null;
  }
  const campaign = getCampaignById(campaignId);
  if (!campaign || leadDirected(campaignId)) {
    return null;
  }
  const lines = wordsSinceDm(campaignId);
  const english = (campaign.gameSettings.tableLanguage ?? "english") === "english";
  if (!heldOff(lines.map((line) => ({ content: line.content, card: line.intent?.card ?? null })), english)) {
    return null;
  }
  const names = [...new Set(lines.map((line) => (line.characterId ? getSheetById(line.characterId)?.name : undefined)).filter((name): name is string => Boolean(name)))];
  return { error: heldOffRefusal(names), retry: true };
}

// The refusal of the AI's move_party while no player line since the GM spoke
// says the party goes or arrives (play test r32: "Ich durchsuche das Lager"
// had the party moved). English by a conservative reading of the lines
// (statesNoGoing); another language only when the utility model's kept
// reading says moves=false (prepareWordFor reads it first), an unknown
// reading lets the move through. No line at all, a Hand card, the lead's
// direction, a fight and a person at the console are not held, nor is a place
// the players' lines name, nor the end of a journey under way, where a look
// at the land is all a player says before the party arrives.
export function moveUnstated(campaignId: string, actor: Pick<DmTurn, "actor"> | null, place = ""): ToolError | null {
  if (actor?.actor !== "ai") {
    return null;
  }
  const campaign = getCampaignById(campaignId);
  const encounter = getActiveEncounter(campaignId);
  if (!campaign || leadDirected(campaignId) || (encounter && encounter.kind !== "scene")) {
    return null;
  }
  const lines = wordsSinceDm(campaignId);
  if (!lines.length || lines.some((line) => line.intent?.card)) {
    return null;
  }
  const english = (campaign.gameSettings.tableLanguage ?? "english") === "english";
  const said = lines.map((line) => ({ content: line.content, card: null }));
  const clock = getClock(campaignId);
  const here = getCurrentLocation(campaignId)?.name ?? "";
  // A move to the place the party stands in walks nobody anywhere: it is how
  // a split party is put together again (party-split-logic.ts EVERYONE).
  if (clock.travelPace || clock.journey || ridingAboard(clock) || (Boolean(here) && textKey(place) === textKey(here)) || namesPlace(said, place, here)) {
    return null;
  }
  const held = english ? statesNoGoing(said) : keptWordReading(campaign, lines.map((line) => line.content).join("\n\n"))?.moves === false;
  return held ? { error: movedUnstatedRefusal(), retry: true } : null;
}

// Coin or loot the server pays by itself (roll_treasure) answers something
// found, never a look or a count of what one holds (play test r32: "Ich
// zähle mein Gold." paid 90 gold each). Refused while every line since the GM
// spoke only looks; the same reading as closeUnasked, own words.
export function lootLookedOnly(campaignId: string, actor: Pick<DmTurn, "actor"> | null): ToolError | null {
  if (actor?.actor !== "ai") {
    return null;
  }
  const campaign = getCampaignById(campaignId);
  const encounter = getActiveEncounter(campaignId);
  if (!campaign || leadDirected(campaignId) || (encounter && encounter.kind !== "scene")) {
    return null;
  }
  const lines = wordsSinceDm(campaignId);
  const english = (campaign.gameSettings.tableLanguage ?? "english") === "english";
  const said = lines.map((line) => ({ content: line.content, card: line.intent?.card ?? null }));
  const reading = english || !said.length || said.some((line) => line.card) ? null : keptWordReading(campaign, lines.map((line) => line.content).join("\n\n"));
  return said.length && onlyLooksOver(said, english, reading?.looks === true) ? { error: lookedLootRefusal(), retry: true } : null;
}

// The lead's direction since the DM last spoke: the party's choice, made.
function leadDirected(campaignId: string): boolean {
  return sinceDm(campaignId).some((message) => message.authorType === "system" && message.content.startsWith(LEAD_NOTE_PREFIX));
}

// What the players said since the DM last spoke when every line of it is
// only speech (the Say box's line, or one typed whole between quotation
// marks) and not all of it asks, or null: the words the reader is asked
// whether anyone does something in (PR 1264). A question with its mark is
// onlyAsked's already, and a Hand card, a typed deed or the lead's direction
// is a choice made.
function spokenOnly(campaign: Campaign, skill?: string): string | null {
  // Out of a fight only: in one, a character's turn is already held to their
  // player's word (characterCallUnasked), and a check the enemies force on
  // someone who shouted across the field is not theirs to choose.
  const encounter = getActiveEncounter(campaign.id);
  if (leadDirected(campaign.id) || (encounter && encounter.kind !== "scene")) {
    return null;
  }
  const lines = wordsSinceDm(campaign.id);
  const english = (campaign.gameSettings.tableLanguage ?? "english") === "english";
  const said = lines.map((line) => ({ content: line.content, card: line.intent?.card ?? null }));
  return !onlyAsked(said, english, skill) && onlySpoke(said, english, skill) ? lines.map((line) => line.content).join("\n\n") : null;
}

// Reads the words of the character a call names at a table in another
// language, once, before the synchronous gates run (playerWord finds the
// reading kept). English needs no reading. Only the AI's calls are gated.
// `name`: a deed's check (request_roll, group_check) asked while the players
// only spoke has their words read in every language, English too, so
// deedUnasked knows whether anyone chose the deed (PR 1264). One short read,
// kept, and only on such a call.
export async function prepareWordFor(campaign: Campaign, actor: Pick<DmTurn, "actor"> | null, rawArguments: string, name?: string): Promise<void> {
  if (actor?.actor !== "ai") {
    return;
  }
  if (name === "request_roll" || name === "group_check") {
    let check: Record<string, unknown> = {};
    try {
      check = JSON.parse(rawArguments || "{}") as Record<string, unknown>;
    } catch {
      // The handler says what is wrong with the arguments.
    }
    const skill = typeof check.skill === "string" ? check.skill : undefined;
    const kind = name === "group_check" ? (skill ? "skill_check" : "ability_check") : typeof check.kind === "string" ? check.kind : undefined;
    const spoken = deedCheck({ kind, skill, ability: typeof check.ability === "string" ? check.ability : undefined }) ? spokenOnly(campaign, skill) : null;
    if (spoken) {
      await readWords(campaign, spoken);
    }
  }
  if ((campaign.gameSettings.tableLanguage ?? "english") === "english") {
    return;
  }
  // A state change after words that may only look: read them once (kept by
  // text, so one read a turn), for lookedOnly.
  if (name && (LOOK_GATED.has(name) || name === "roll_treasure" || name === "move_party") && !getActiveEncounter(campaign.id)?.orderReady) {
    const lines = wordsSinceDm(campaign.id);
    if (lines.length && !lines.some((line) => line.intent?.card)) {
      await readWords(campaign, lines.map((line) => line.content).join("\n\n"));
    }
  }
  // What each player said their hero does as the fight breaks out, which its
  // opening keeps for their turns (fight-deeds.ts).
  if (name === "start_encounter") {
    const said = new Map<string, string[]>();
    for (const line of wordsSinceDm(campaign.id)) {
      if (line.characterId && !line.intent?.card) {
        said.set(line.characterId, [...(said.get(line.characterId) ?? []), line.content]);
      }
    }
    await Promise.all([...said.values()].map((lines) => lines.join("\n\n")).filter((text) => text.trim()).map((text) => readWords(campaign, text)));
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
  const text = ownWordsNow(campaign.id, sheet.id)
    .filter((line) => !line.intent?.card)
    .map((line) => line.content)
    .join("\n\n");
  if (text.trim()) {
    await readWords(campaign, text);
  }
}

// When the character's player first spoke since the DM last did, or null.
// `until`: when the DM turn asking began (ownWordsSinceDm).
export function firstWordThisTurnAt(campaignId: string, characterId: string, until?: string): string | null {
  return ownWordsSinceDm(campaignId, characterId, until)[0]?.createdAt ?? null;
}

// The DM's last narration, with when it was posted, or null: what a player's
// answer since then answers (rest-tools.ts spendHitDiceInWords).
export function lastNarration(campaignId: string): { content: string; createdAt: string } | null {
  const messages = listRecentMessages(campaignId, 50);
  const last = messages[messages.findLastIndex(isNarration)];
  return last ? { content: last.content, createdAt: last.createdAt } : null;
}

// The character's player's own lines since the DM last spoke, each with the
// card it came on: what a tool reads to tell whether the player asked for
// what the call does (cast-buff.ts: a spell cast again).
export function linesThisTurn(campaignId: string, characterId: string, until?: string): Array<{ content: string; intent?: CampaignMessage["intent"] | null }> {
  const since = ownWordsSinceDm(campaignId, characterId, until);
  const kept = keptLines(campaignId, characterId).filter((message) => !since.some((line) => line.id === message.id));
  return [...kept, ...since].map((message) => ({ content: message.content, intent: message.intent ?? null }));
}

// What the character's player wrote since the DM last spoke, table talk
// aside: the words a turn's end may be read from (src/lib/dm/claims.ts
// readTurnEndInWords).
export function wordsThisTurn(campaignId: string, characterId: string, until?: string): string {
  return ownWordsSinceDm(campaignId, characterId, until)
    .map((message) => message.content)
    .join("\n\n");
}

// Whether the character's player ended their turn in their own words since
// the GM last spoke: the one thing besides their End turn button that ends
// the turn of a character a player plays (PR 1292: the narration's "It is
// now Bram's turn" and the AI's own end_turn no longer do). English is read
// here outright; German, French and Spanish by their plain phrasings, and
// anything those leave open by the reader's kept reading of the same words
// (prepareWordFor reads them before the call), as at every other table.
export function playerEndsTurnInWords(campaign: Campaign, sheet: Pick<CharacterSheet, "id" | "name">): boolean {
  const language = campaign.gameSettings.tableLanguage ?? "english";
  const said = wordsThisTurn(campaign.id, sheet.id);
  if (!said.trim()) {
    return false;
  }
  if (language === "english") {
    return englishEndsTurn(said, [sheet.name, wordsOf(sheet.name)[0] ?? ""]);
  }
  const decided = turnEndInWords(said, language);
  if (decided !== null) {
    return decided;
  }
  const text = ownWordsSinceDm(campaign.id, sheet.id)
    .filter((line) => !line.intent?.card)
    .map((line) => line.content)
    .join("\n\n");
  return Boolean(text.trim() && keptWordReading(campaign, text)?.ends);
}

// Whether those words end the turn and declare nothing else: no deed waits
// for the GM's tools, so the server ends the turn itself. Before, "I end my
// turn." answered by a reply with no call left the turn where it was.
export function playerOnlyEndsTurn(campaign: Campaign, sheet: Pick<CharacterSheet, "id" | "name">): boolean {
  const lines = ownWordsSinceDm(campaign.id, sheet.id);
  return (
    !lines.some((line) => line.intent?.card) &&
    onlyEndsTurn(lines.map((line) => line.content).join("\n"), campaign.gameSettings.tableLanguage ?? "english", ENGLISH_ENDS_TURN) &&
    playerEndsTurnInWords(campaign, sheet)
  );
}

// The character whose own turn waits on their player: a player's character
// (not a companion) who could act, and whose player has not spoken since the
// DM last did. GAME STATE says so (src/lib/dm/turn-encounter-state.ts buildEncounterState),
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
  turn: (Pick<DmTurn, "actor"> & Partial<Pick<DmTurn, "id" | "resolvedCharacterIds">>) | null,
  rawArguments: string,
  key: "characterId" | "casterId" | "casterCharacterId" | "healerId",
  // end_turn: a player who chose to stay put and do nothing has ended
  // nothing yet, but the turn may pass on their word.
  ending = false,
  // The call is the gear's own (handle_item), which a gear card asks for.
  gear = false,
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
  if (typeof ref !== "string") {
    return null;
  }
  const again = turnCameRound(campaignId, turn);
  if (again && resolveSheetRef(ref, [again], new Map([[again.id, again]]))) {
    return {
      error: `${again.name}'s turn already ended in this reply, and the fight has come round to them again: this is a new turn, and their player has not said what ${again.name} does in it. Nothing was done. Narrate what has resolved and stop.`,
      refused: "rules",
    };
  }
  const sheet = characterAwaitingPlayer(campaignId);
  if (!sheet && !ending && !gear) {
    return gearCardOnly(campaignId, ref);
  }
  if (!sheet || !resolveSheetRef(ref, [sheet], new Map([[sheet.id, sheet]]))) {
    return null;
  }
  const campaign = getCampaignById(campaignId);
  if (ending && campaign && playerEndsTurnInWords(campaign, sheet)) {
    return null;
  }
  const word = playerWord(campaignId, sheet.id);
  if (ending && word.why === "held") {
    return null;
  }
  return { error: unaskedRefusal(sheet.name, word), retry: true };
}

// A turn in which the player has only handled gear: a bow slung, an axe let
// fall. Those cards cost no action, so an attack or a spell beside them is
// nobody's word, be it a plan from before the fight (kept-deeds.ts) or the
// storyteller's own idea. Anything typed beside the card is a word.
const HANDLED = new Set<unknown>(["equip", "unequip", "drop", "pick_up", "hand"]);

function gearCardOnly(campaignId: string, ref: string): ToolError | null {
  const encounter = getActiveEncounter(campaignId);
  const current = encounter?.orderReady && encounter.kind !== "scene" ? encounter.order[encounter.turnIndex] : null;
  const sheet = current?.kind === "pc" ? getSheetById(current.characterId) : null;
  if (!sheet || aiPlaysSheet(getCampaignById(campaignId), sheet) || !resolveSheetRef(ref, [sheet], new Map([[sheet.id, sheet]]))) {
    return null;
  }
  const lines = ownWordsSinceDm(campaignId, sheet.id);
  if (!lines.length || !lines.every((line) => line.intent?.card === "gear" && HANDLED.has(line.intent.action))) {
    return null;
  }
  return { error: gearOnlyRefusal(sheet.name, lines.map((line) => line.content).join(" ")), retry: true };
}

// The player's character whose turn this DM turn already played and ended,
// now up again: the AI's end_turn handed the fight on in this same DM turn
// (the encounter's handoff names it) and the pointer came round to someone
// it had already resolved. Their player's words were for the turn that
// ended. Play-test 2026-12-19: a solo hero's one attack, sent twice with
// endTurn, played two of her turns and the goblin's between them. Null
// otherwise, and for a character the AI plays.
//
// Nor while they hold what they readied on the turn that ended: its release
// is their player's word already given, made off their turn with their
// reaction by these same tools while the enemies handed on take their turns
// (held-turn.ts releasesReadiedOffTurn), and the release's own door refuses
// any other action and a second release. Held here, a solo hero's readied
// strike was refused as a new turn and lapsed unused when that turn began.
function turnCameRound(campaignId: string, turn: Partial<Pick<DmTurn, "id" | "resolvedCharacterIds">>): CharacterSheet | null {
  const encounter = getActiveEncounter(campaignId);
  if (!turn.id || !encounter?.orderReady || encounter.kind === "scene" || encounter.legendary.handoff?.turnId !== turn.id) {
    return null;
  }
  const current = encounter.order[encounter.turnIndex];
  if (current?.kind !== "pc" || !turn.resolvedCharacterIds?.includes(current.characterId)) {
    return null;
  }
  const sheet = getSheetById(current.characterId);
  if (!sheet || aiPlaysSheet(getCampaignById(campaignId), sheet) || releasesReadiedOffTurn(encounter, sheet)) {
    return null;
  }
  return sheet;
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
