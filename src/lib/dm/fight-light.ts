import { effectiveAmbient, outdoorsForTheme } from "@/lib/battlemap/daylight";
import type { MapTheme } from "@/lib/battlemap/generate";
import { hasLineOfSight } from "@/lib/battlemap/los";
import type { LightZone } from "@/lib/battlemap/scene";
import type { AmbientLight, MapLight } from "@/lib/battlemap/types";
import { campaignLanguage } from "@/lib/db/campaigns";
import { getClock } from "@/lib/db/clock";
import { getCurrentLocation } from "@/lib/db/locations";
import { placeLight } from "@/lib/dm/place-light";
import { offBoardLight } from "@/lib/dm/notice-logic";
import { skyMomentOf } from "@/lib/dm/sun-logic";

// The light a fight opens in: the one the party stood in a moment before, and
// the one the words give the enemies.
//
// A board had a light of its own. A lit inn went dim as the first chair was
// thrown, a lamp-lit street and a widow's house filed under the town's sound
// went as black as the open country at night, and three men the GM had just put
// round a campfire could not be seen (player report, 2026-12-31: "the AI said I
// couldn't see something it had just described to me").

const LEVEL: Record<AmbientLight, number> = { dark: 0, dim: 1, bright: 2 };
const brighter = (one: AmbientLight, other: AmbientLight) => LEVEL[one] > LEVEL[other];

export type FightLight = {
  // The board's own light, where its theme's is not to be used.
  ambient?: AmbientLight;
  // Under a roof although its ground is drawn as open.
  outdoors?: false;
  // Light laid over the whole board: a town's lamps by night, a moon.
  over: AmbientLight | null;
  // Light on the enemies and round them: the fire they sit at.
  onFoes: boolean;
  // Light inside the building the party is in, when it is not the board's.
  inside: AmbientLight | null;
  // What the open ground of it lies in.
  level: AmbientLight;
};

// `scene`: the ground the fight is on when it is not the place's own. `said`:
// how the words have the enemies lit (fight-placement-logic.ts).
export function lightForFight(campaignId: string, fight: { theme: MapTheme; scene?: string; building?: boolean; said?: AmbientLight | null }): FightLight {
  const clock = getClock(campaignId);
  const sky = effectiveAmbient("bright", true, skyMomentOf(clock), clock.weather);
  const place = placeLight(campaignId, fight.scene);
  const said = fight.said ?? null;
  if (!outdoorsForTheme(fight.theme)) {
    const ambient = said ?? place.light ?? undefined;
    return { ...(ambient ? { ambient } : {}), over: null, onFoes: false, inside: null, level: ambient ?? (fight.theme === "cave" ? "dark" : "dim") };
  }
  const roofed = place.kind === "indoors" || place.kind === "underground";
  if (roofed && !fight.building) {
    const ambient = said ?? place.light ?? "bright";
    return { ambient, outdoors: false, over: null, onFoes: false, inside: null, level: ambient };
  }
  // Under the sky words only add light: a dark wood at noon is still day. A
  // moon or a far glow lies over everything, a fire on those who sit at it.
  const street = !roofed && place.light && brighter(place.light, sky) ? place.light : null;
  const over = said === "dim" && brighter("dim", street ?? sky) ? "dim" : street;
  const level = over ?? sky;
  const home = getCurrentLocation(campaignId);
  // Where people live it is lit, unless the place says otherwise.
  const inside = fight.building ? offBoardLight({ sky: skyMomentOf(clock), place: { scene: "tavern_quiet", name: home?.name, description: home?.layoutDescription }, language: campaignLanguage(campaignId) }) : null;
  return { over, onFoes: said === "bright" && level !== "bright", inside: inside && inside !== level ? inside : null, level };
}

type Box = { x0: number; y0: number; x1: number; y1: number };

export function lightZones(light: FightLight, board: { width: number; height: number }, building?: Box): LightZone[] {
  const whole: Box = { x0: 0, y0: 0, x1: board.width - 1, y1: board.height - 1 };
  return [
    ...(light.over ? [{ ...whole, ambient: light.over, kind: "light" as const }] : []),
    ...(light.inside && building ? [{ x0: building.x0, y0: building.y0, x1: building.x1, y1: building.y1, ambient: light.inside, kind: "light" as const }] : []),
  ];
}

// A fire in the middle of them: bright 20 feet round it and dim 20 more, as a
// torch is. More fires for a side strung out along the board, or with a rock
// or a wall between some of them and the first.
const FIRE = { brightRadius: 4, dimRadius: 8 };
const MOST_FIRES = 4;

export function foeLights(light: FightLight, foes: ReadonlyArray<{ x: number; y: number }>, board: { terrain: string; width: number }): MapLight[] {
  const fires: MapLight[] = [];
  let dark = light.onFoes ? [...foes] : [];
  while (dark.length && fires.length < MOST_FIRES) {
    const reached = (at: { x: number; y: number }) => dark.filter((foe) => Math.max(Math.abs(foe.x - at.x), Math.abs(foe.y - at.y)) <= FIRE.brightRadius && hasLineOfSight(board.terrain, board.width, at.x, at.y, foe.x, foe.y));
    const at = dark.reduce((best, foe) => (reached(foe).length > reached(best).length ? foe : best), dark[0]);
    const lit = new Set(reached(at));
    fires.push({ x: at.x, y: at.y, ...FIRE });
    dark = dark.filter((foe) => !lit.has(foe));
  }
  return fires;
}
