import { publishEphemeral } from "@/lib/events";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { addFound, type BattleMap } from "@/lib/db/battle-maps";
import { visibleTiles, type MapForVision } from "@/lib/battlemap/los";
import { ambientAt } from "@/lib/battlemap/scene";
import { footprintIndexes, type Footprint } from "@/lib/battlemap/footprint";
import { hasUnseen, sightFinds, type Looker } from "@/lib/battlemap/unseen";
import type { BattleToken, MapLight } from "@/lib/battlemap/types";
import { lightsWithZones, sightTerrainFor } from "@/lib/dm/zone-rules";
import type { Senses } from "@/lib/srd/senses";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// What the party's eyes find of the unseen platforms and walls each time a
// board is drawn (src/lib/battlemap/unseen.ts): what a mirror any of them
// sees shows, what truesight or See Invisibility shows, and the squares under
// every character, and under every creature one of them sees, since nobody
// stands on nothing. Asked for every character on the board, not only the
// viewer's, so whichever member's board is drawn first finds the same
// squares and the rest of the party is told at once.
//
// Kept out of view.ts so that file stays a projection; it takes the senses
// reader and the light the projection already worked out.
export function partyFinds(input: {
  campaignId: string;
  map: BattleMap;
  tokens: BattleToken[];
  sheetsById: Map<string, CharacterSheet>;
  vision: MapForVision;
  sources: MapLight[];
  lit: Set<number>;
  sensesOf: (sheet: CharacterSheet) => Senses;
  footprintOf: (token: BattleToken) => Footprint;
}): Set<number> {
  const { map, tokens } = input;
  const found = new Set(map.found);
  if (!hasUnseen(map.drawnTerrain)) {
    return found;
  }
  const lookers: Looker[] = [];
  const seenByParty = new Set<number>();
  const felt: number[] = [];
  for (const token of tokens) {
    if (token.kind !== "pc") {
      continue;
    }
    // A character feels what they stand on, awake or not.
    felt.push(...footprintIndexes(map.width, token, input.footprintOf(token)));
    const sheet = input.sheetsById.get(token.refId);
    if (!sheet || sheet.currentHp <= 0 || sheet.conditions.some((entry) => isConditionNamed(entry, "blinded", "unconscious"))) {
      continue;
    }
    const senses = input.sensesOf(sheet);
    const visible = visibleTiles(
      { ...input.vision, terrain: sightTerrainFor(map, { ...senses, self: sheet.id }), zones: lightsWithZones(map, sheet.id) },
      {
        x: token.x,
        y: token.y,
        darkvisionTiles: senses.darkvision,
        blindsightTiles: senses.blindsight,
        tremorsenseTiles: senses.tremorsense,
        truesightTiles: senses.truesight,
        devilsSightTiles: senses.devilsSight,
      },
      tokens,
      input.sources,
      input.lit,
    );
    for (const index of visible) {
      seenByParty.add(index);
    }
    lookers.push({
      x: token.x,
      y: token.y,
      visible,
      darkvision: senses.darkvision,
      truesight: senses.truesight,
      seesInvisible: sheet.conditions.some((entry) => isConditionNamed(entry, "see invisibility")),
    });
  }
  // A creature the party sees standing over the drop stands on something.
  for (const token of tokens) {
    if (token.kind === "pc" || token.hidden || token.movement === "fly") {
      continue;
    }
    const squares = footprintIndexes(map.width, token, input.footprintOf(token));
    if (squares.some((index) => seenByParty.has(index))) {
      felt.push(...squares);
    }
  }
  const zones = input.vision.zones ?? [];
  const light = new Set<number>(input.lit);
  for (let index = 0; index < map.width * map.height; index += 1) {
    if (ambientAt(zones, index % map.width, Math.floor(index / map.width), input.vision.ambient) !== "dark") {
      light.add(index);
    }
  }
  const seen = sightFinds({
    drawn: map.drawnTerrain,
    sight: sightTerrainFor(map),
    width: map.width,
    height: map.height,
    lit: light,
    lookers,
    found,
  });
  const fresh = addFound(map.id, [...felt, ...seen]);
  if (fresh.length) {
    for (const index of fresh) {
      found.add(index);
    }
    // The rest of the party's boards are drawn again with what was found.
    publishEphemeral(input.campaignId, "battle_map_updated", {});
  }
  return found;
}

