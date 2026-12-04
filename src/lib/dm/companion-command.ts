// Who takes an AI companion's turns in a fight. The DM plays every companion
// out of fights, their voice and their choices; in a fight a companion may
// follow a player's orders instead, the way a tactics game hands the whole
// party to the one person playing it. The sheet's commandedBy names that
// player (null: the DM plays the turns). A party companion who joins a table
// with one player and an AI storyteller starts under that player's command
// (defaultCommander); whoever steers the story changes it on the companion's
// card in the Party panel (PATCH /companions/[characterId]).
//
// On a commanded companion's turn the floor is the commander's: the Hand, the
// board and End turn act as the companion (src/lib/player-characters.ts
// initiativeCharacter), and the DM is not woken to play it.
//
// A player's own character held by a Dominate spell cast from the other side
// (SRD 5.1: "you have a telepathic link with it" and command it) is played by
// the DM in the same way for as long as the charm holds (dominatedByFoe): the
// floor on its turn is nobody's at the table, the DM is woken to play it, and
// its player's moves for it are refused with the reason. Nothing is stored:
// the charm ending gives it back to its player.
//
// Must not import turn.ts, loop.ts, encounter-tools.ts, enemy-damage.ts or
// mutations.ts: encounter-tools imports this.

import { campaignSeats, isCampaignMember, listMembers, type Campaign } from "@/lib/db/campaigns";
import { getSheetById } from "@/lib/db/sheets";
import { isCompanionUserId } from "@/lib/db/users";
import { hasHumanDm, isDmSeat } from "@/lib/dm/viewer";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { getActiveEncounter } from "@/lib/db/encounters";
import { sideOf } from "@/lib/dm/combatant";
import { dominatorOf } from "@/lib/dm/combat-sides-logic";
import { isPlaytest } from "@/lib/workshop/kind";
import { borrowerOf } from "@/lib/lent-character-logic";

type CommandFields = Pick<CharacterSheet, "isCompanion" | "commandedBy" | "summon">;
type HeldFields = Pick<CharacterSheet, "isCompanion" | "conditions" | "conditionMeta"> & { id: string };

// The floor's holder while the DM plays a dominated character's turn: no
// person at the table.
export const DOMINATED_TURN = "dm:dominated";

// Whether a character is dominated by the other side of the fight running
// now: the charm of a Dominate spell holds it, and it fights on the foes'
// side for it (combatant.ts sideOf follows the dominator).
export function dominatedByFoe(campaignId: string, sheet: HeldFields): boolean {
  if (!dominatorOf(sheet.conditions, sheet.conditionMeta as Record<string, { spell?: unknown; source?: unknown }>)) {
    return false;
  }
  return againstTheParty(campaignId, sheet.id);
}

// The player's refusal while their character is dominated, or null.
export function dominatedRefusal(campaignId: string, sheet: HeldFields & { name: string }): string | null {
  return dominatedByFoe(campaignId, sheet)
    ? `${sheet.name} is dominated: the GM plays ${sheet.name} until the charm ends. Use OOC for table talk.`
    : null;
}

// Whether a companion can be put under a player's command at all: a creature
// a spell made (a summon) keeps to the rules of its spell.
export function commandable(sheet: Pick<CharacterSheet, "isCompanion" | "summon">): boolean {
  return sheet.isCompanion && !sheet.summon;
}

// Whether this member could command a companion: a player, not a GM seat.
// At a test fight (src/lib/workshop/test-fight.ts) the author holds a GM
// seat and every hero, so they are its one player as well: the allies they
// seated may follow them in fights (issue 685), as at a one-player table.
function mayCommand(campaign: Campaign, userId: string): boolean {
  return isPlaytest(campaign) || !isDmSeat(campaignSeats(campaign), userId);
}

// The players at the table who could command a companion: members holding a
// party slot (not the DM seats).
export function commandingPlayers(campaign: Campaign): string[] {
  return listMembers(campaign.id)
    .map((member) => member.userId)
    .filter((id) => mayCommand(campaign, id) && !isCompanionUserId(id));
}

// The player commanding this companion in fights now, or null for the DM. A
// commander who left the table, or took a DM seat, commands nobody. Nor does
// anyone command a companion fighting against the party (issue 503,
// src/lib/dm/combat-sides.ts): the DM plays it for as long as it is on the
// foes' side, and the command holds again once it comes back. The stored
// commandedBy is never touched by a move.
export function commanderOf(campaign: Campaign, sheet: CommandFields & { id?: string }): string | null {
  const userId = sheet.commandedBy;
  if (!userId || !commandable(sheet)) {
    return null;
  }
  if (!mayCommand(campaign, userId) || !isCampaignMember(campaign.id, userId)) {
    return null;
  }
  if (sheet.id && againstTheParty(campaign.id, sheet.id)) {
    return null;
  }
  return userId;
}

// Whether this sheet fights on the foes' side of the fight running now.
function againstTheParty(campaignId: string, sheetId: string): boolean {
  const encounter = getActiveEncounter(campaignId);
  return Boolean(encounter && sideOf(encounter, "sheet", sheetId) === "foe");
}

// The player standing in for a player's character now (issue 997,
// src/lib/lent-character-logic.ts), or null for its own player. The server's
// word, as commanderOf is for a companion: a stand-in who left the table, or
// took a GM seat, stands in for nobody, whatever the sheet still says.
export function borrowerNow(campaign: Campaign, sheet: Pick<CharacterSheet, "userId" | "isCompanion" | "playedBy">): string | null {
  const userId = borrowerOf(sheet);
  if (!userId || !mayCommand(campaign, userId) || !isCampaignMember(campaign.id, userId)) {
    return null;
  }
  return userId;
}

