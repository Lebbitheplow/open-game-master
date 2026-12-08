// A player leaving a running table for good, and coming back (issue 997).
// The rules are src/lib/leave-table-logic.ts; this is the part that writes.
//
// Leaving ends the membership and files the departure
// (src/lib/db/departures.ts). The player's characters are kept, not
// deleted: the row hides them from every reader of the party, so the lines
// they spoke keep their name, their gear is still there for whoever decides
// to take from (the Gone list's Adjust), and the same character is back the
// moment their player is. Everything that was waiting on the leaver is
// settled here, at that moment, so the table is never left waiting on
// someone who is gone: their place in a fight, their token, the dice asked
// of them, a spotlight, a plan, a vote, an offer, a character they played
// for somebody, an ally they commanded, a seat they held.
//
// The story is told in one line, the same for a friendly parting and an
// unfriendly one. The AI GM reads it as a table note and writes the
// character out; a person in the GM's seat narrates it themselves.

import { JOIN_NOTE_PREFIX } from "@/lib/campaign-types";
import { partyInPlay } from "@/lib/characters/hero-door";
import { heroJoinLevel } from "@/lib/characters/fallen-logic";
import { removeTokensOfCharacter } from "@/lib/db/battle-maps";
import {
  allocateSeq,
  campaignSeats,
  clearPartyLead,
  getCampaignById,
  getFloor,
  setAssistantDm,
  setFloor,
  setHumanDm,
  type Campaign,
  type Floor,
} from "@/lib/db/campaigns";
import { insertCharacterEvent } from "@/lib/db/character-events";
import { getDatabase } from "@/lib/db/core";
import { syncProgressToLibrary } from "@/lib/db/characters";
import { recordDeparture } from "@/lib/db/departures";
import { dropVoter, publicDispute } from "@/lib/db/disputes";
import { getActiveEncounter, saveEncounter } from "@/lib/db/encounters";
import { listOpenItemProposals, resolveItemProposal } from "@/lib/db/item-proposals";
import { settleAdvanceRelationship } from "@/lib/db/advances";
import { notifyUsers } from "@/lib/db/notifications";
import { forgetRsvps } from "@/lib/db/scheduling";
import { getSheetById, listSheets, listSheetsForUser, patchSheet, setCompanionCommander, setSheetBorrower } from "@/lib/db/sheets";
import { ADVANCE_TOOL } from "@/lib/dm/advance-logic";
import { breakConcentration } from "@/lib/dm/concentration";
import { dropFromCoordination } from "@/lib/dm/coordination";
import { tallyVotes } from "@/lib/dm/dispute-logic";
import { settleRuling } from "@/lib/dm/dispute-settle";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { ensureInitiativeProgress, floorAfterRelease, recordInitiativeRoll } from "@/lib/dm/encounter-tools";
import { editInitiative } from "@/lib/dm/initiative";
import { handTurnToDm } from "@/lib/dm/initiative-floor";
import { takeOffBoard } from "@/lib/dm/leave-board";
import { lendCharacter, tableLine, tableT } from "@/lib/dm/lend-character";
import { requestDmTurn } from "@/lib/dm/loop";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import { withdrawRollsOf } from "@/lib/dm/pending-roll-land";
import { publicItemProposal } from "@/lib/dm/proposal-view";
import { spotlightHasAnswers, spotlightWaiting, spotlightWithout } from "@/lib/dm/spotlight-logic";
import { settleTableWait } from "@/lib/dm/table-wait";
import { narratorIsAi } from "@/lib/dm/viewer";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { LEFT_TABLE_HOW, returnExperience, seatsGivenUp } from "@/lib/leave-table-logic";
import { closeStreamsForMember } from "@/lib/live-streams";
import { levelForXp } from "@/lib/srd";
import { applyAudibility } from "@/lib/voice/apply";
import { meshLeave } from "@/lib/voice/mesh";
import { leaveRoom, publishRoster } from "@/lib/voice/peers";
import type { CharacterSheet } from "@/lib/schemas/sheet";

function names(sheets: readonly CharacterSheet[]): string {
  return sheets.map((sheet) => sheet.name).join(", ");
}

