import { seatMountedParty } from "@/lib/dm/mount-space";
import { getBattleMapForEncounter, getTokenByRef, insertToken, listTokens } from "@/lib/db/battle-maps";
import { getCampaignById, type Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, saveEncounter, setEncounterAway, type Encounter } from "@/lib/db/encounters";
import { takesPlaceLine } from "@/lib/dm/ally-turn-logic";
import { tableNote } from "@/lib/dm/between-io";
import { publishEncounter } from "@/lib/dm/enemy-damage";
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
  const map = getBattleMapForEncounter(encounter.id);
  if (map) {
    const tokens = listTokens(map.id);
    const spots = (kind: "pc" | "enemy") => tokens.filter((token) => token.kind === kind).map((token) => ({ x: token.x, y: token.y }));
    const [spot] = findSpawnTiles(map.terrain, map.width, map.height, occupiedTiles(map, tokens, null, tokenFootprint), 1, spots("pc"), spots("enemy"), [enemyFootprint(row)]);
    if (spot) {
      insertToken({ mapId: map.id, campaignId: campaign.id, kind: "enemy", refId: row.id, name: row.displayName, x: spot.x, y: spot.y });
      publishBattleMapUpdate(campaign.id);
    }
  }
  const fights = !keepsAside(encounter, row.id);
  if (fights) {
    takeSeat(encounter, row);
    tableNote(campaign, takesPlaceLine(row.displayName), "cue-battle");
  }
  saveEncounter(encounter);
  publishEncounter(campaign.id);
  return ` In this fight ${row.displayName} is now on the board beside the party${fights ? ", with a place in the order" : ", with no turn of their own"}.`;
}
