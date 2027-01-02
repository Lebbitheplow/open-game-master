// The light that falls on one square of a battle map, before anybody's eyes
// (SRD 5.1, Vision and Light): the board's ambient there (a zone's, the sky's
// by the hour outdoors), raised by any lamp or carried light that reaches the
// square, bright inside its bright radius and dim out to its dim one. Magical
// darkness is named apart: no lamp lifts it. The one rule for what a
// character sees by (place-light.ts boardLightFor) and for a feature that
// asks for dim light or darkness (one-with-shadows.ts brightSquare), which
// took the dim ring of a lamp for bright light.
import { getClock } from "@/lib/db/clock";
import { listTokens, type BattleMap } from "@/lib/db/battle-maps";
import { effectiveAmbient } from "@/lib/battlemap/daylight";
import { hasLineOfSight } from "@/lib/battlemap/los";
import { ambientAt, magicalDarknessAt } from "@/lib/battlemap/scene";
import { carriedDimRadius, chebyshev, type AmbientLight } from "@/lib/battlemap/types";
import type { Light } from "@/lib/dm/notice-logic";
import { skyMomentOf } from "@/lib/dm/sun-logic";
import { lightSourcesWithZones, lightsWithZones } from "@/lib/dm/zone-rules";

// The light of the board as a whole, in a word: the sky's by the hour, or what
// is laid over all of it (a town's lamps by night, fight-light.ts).
export function boardAmbient(map: BattleMap): AmbientLight {
  const clock = getClock(map.campaignId);
  const base = effectiveAmbient(map.ambient, map.outdoors, skyMomentOf(clock), clock.weather);
  return map.zones.reduce((light, zone) => (zone.kind === "light" && zone.x0 === 0 && zone.y0 === 0 && zone.x1 === map.width - 1 && zone.y1 === map.height - 1 ? zone.ambient : light), base);
}

export function squareLight(map: BattleMap, at: { x: number; y: number }): Light | "magical_dark" {
  const zones = lightsWithZones(map);
  if (zones.length && magicalDarknessAt(zones, at.x, at.y)) {
    return "magical_dark";
  }
  const clock = getClock(map.campaignId);
  const base = effectiveAmbient(map.ambient, map.outdoors, skyMomentOf(clock), clock.weather);
  let light: Light = zones.length ? ambientAt(zones, at.x, at.y, base) : base;
  const sources = [
    ...lightSourcesWithZones(map),
    ...listTokens(map.id)
      .filter((token) => token.lightRadius > 0)
      .map((token) => ({ x: token.x, y: token.y, brightRadius: token.lightRadius, dimRadius: carriedDimRadius(token) })),
  ];
  for (const source of sources) {
    const apart = chebyshev(source.x, source.y, at.x, at.y);
    if (light === "bright" || apart > source.dimRadius || (apart > 0 && !hasLineOfSight(map.terrain, map.width, source.x, source.y, at.x, at.y))) {
      continue;
    }
    light = apart <= source.brightRadius ? "bright" : "dim";
  }
  return light;
}