// The fight: out of the order with the turn passed on as an End Turn would
// pass it, and off the board. The human GM's own "remove" edit is the path
// (src/lib/dm/initiative.ts), so the AI's table keeps the pointer the same
// way. Whether the turn was theirs and has moved on.
function leaveFight(campaign: Campaign, hero: CharacterSheet): boolean {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return false;
  }
  const at = encounter.order.findIndex((entry) => entry.kind === "pc" && entry.characterId === hero.id);
  const held = encounter.orderReady && at !== -1 && at === encounter.turnIndex;
  if (encounter.orderReady && at !== -1) {
    // Refused only for the last combatant in the order, who is taken out
    // below with the token.
    editInitiative(campaign, { op: "remove", id: hero.id });
  }
  takeOffBoard(campaign.id, hero.id);
  return held;
}

// A fight still collecting initiative waited on the leaver too. Their own
// roll, if staged, goes; and when everyone else has already rolled, the
// order closes now rather than waiting for a roll nobody will make: the
// last roll staged is put in again, which is what closes it
// (encounter-tools.ts recordInitiativeRoll). Whether the order closed.
function closeOrderWithout(campaign: Campaign, goneIds: ReadonlySet<string>): boolean {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter || encounter.orderReady) {
    return false;
  }
  const kept = encounter.order.filter((entry) => !(entry.kind === "pc" && goneIds.has(entry.characterId)));
  const last = [...kept].reverse().find((entry) => entry.kind === "pc");
  if (kept.length !== encounter.order.length || last) {
    encounter.order = last ? kept.filter((entry) => entry !== last) : kept;
    saveEncounter(encounter);
  }
  if (last?.kind === "pc") {
    recordInitiativeRoll(campaign.id, last.characterId, last.initiative);
  } else {
    ensureInitiativeProgress(campaign);
  }
  publishEncounter(campaign.id);
  return Boolean(getActiveEncounter(campaign.id)?.orderReady);
}

// A spotlight stops naming the leaver; one that named nobody else, or that
// everyone else has answered, gives way. Whether the GM has answers to read.
function leaveSpotlight(campaign: Campaign, userId: string, goneIds: readonly string[]): boolean {
  const floor = getFloor(campaign.id);
  const spot = floor.mode === "spotlight" ? floor : floor.mode === "hold" && floor.next?.mode === "spotlight" ? floor.next : null;
  if (!spot) {
    return false;
  }
  const without = spotlightWithout(spot, userId, goneIds, listSheets(campaign.id));
  if (without === spot) {
    return false;
  }
  const done = !without || !spotlightWaiting(without);
  let next: Floor;
  if (floor.mode === "hold") {
    next = done ? floorAfterRelease(campaign.id) : { ...floor, next: without };
  } else {
    next = done ? floorAfterRelease(campaign.id) : without;
  }
  setFloor(campaign.id, next);
  publishPersisted(campaign.id, "floor_changed", { floor: next });
  return done && floor.mode === "spotlight" && spotlightHasAnswers(without ?? spot);
}

// Offers nobody is left to answer, and trades with a character who is gone,
// are withdrawn. An owner-only offer goes as quietly as it came.
function withdrawOffers(campaign: Campaign, userId: string, goneIds: ReadonlySet<string>) {
  for (const proposal of listOpenItemProposals(campaign.id)) {
    if (proposal.userId !== userId && !goneIds.has(proposal.characterId) && !goneIds.has(proposal.toCharacterId)) {
      continue;
    }
    const resolved = resolveItemProposal(proposal.id, "cancelled", "withdrawn: their player left the table");
    if (!resolved) {
      continue;
    }
    if (resolved.toolName === ADVANCE_TOOL) {
      settleAdvanceRelationship(resolved, "cancelled", getSheetById(resolved.characterId)?.name ?? "");
    }
    publishPersisted(campaign.id, "item_proposal_resolved", { proposal: publicItemProposal(resolved) });
  }
}

export type LeaveResult = { heroes: CharacterSheet[] };

