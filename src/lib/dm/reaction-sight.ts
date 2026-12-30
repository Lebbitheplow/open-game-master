// How far each creature on the board stands from one who may react, and
// which of them that reactor cannot see or reach: what the reaction cards
// (src/lib/battlemap/hand-react.ts) ask before they deal one.
//
// One reading for all who deal them: the board view for the player's own
// character and the others they play (battlemap/view.ts), the stop that asks
// "Use Protection?" in the middle of the enemies' pass (reaction-stop.ts) and
// the route that takes words typed as a reaction. The stop once asked with no
// distances at all, so a fighter was offered Protection for a friend across
// the room, and Cutting Words against a creature behind a wall, and the server
// refused the reaction the moment the player took it.
import { listTokens, getBattleMapForEncounter, type BattleMap } from "@/lib/db/battle-maps";
import { getEnemy, type Encounter } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import { footprintDistance } from "@/lib/battlemap/footprint";
import { hasLineOfSightBetween } from "@/lib/battlemap/los";
import type { BattleToken } from "@/lib/battlemap/types";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { reactionUnseen, unseenByConditions } from "@/lib/dm/authored-saves";
import { spaceOf, tilesApart, tokenFootprint } from "@/lib/dm/board-reach";
import { deathSpaceOf, openDeaths } from "@/lib/dm/last-save";
import { swallowCoverBetween } from "@/lib/dm/swallow";
import { sightTerrainFor } from "@/lib/dm/zone-rules";
import { ownZoneFeet } from "@/lib/dm/zone-reach";

export type ReactorSight = {
  // Feet to each creature, by its sheet or enemy id, with the feet from an
  // area the reactor keeps on the board (zone-reach.ts).
  feet: Record<string, number>;
  // Who the reactor cannot see, or cannot reach across a swallower's wall.
  unseen: string[];
};

// Measured on the stored tokens, footprints and all, as withinFeet measures
// them. `shown`: only these tokens, for a view that must not say where
// another stands. Null with no token of the reactor's own: with no distance
// known the engine judges.
export function reactorSight(
  encounter: Encounter,
  sheet: CharacterSheet,
  board: { map: BattleMap; tokens: BattleToken[] },
  shown?: (token: BattleToken) => boolean,
): ReactorSight | null {
  const { map, tokens } = board;
  const mine = tokens.find((token) => token.refId === sheet.id);
  if (!mine) {
    return null;
  }
  const others = tokens.filter((token) => token.id !== mine.id && (!shown || shown(token)));
  // Sight as the engine reads it for a reaction (authored-saves.ts
  // reactionUnseen): the line of sight, and the conditions (a blinded
  // character, an invisible creature), which hiding does not join.
  const sight = sightTerrainFor(map);
  const blocked = (token: BattleToken) => {
    const other = getEnemy(token.refId) ?? getSheetById(token.refId);
    return Boolean(other && unseenByConditions(encounter.id, sheet, other, { hidden: false }));
  };
  // A creature that has just died left the board, and its death's record keeps
  // where (last-save.ts): the card for "dies within 10 feet of you" (Fungal
  // Infestation) is measured to there, as reaction-triggers.ts refuses it.
  const fallen = openDeaths(encounter.campaignId).flatMap((id) => {
    const space = tokens.some((token) => token.refId === id) ? null : deathSpaceOf(encounter.campaignId, id);
    return space ? [{ id, space }] : [];
  });
  return {
    feet: {
      ...Object.fromEntries(others.map((token) => [token.refId, tilesApart(mine, token) * 5])),
      ...Object.fromEntries(fallen.map(({ id, space }) => [id, footprintDistance(mine, tokenFootprint(mine), space, space.footprint) * 5])),
      ...ownZoneFeet(encounter, sheet, [sheet.id, ...others.map((token) => token.refId)]),
    },
    unseen: [
      ...others
        .filter((token) => token.x >= 0 && token.y >= 0 && token.x < map.width && token.y < map.height)
        .filter((token) => blocked(token) || !hasLineOfSightBetween(sight, map.width, spaceOf(mine), spaceOf(token)) || swallowCoverBetween(sheet.id, token.refId) !== null)
        .map((token) => token.refId),
      ...fallen.filter(({ id }) => reactionUnseen(encounter.id, sheet.id, id) !== null).map(({ id }) => id),
    ],
  };
}

// The same for a server caller with no board in hand, as reactionCards takes
// it: nothing at all when the fight has no board.
export function sightForReaction(encounter: Encounter, sheet: CharacterSheet): { feet?: Record<string, number>; unseen?: Set<string> } {
  const map = getBattleMapForEncounter(encounter.id);
  const sight = map ? reactorSight(encounter, sheet, { map, tokens: listTokens(map.id) }) : null;
  return sight ? { feet: sight.feet, unseen: new Set(sight.unseen) } : {};
}
