import type { Campaign } from "@/lib/db/campaigns";
import { getActiveBoard } from "@/lib/db/encounters";
import { addFound, getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import { publishEphemeral } from "@/lib/events";
import { hasUnseen, withinReach } from "@/lib/battlemap/unseen";
import { findCarriedItem } from "@/lib/dm/item-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// The Search action on a board with unseen platforms and walls
// (src/lib/battlemap/unseen.ts): a character who searches feels out every
// unseen square within reach of a hand, 5 feet, or of a 10-foot pole tapped
// ahead (SRD 5.1 Adventuring Gear), the old way across a floor nobody trusts.
// Nothing is rolled: what is within reach is touched. The line, or null when
// there was nothing to feel.
export function feelForUnseen(campaign: Campaign, sheet: CharacterSheet): string | null {
  const board = getActiveBoard(campaign.id);
  const map = board ? getBattleMapForEncounter(board.id) : null;
  const token = map ? getTokenByRef(map.id, sheet.id) : null;
  if (!map || !token || !hasUnseen(map.drawnTerrain)) {
    return null;
  }
  const pole = findCarriedItem(sheet.equipment ?? [], "Pole (10-foot)") !== null;
  const reach = pole ? 2 : 1;
  const fresh = addFound(map.id, withinReach(map.drawnTerrain, map.width, map.height, token, reach, new Set(map.found)));
  if (!fresh.length) {
    return `${sheet.name} feels out the ground within ${reach * 5} feet${pole ? " with a 10-foot pole" : ""} and finds nothing unseen there.`;
  }
  publishEphemeral(campaign.id, "battle_map_updated", {});
  const where = fresh.map((index) => `(${index % map.width},${Math.floor(index / map.width)})`).join(", ");
  return `${sheet.name} feels out the ground within ${reach * 5} feet${pole ? " with a 10-foot pole" : ""} and finds something unseen at ${where}.`;
}