// Takes `userId` off the table: by themselves (removedBy null) or removed.
// The caller has asked leaveRefusal. Null when they were not a member.
export function leaveTable(campaign: Campaign, userId: string, removedBy: string | null): LeaveResult | null {
  // One transaction: a step that fails part way leaves the table as it was,
  // to be asked again, rather than a player gone from the seats with their
  // character still in an order being rolled, or a spotlight, a plan or a
  // vote still waiting on them.
  const left = getDatabase().transaction(() => settleDeparture(campaign, userId, removedBy))();
  if (!left) {
    return null;
  }
  // They read nothing more of this table from a page already open.
  closeStreamsForMember(userId, campaign.id);
  // Nor hear any more of it: a call they were on went on reaching them, the
  // voice routes being shut to them from here, their own hang-up included.
  if (leaveRoom(campaign.id, userId)) {
    void applyAudibility(campaign.id);
    publishRoster(campaign.id);
  }
  meshLeave(campaign.id, userId);

  // A table that waits for everyone no longer waits for them; a fight whose
  // turn passed on, or a spotlight let go with answers, wakes the GM as the
  // lead's own skip would.
  const fresh = getCampaignById(campaign.id) ?? campaign;
  if (fresh.status === "active" && narratorIsAi(fresh.gameSettings.dmMode) && (settleTableWait(campaign.id) || left.wake)) {
    requestDmTurn(campaign.id);
  }
  return { heroes: left.heroes };
}

// Everything leaving writes. `wake`: a fight's turn passed on, or a spotlight
// was let go with answers for the GM to read.
function settleDeparture(campaign: Campaign, userId: string, removedBy: string | null): { heroes: CharacterSheet[]; wake: boolean } | null {
  const seats = campaignSeats(campaign);
  const heroes = listSheetsForUser(campaign.id, userId).filter((sheet) => !sheet.isCompanion);
  const goneIds = heroes.map((hero) => hero.id);
  const gone = new Set(goneIds);
  const t = tableT(campaign);

  // A character they played for its own player goes back to that player,
  // with its turn, its spotlight and its dice (lend-character.ts), while
  // the leaver is still a member for the line to name.
  for (const sheet of listSheets(campaign.id)) {
    if (!sheet.isCompanion && sheet.userId !== userId && sheet.playedBy === userId) {
      lendCharacter(campaign, sheet.id, null);
    }
  }
  let wake = false;
  for (const hero of heroes) {
    // Nobody stands in for a character who is leaving.
    if (hero.playedBy) {
      setSheetBorrower(hero.id, null);
    }
    // A spell they held ends with them: its blessing, its hold or its zone
    // would otherwise stay on the others with no caster at the table, and
    // the character would come back still holding it.
    breakConcentration(campaign, null, hero.id, "their player left the table");
    // What they earned goes home to their player's own copy.
    if (hero.libraryCharacterId) {
      syncProgressToLibrary(hero.id);
    }
    wake = leaveFight(campaign, hero) || wake;
    // The scene's board as well as the fight's.
    if (removeTokensOfCharacter(campaign.id, hero.id)) {
      publishBattleMapUpdate(campaign.id);
    }
  }
  if (goneIds.length) {
    withdrawRollsOf(
      campaign,
      goneIds,
      "Their player left the table before this was rolled: nothing was rolled, spent or done. Narrate the moment passing.",
    );
  }

  if (!recordDeparture(campaign.id, userId, removedBy)) {
    return null;
  }
  // From here the party no longer holds them.

  wake = closeOrderWithout(campaign, gone) || wake;
  wake = leaveSpotlight(campaign, userId, goneIds) || wake;
  dropFromCoordination(campaign.id, goneIds);
  for (const dispute of dropVoter(campaign.id, userId)) {
    const tally = tallyVotes(dispute.votes, dispute.voterIds);
    if (tally.outcome) {
      settleRuling(campaign.id, dispute, tally.outcome, null, true);
    } else {
      publishPersisted(campaign.id, "ruling_disputed", { dispute: publicDispute(dispute) });
    }
  }
  withdrawOffers(campaign, userId, gone);

  // An ally they commanded in fights is the GM's to play again.
  for (const sheet of listSheets(campaign.id)) {
    if (sheet.isCompanion && sheet.commandedBy === userId) {
      const updated = setCompanionCommander(sheet.id, null);
      if (updated) {
        publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
        handTurnToDm(campaign, sheet.id);
      }
    }
  }

  const given = seatsGivenUp(seats, userId);
  if (given.lead && clearPartyLead(campaign.id, userId)) {
    publishPersisted(campaign.id, "campaign_updated", { leadUserId: campaign.ownerUserId });
  }
  // Every seat reads the table again when a GM seat empties, as it does
  // when one is handed over (the dm/seat route).
  if (given.assistantDm) {
    setAssistantDm(campaign.id, null);
    publishPersisted(campaign.id, "dm_seat_changed", { seat: "assistant", userId: null });
  }
  if (given.humanDm) {
    setHumanDm(campaign.id, null);
    publishPersisted(campaign.id, "dm_seat_changed", { seat: "dm", userId: null });
  }
  forgetRsvps(campaign.id, userId);

  for (const hero of heroes) {
    insertCharacterEvent({
      libraryCharacterId: hero.libraryCharacterId,
      campaignCharacterId: hero.id,
      campaignId: campaign.id,
      seq: allocateSeq(campaign.id),
      kind: "story",
      summary: `${hero.name} left the party: their player left the table.`,
    });
    // The card dims and files under Gone, as a companion's does.
    publishPersisted(campaign.id, "sheet_deleted", {
      sheetId: hero.id,
      userId: hero.userId,
      departed: { name: hero.name, how: LEFT_TABLE_HOW },
    });
  }
  publishPersisted(campaign.id, "member_left", { userId });
  if (heroes.length) {
    publishEphemeral(campaign.id, "relationships_updated", {});
  }
  if (campaign.status === "active" && heroes.length) {
    tableLine(
      campaign,
      heroes.length === 1
        ? t("{name} has left the party. Write them out of the scene at the next natural moment.", { name: names(heroes) })
        : t("{names} have left the party. Write them out of the scene at the next natural moment.", { names: names(heroes) }),
    );
  }
  if (removedBy) {
    notifyUsers([userId], {
      campaignId: campaign.id,
      kind: "removed_from_table",
      // In the table's language, as its other lines are: no account keeps a
      // language of its own for a stored notice to be written in.
      body: `${campaign.title}: ${t("You are no longer at this table. Your character is kept in your own characters.")}`,
    });
  }
  return { heroes, wake };
}

