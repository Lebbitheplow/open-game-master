import { seatMountedParty } from "@/lib/dm/mount-space";
import { getBattleMapForEncounter, getTokenByRef, insertToken, listTokens } from "@/lib/db/battle-maps";
import { getCampaignById, type Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, getEnemy, saveEncounter, setEncounterAway, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import { takesPlaceLine, throughDoorLine } from "@/lib/dm/ally-turn-logic";
import { tableNote } from "@/lib/dm/between-io";
import type { DmTurn } from "@/lib/db/dm-turns";
import { publishEncounter, resolveEnemyRef } from "@/lib/dm/enemy-damage";
import { enemyTurnRefusal } from "@/lib/dm/enemy-turn-order";
import { behindDoor } from "@/lib/dm/fight-away-logic";
import { keepsAside } from "@/lib/dm/legendary-logic";
import { joinScene } from "@/lib/dm/party-split";
import { fieldPartyNpcs } from "@/lib/dm/party-npcs-fight";
import { takeSeat } from "@/lib/dm/turn-seats";
import { enemyFootprint } from "@/lib/battlemap/footprint";
import { findSpawnTiles } from "@/lib/battlemap/tactics";
import { occupiedTiles } from "@/lib/battlemap/view";
import { tokenFootprint } from "@/lib/dm/board-reach";
import { carriedLightFields, publishBattleMapUpdate } from "@/lib/dm/map-tools";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// A character start_encounter left out arrives (issue 740): their initiative
// roll takes them off the list, and they stand on the board beside the party,
// as a companion joining a fight does. Without the token they held a place in
// the order and had nowhere to stand: the board said there was no token for
// them, and every reach measured from them failed.
export function arriveAtFight(campaignId: string, encounter: Encounter, sheet: CharacterSheet) {
  if (!encounter.awayIds.includes(sheet.id)) {
    return;
  }
  encounter.awayIds = encounter.awayIds.filter((id) => id !== sheet.id);
  setEncounterAway(encounter.id, encounter.awayIds);
  // Someone of a split party who was elsewhere is in the scene now (issue 951).
  const campaign = getCampaignById(campaignId);
  if (campaign) {
    joinScene(campaign, [sheet.id]);
  }
  standHero(encounter, sheet);
}

// Their token, beside the party.
function standHero(encounter: Encounter, sheet: CharacterSheet) {
  const { campaignId } = encounter;
  const map = getBattleMapForEncounter(encounter.id);
  if (!map || getTokenByRef(map.id, sheet.id)) {
    return;
  }
  const tokens = listTokens(map.id);
  const [spot] = findSpawnTiles(
    map.terrain,
    map.width,
    map.height,
    // Whole spaces: read by their corners, a joiner was set down inside a
    // Large creature or a rider on a Large mount.
    occupiedTiles(map, tokens, null, tokenFootprint),
    1,
    tokens.filter((token) => token.kind === "pc").map((token) => ({ x: token.x, y: token.y })),
    tokens.filter((token) => token.kind === "enemy").map((token) => ({ x: token.x, y: token.y })),
  );
  if (spot) {
    insertToken({ mapId: map.id, campaignId, kind: "pc", refId: sheet.id, name: sheet.name, x: spot.x, y: spot.y, ...carriedLightFields(campaignId, sheet, map) });
    seatMountedParty(map.id);
    publishBattleMapUpdate(campaignId);
  }
}

// The same for an NPC of the party's side, whose row is on the enemies' list.
function standAlly(encounter: Encounter, row: EncounterEnemy) {
  const map = getBattleMapForEncounter(encounter.id);
  if (!map || getTokenByRef(map.id, row.id)) {
    return;
  }
  const tokens = listTokens(map.id);
  const spots = (kind: "pc" | "enemy") => tokens.filter((token) => token.kind === kind).map((token) => ({ x: token.x, y: token.y }));
  const [spot] = findSpawnTiles(map.terrain, map.width, map.height, occupiedTiles(map, tokens, null, tokenFootprint), 1, spots("pc"), spots("enemy"), [enemyFootprint(row)]);
  if (spot) {
    insertToken({ mapId: map.id, campaignId: encounter.campaignId, kind: "enemy", refId: row.id, name: row.displayName, x: spot.x, y: spot.y });
    publishBattleMapUpdate(encounter.campaignId);
  }
}

// Somebody behind a door they can open (start_encounter's behindDoor) comes
// through it: a character as their turn begins (turns-begin.ts, held-turn.ts),
// so their player has a square to act from, and an NPC of the party's side as
// they first act on theirs, since the foes before them in the same pass still
// have the door between them. Changes the encounter in hand, which the caller
// saves; says whether anyone came in.
export function comeThroughDoor(campaign: Campaign, encounter: Encounter, id: string): boolean {
  if (!behindDoor(encounter, id)) {
    return false;
  }
  const left = encounter.legendary.door?.filter((each) => each !== id) ?? [];
  if (left.length) {
    encounter.legendary.door = left;
  } else {
    delete encounter.legendary.door;
  }
  const sheet = getSheetById(id);
  const row = sheet ? null : getEnemy(id);
  if (sheet) {
    standHero(encounter, sheet);
  } else if (row) {
    standAlly(encounter, row);
  }
  const name = sheet?.name ?? row?.displayName;
  if (name) {
    tableNote(campaign, throughDoorLine(name), "cue-battle");
  }
  return true;
}

// The calls an NPC at the party's side acts with, and the argument that names
// them. What is done to them (damage_enemy, a condition) opens no door.
const ACTS: Record<string, string> = { enemy_attack: "enemyId", take_action: "enemyId", move_token: "token", cast_at_player: "casterEnemyId", aoe_damage: "casterEnemyId" };

// Asked before the call runs (ai-gate.ts), so the blow finds them in the room.
// A turn that has not come opens nothing: the call is refused for it.
export function allyComesIn(campaign: Campaign, turn: Pick<DmTurn, "id" | "actor">, name: string, args: Record<string, unknown>) {
  const ref = ACTS[name] ? args[ACTS[name]] : undefined;
  const encounter = typeof ref === "string" ? getActiveEncounter(campaign.id) : null;
  const row = encounter?.legendary.door?.length ? resolveEnemyRef(encounter.id, ref as string) : null;
  if (encounter && row && behindDoor(encounter, row.id) && !enemyTurnRefusal(encounter, row, turn) && comeThroughDoor(campaign, encounter, row.id)) {
    saveEncounter(encounter);
  }
}

// An NPC of the party's side the fight went on without (issue 1787) comes to
// it: npc_state withParty, the call that has always said who goes with the
// party. They stand beside the party on the board and take their place in the
// order. Returns what to tell the GM, or "" for one the fight does not wait on.
export function npcArrivesAtFight(campaign: Campaign, npc: { id: string; name: string }): string {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter?.awayIds.includes(npc.id)) {
    return "";
  }
  encounter.awayIds = encounter.awayIds.filter((id) => id !== npc.id);
  setEncounterAway(encounter.id, encounter.awayIds);
  const [row] = fieldPartyNpcs(campaign, encounter, new Set(), npc.id);
  if (!row) {
    return "";
  }
  standAlly(encounter, row);
  const fights = !keepsAside(encounter, row.id);
  if (fights) {
    takeSeat(encounter, row);
    tableNote(campaign, takesPlaceLine(row.displayName), "cue-battle");
  }
  saveEncounter(encounter);
  publishEncounter(campaign.id);
  return ` In this fight ${row.displayName} is now on the board beside the party${fights ? ", with a place in the order" : ", with no turn of their own"}.`;
}
