import { getClock } from "@/lib/db/clock";
import { getExplored, listTokens, type BattleMap } from "@/lib/db/battle-maps";
import { getSheetById } from "@/lib/db/sheets";
import { effectiveAmbient } from "@/lib/battlemap/daylight";
import { footprintIndexes } from "@/lib/battlemap/footprint";
import { visibleTiles } from "@/lib/battlemap/los";
import { sheetSenses } from "@/lib/battlemap/view";
import { tokenFootprint } from "@/lib/dm/board-reach";
import { skyMomentOf } from "@/lib/dm/sun-logic";
import { lightSourcesWithZones, lightsWithZones, sightTerrainFor } from "@/lib/dm/zone-rules";
import { weatherObscurementTiles } from "@/lib/srd/weather";

// The squares of a board the party sees now, by the light and the senses the
// players' own boards are drawn with (view.ts), and always the squares they
// stand on. For a line everyone reads: what happened behind a shut door is
// the GM's to know (moving-parts.ts tell).
export function partySight(map: BattleMap): Set<number> {
  const tokens = listTokens(map.id);
  const clock = getClock(map.campaignId);
  const sources = lightSourcesWithZones(map);
  const seen = new Set<number>();
  for (const token of tokens) {
    const sheet = token.kind === "pc" ? getSheetById(token.refId) : null;
    if (!sheet) {
      continue;
    }
    const senses = sheetSenses(sheet);
    footprintIndexes(map.width, token, tokenFootprint(token)).forEach((index) => seen.add(index));
    visibleTiles(
      {
        terrain: sightTerrainFor(map, { ...senses, self: sheet.id }),
        width: map.width,
        height: map.height,
        ambient: effectiveAmbient(map.ambient, map.outdoors, skyMomentOf(clock), clock.weather),
        zones: lightsWithZones(map, sheet.id),
        obscureBeyond: map.outdoors ? weatherObscurementTiles(clock.weather) : Infinity,
      },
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
      sources,
    ).forEach((index) => seen.add(index));
  }
  return seen;
}

// The same with the squares any of them has explored: what the party knows
// is there, whether or not anyone is looking.
export function partyKnows(map: BattleMap): Set<number> {
  const known = partySight(map);
  for (const token of listTokens(map.id)) {
    if (token.kind === "pc") {
      getExplored(map.id, token.refId, map.width * map.height).forEach((index) => known.add(index));
    }
  }
  return known;
}