// The person whose move it is while the initiative pointer rests on this
// entry: a companion's commander, whoever a character is lent to, else the entry's
// own owner.
export function turnUserId(campaign: Campaign, entry: { characterId: string; userId: string }): string {
  const sheet = getSheetById(entry.characterId);
  if (!isCompanionUserId(entry.userId)) {
    if (sheet && dominatedByFoe(campaign.id, sheet)) {
      return DOMINATED_TURN;
    }
    return (sheet && borrowerNow(campaign, sheet)) ?? entry.userId;
  }
  return (sheet && commanderOf(campaign, sheet)) ?? entry.userId;
}

// A companion this player commands, by id, or null: theirs to arrange the
// Hand of, as they play it.
export function commandedSheet(campaign: Campaign, userId: string, characterId: string): CharacterSheet | null {
  const sheet = getSheetById(characterId);
  return sheet && sheet.campaignId === campaign.id && commanderOf(campaign, sheet) === userId ? sheet : null;
}

// Whether the AI plays this character's turns as its own: a companion nobody
// commands, or a player's character dominated by the other side. A commanded
// one waits for its commander like any player's character: nothing is spent,
// walked or ended for it until they speak (src/lib/dm/player-word.ts,
// claims.ts turnOverFor, map-tools move_token).
export function aiPlaysSheet(campaign: Campaign | null, sheet: CommandFields & Partial<HeldFields>): boolean {
  if (!sheet.isCompanion) {
    return Boolean(campaign && sheet.id && sheet.conditions && dominatedByFoe(campaign.id, sheet as HeldFields));
  }
  return !(campaign && commanderOf(campaign, sheet));
}

// Whether the DM plays this turn: a companion nobody commands, or a
// dominated player's character.
export function dmPlaysTurn(campaign: Campaign, entry: { characterId: string; userId: string }): boolean {
  const holder = turnUserId(campaign, entry);
  return holder === DOMINATED_TURN || (isCompanionUserId(entry.userId) && holder === entry.userId);
}

// The character a person in the GM seat plays now, at a table a person runs:
// the fight's pointer rests on a companion nobody commands, or on a player's
// hero the other side dominates (issue 685 audit, 4.G: the GM played that
// one only through "Play their turn for me", its basic turn). That person
// plays the turn with its Hand and ends it with End turn, as they would a
// hero's (src/lib/player-characters.ts gmTurnCompanion and gmTurnDominated
// are the Hand's view of it); the hero's own player is refused it with
// dominatedRefusal. Null on any other turn, at a table the AI runs, and for
// a player.
export function gmCompanionTurn(campaign: Campaign, userId: string): CharacterSheet | null {
  const seats = campaignSeats(campaign);
  if (!hasHumanDm(seats) || !isDmSeat(seats, userId)) {
    return null;
  }
  const encounter = getActiveEncounter(campaign.id);
  const current = encounter?.orderReady ? encounter.order[encounter.turnIndex] : undefined;
  if (current?.kind !== "pc" || !current.characterId || !dmPlaysTurn(campaign, current)) {
    return null;
  }
  const sheet = getSheetById(current.characterId);
  if (!sheet || sheet.campaignId !== campaign.id) {
    return null;
  }
  return isCompanionUserId(current.userId) ? (sheet.isCompanion ? sheet : null) : dominatedByFoe(campaign.id, sheet) ? sheet : null;
}

// The character whose turn the AI plays at a table it runs, when a person in
// the GM seat there names it: an ally nobody commands, or a hero the other
// side dominates, while the pointer rests on it. The steering seat at such a
// table is shown no Hand for it (SessionView.tsx), and the actions route
// refuses its move with the reason (test-seats-logic.ts aiTurnRefusal).
export function aiTurnNamedBySeat(campaign: Campaign, userId: string, characterId: unknown): CharacterSheet | null {
  const seats = campaignSeats(campaign);
  if (typeof characterId !== "string" || hasHumanDm(seats) || !isDmSeat(seats, userId)) {
    return null;
  }
  const encounter = getActiveEncounter(campaign.id);
  const current = encounter?.orderReady ? encounter.order[encounter.turnIndex] : undefined;
  if (current?.kind !== "pc" || current.characterId !== characterId || !dmPlaysTurn(campaign, current)) {
    return null;
  }
  return getSheetById(characterId);
}

// A companion nobody commands whose reaction a person in the GM seat plays
// between its turns, at a table a person runs (issue 685): one fighting now,
// as gmCompanionTurn hands that seat its turns. Null at a table the AI runs,
// whose GM plays it, and for a companion a player commands, who plays it.
export function gmCompanionReactor(campaign: Campaign, userId: string, characterId: string): CharacterSheet | null {
  const seats = campaignSeats(campaign);
  if (!hasHumanDm(seats) || !isDmSeat(seats, userId)) {
    return null;
  }
  const encounter = getActiveEncounter(campaign.id);
  const entry = encounter?.order.find((candidate) => candidate.kind === "pc" && candidate.characterId === characterId);
  if (entry?.kind !== "pc" || !isCompanionUserId(entry.userId)) {
    return null;
  }
  const sheet = getSheetById(characterId);
  return sheet?.isCompanion && sheet.campaignId === campaign.id && dmPlaysTurn(campaign, entry) ? sheet : null;
}

// The player a companion joining this table follows in fights: the one
// player at a table the AI runs. Nobody (the DM) when a person narrates,
// when several players share the table, and for a guest who comes for one
// scene or fight.
export function defaultCommander(campaign: Campaign, kind: "party" | "guest"): string | null {
  if (kind !== "party" || hasHumanDm(campaignSeats(campaign))) {
    return null;
  }
  const players = commandingPlayers(campaign);
  return players.length === 1 ? players[0] : null;
}
