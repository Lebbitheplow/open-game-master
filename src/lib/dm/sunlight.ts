// Whether the fight is in direct sunlight: an outdoor battle map whose sky,
// by the table's clock and weather, gives bright light with the sun out.
// Sunlight Sensitivity (drow) reads it for attack rolls and for Perception
// by sight. Off a map the engine cannot tell a sunny road from a cellar, and
// nothing is imposed. An overcast day is bright light (daylight.ts) with the
// sun behind cloud: no direct sunlight falls under it.
import { getClock } from "@/lib/db/clock";
import { effectiveAmbient } from "@/lib/battlemap/daylight";
import { getActiveBattleMap } from "@/lib/battlemap/view";
import { skyMomentOf } from "@/lib/dm/sun-logic";

export function inDirectSunlight(campaignId: string): boolean {
  const map = getActiveBattleMap(campaignId);
  if (!map || !map.outdoors) {
    return false;
  }
  const clock = getClock(campaignId);
  return clock.weather?.sky !== "overcast" && effectiveAmbient(map.ambient, true, skyMomentOf(clock), clock.weather) === "bright";
}