// The player is back at the table (the invite code seated them again and
// cleared the departure): their characters are in play as they left them,
// brought up to the level a newcomer would be seated at when the party has
// moved on, and the table is told. Returns the characters who came back.
export function returnToTable(campaign: Campaign, userId: string): CharacterSheet[] {
  const heroes = listSheetsForUser(campaign.id, userId).filter((sheet) => !sheet.isCompanion);
  const level = heroJoinLevel([], campaign.startingLevel, partyInPlay(campaign, userId));
  const back: CharacterSheet[] = [];
  for (const hero of heroes) {
    const xp = campaign.status === "active" ? returnExperience({ level: hero.level, xp: hero.xp, dead: hero.deathSaves?.dead === true }, level) : null;
    if (xp !== null) {
      patchSheet(hero.id, { xp });
      publishPersisted(campaign.id, "level_up_available", { characterId: hero.id, characterName: hero.name, level: levelForXp(xp) });
      insertCharacterEvent({
        libraryCharacterId: hero.libraryCharacterId,
        campaignCharacterId: hero.id,
        campaignId: campaign.id,
        seq: allocateSeq(campaign.id),
        kind: "level_up",
        summary: `Came back to a party that had reached level ${levelForXp(xp)}, with the experience for it.`,
      });
    }
    const now = getSheetById(hero.id) ?? hero;
    back.push(now);
    publishPersisted(campaign.id, "sheet_updated", { sheet: now });
    if (campaign.status === "active") {
      insertCharacterEvent({
        libraryCharacterId: hero.libraryCharacterId,
        campaignCharacterId: hero.id,
        campaignId: campaign.id,
        seq: allocateSeq(campaign.id),
        kind: "story",
        summary: `${hero.name} came back to the party.`,
      });
    }
  }
  if (back.length) {
    publishEphemeral(campaign.id, "relationships_updated", {});
  }
  if (campaign.status === "active" && back.length) {
    const t = tableT(campaign);
    // Marked as a newcomer's line is, so the lead's banner stays up until
    // the GM has brought them back in (campaign-types.ts JOIN_NOTE_PREFIX).
    tableLine(
      campaign,
      `${JOIN_NOTE_PREFIX}${
        back.length === 1
          ? t("{name} is back with the party. Bring them back into the scene at the next natural moment.", { name: names(back) })
          : t("{names} are back with the party. Bring them back into the scene at the next natural moment.", { names: names(back) })
      }`,
    );
  }
  return back;
}
