// A table with moving parts on its board, for the two suites that play them
// (scripts/test-moving-parts.mjs, scripts/test-moving-parts-edges.mjs).
import assert from "node:assert/strict";
import { openWorld } from "./enforce-world.mjs";
import { FIGHTER, table } from "./enforce-spell-kit.mjs";
import { layMap, onTurnOf } from "./enforce-spells.mjs";

const { tileIndex } = await import("../../src/lib/battlemap/types.ts");
const { normalizeMovingParts } = await import("../../src/lib/battlemap/moving-parts.ts");
const { partFromPreset } = await import("../../src/lib/battlemap/moving-parts-presets.ts");
const moveRoute = await import("../../src/app/api/campaigns/[campaignId]/battle-map/move/route.ts");
export const partRoute = await import("../../src/app/api/campaigns/[campaignId]/battle-map/part/route.ts");
export const studioRoute = await import("../../src/app/api/campaigns/[campaignId]/dm/map-studio/route.ts");
const { mintSession } = await import("../../src/lib/auth.ts");
export const maps = await import("../../src/lib/db/battle-maps.ts");
const { getActiveBoard } = await import("../../src/lib/db/encounters.ts");
const { createPreparedMap } = await import("../../src/lib/db/prepared-maps.ts");
const { openSceneOnPreparedMap } = await import("../../src/lib/dm/map-library.ts");

export const grid = (rows) => ({ drawn: rows.join(""), ground: rows.join(""), width: rows[0].length, height: rows.length, doors: {} });
export const ROOM = ["########", "#......#", "#......#", "#......#", "#......#", "#......#", "#......#", "########"];
export const HALL = ["############", "#..........#", "#..........#", "#..........#", "#..........#", "############"];
export const preset = (name, input, g = grid(ROOM)) => partFromPreset(name, { id: name, name, ...input }, g.width, g.height);
const HALL_GRID = grid(HALL);
export const on = (name, input) => preset(name, input, HALL_GRID);

export async function post(world, userId, route, path, body) {
  globalThis.__odmTestToken = mintSession(userId).token;
  const response = await route.POST(
    new Request(`http://odm.test/api/campaigns/${world.campaignId}/${path}`, { method: "POST", body: JSON.stringify(body) }),
    { params: Promise.resolve({ campaignId: world.campaignId }) },
  );
  return { status: response.status, body: await response.json().catch(() => ({})) };
}
export const boardOf = (world) => maps.getBattleMapForEncounter(getActiveBoard(world.campaignId).id);
export const tokenOf = (world, refId) => maps.getTokenByRef(boardOf(world).id, refId);
export const spotOf = (world, refId) => ({ x: tokenOf(world, refId).x, y: tokenOf(world, refId).y });
export const charAt = (world, x, y) => boardOf(world).drawnTerrain[tileIndex(boardOf(world).width, x, y)];
export const walk = (world, hero, to) => onTurnOf(world, hero.id, () => post(world, world.sheet(hero.id).userId, moveRoute, "battle-map/move", to));
export const partNow = (world, id) => boardOf(world).movingParts.find((part) => part.id === id);

// A fight on a map of our own with these parts on it.
export async function fight(list, spots = {}, rows = HALL) {
  const seated = await table([FIGHTER]);
  const { world, sheets: [hero], enemies: [foe] } = seated;
  const map = await layMap(world, rows, { [hero.id]: spots.hero ?? { x: 2, y: 2 }, [foe.id]: spots.foe ?? { x: 10, y: 4 } });
  maps.setBattleMapMovingParts(map.id, normalizeMovingParts(list, rows[0].length, rows.length));
  return { world, hero, foe, map };
}
// A scene opened on a library map with these parts on it.
export async function scene(list, { props = [], rows = HALL, others = [], gameSettings = {} } = {}) {
  const world = await openWorld({ gameSettings });
  const hero = world.addHero(FIGHTER);
  const make = (name, movingParts, more = {}) => createPreparedMap({ campaignId: world.campaignId, name, width: rows[0].length, height: rows.length, terrain: rows.join(""), ambient: "bright", theme: "dungeon", seed: 3, movingParts, ...more });
  const extra = others.map((name) => make(name, []));
  const prepared = make("The hall", typeof list === "function" ? list(extra) : list, { scene: { props } });
  const opened = openSceneOnPreparedMap(world.campaign(), prepared.id, "The hall");
  assert.ok(!("error" in opened), JSON.stringify(opened));
  maps.placeToken(tokenOf(world, hero.id).id, 2, 2);
  return { world, hero, prepared, extra };
}
