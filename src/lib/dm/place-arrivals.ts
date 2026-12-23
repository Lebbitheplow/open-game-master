import type { Campaign } from "@/lib/db/campaigns";
import { getBattleMapForEncounter, listTokens, placeToken } from "@/lib/db/battle-maps";
import { getEnemy, type EncounterEnemy } from "@/lib/db/encounters";
import { nearestOpenTile } from "@/lib/battlemap/paint";
import { tileIndex } from "@/lib/battlemap/types";
import { occupiedTiles } from "@/lib/battlemap/view";
import { enemyFootprint, footprintTiles } from "@/lib/battlemap/footprint";
import { tokenFootprint } from "@/lib/dm/board-reach";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";

// Where a wave comes in is the plan's, as the deploy places the fight's own
// creatures (template-apply.ts): set down, not walked, since a move_token
// would spend movement and draw opportunity attacks the newcomer never had a
// turn to risk. With no anchor the engine's own spot stands.
export function placeArrivals(campaign: Campaign, encounterId: string, arrivals: EncounterEnemy[], anchor: { x: number; y: number } | null) {
  const map = getBattleMapForEncounter(encounterId);
  if (!map || !anchor) {
    return;
  }
  const tokens = listTokens(map.id);
  // Whole spaces, the arrivals' own as well: by single squares a wave's ogre
  // was set down overlapping whoever stood beside the entry.
  const taken = occupiedTiles(map, tokens, null, tokenFootprint);
  for (const enemy of arrivals) {
    const token = tokens.find((entry) => entry.refId === enemy.id);
    if (!token) {
      continue;
    }
    const size = enemyFootprint(getEnemy(enemy.id) ?? enemy);
    for (const square of footprintTiles(token, size)) {
      taken.delete(tileIndex(map.width, square.x, square.y));
    }
    const spot = nearestOpenTile(map.terrain, map.width, map.height, anchor, taken, size);
    for (const square of footprintTiles(spot, size)) {
      taken.add(tileIndex(map.width, square.x, square.y));
    }
    placeToken(token.id, spot.x, spot.y);
  }
  publishBattleMapUpdate(campaign.id);
}
