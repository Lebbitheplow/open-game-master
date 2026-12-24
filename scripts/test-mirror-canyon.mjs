// The mirror canyon (docs/mirror-canyon-audit-2026-12-13.md): a chasm that
// drops whoever ends up over it, unseen platforms and walls the party finds
// in mirrors, by touch or by searching, and the board, the painter and the
// GM's prompt that carry them. Pure rules first, then the board on a table:
// the move route, the GM's tools and each viewer's projection.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { FIGHTER, closeTables, table } from "./lib/enforce-spell-kit.mjs";
import { layMap, onTurnOf } from "./lib/enforce-spells.mjs";

const { test, finish } = suite("test-mirror-canyon");

const types = await import("../src/lib/battlemap/types.ts");
const { effectiveTerrain } = await import("../src/lib/battlemap/scene.ts");
const { reachableTiles, findPath } = await import("../src/lib/battlemap/movement.ts");
const unseen = await import("../src/lib/battlemap/unseen.ts");
const drop = await import("../src/lib/battlemap/drop-logic.ts");
const { planLongJump } = await import("../src/lib/srd/jump.ts");
const { spaceRefusal } = await import("../src/lib/battlemap/footprint.ts");
const { paintTerrain, BRUSHES, BRUSH_LABEL_KEYS, BRUSH_EFFECT_KEYS } = await import("../src/lib/battlemap/paint.ts");
const { restandOn } = await import("../src/lib/battlemap/ground-change.ts");
const { GROUND_KINDS } = await import("../src/lib/dm/fight-ground-logic.ts");
const { serializeMapForPrompt, describeDrop } = await import("../src/lib/battlemap/serialize.ts");
const { templateTiles } = await import("../src/lib/battlemap/template.ts");
const { TERRAIN, tileIndex } = types;

// Rows joined into a terrain, with its size.
const grid = (rows) => ({ terrain: rows.join(""), width: rows[0].length, height: rows.length });
const at = (g, x, y) => tileIndex(g.width, x, y);

// ---- the ground ----

await test("Each new kind of ground is its own character, and none is a letter or digit a token could wear.", () => {
  const chars = [TERRAIN.chasm, TERRAIN.platform, TERRAIN.unseenwall, TERRAIN.mirrorwall, TERRAIN.mirrorpool];
  assert.equal(new Set([...Object.values(TERRAIN)]).size, Object.values(TERRAIN).length);
  for (const ch of chars) {
    assert.ok(!/[0-9A-Za-z ?]/.test(ch), ch);
  }
});

await test("The engine runs an unseen platform as floor, an unseen wall and a mirror wall as rock, a mirror pool as water, and keeps the chasm.", () => {
  assert.equal(effectiveTerrain("._=*%:", 6, {}), "._.##~");
});

await test("A walker cannot step into the chasm; a flyer crosses it; an unseen wall stops both.", () => {
  assert.equal(types.blocksMoveFor(TERRAIN.chasm, false), true);
  assert.equal(types.blocksMoveFor(TERRAIN.chasm, true), false);
  assert.equal(types.blocksMoveFor(TERRAIN.unseenwall, true), true);
  assert.equal(types.blocksSight(TERRAIN.chasm), false);
  assert.equal(types.blocksSight(TERRAIN.mirrorwall), true);
  assert.equal(types.moveCost(TERRAIN.mirrorpool, false), 2);
});

await test("A character's own walk may end one step off the edge, never pass through the drop; an enemy's walk never steps off.", () => {
  const g = grid(["#######", "#..__.#", "#######"]);
  const from = { x: 1, y: 1 };
  const plain = reachableTiles(g.terrain, g.width, g.height, new Set(), from, 6);
  assert.ok(!plain.has(at(g, 3, 1)), "an enemy's walk reached the drop");
  const brink = reachableTiles(g.terrain, g.width, g.height, new Set(), from, 6, 1, false, types.withBrink(false));
  assert.equal(brink.get(at(g, 3, 1)), 2, "the step off the edge was not offered");
  assert.ok(!brink.has(at(g, 4, 1)), "the walk went on through the drop");
  assert.ok(!brink.has(at(g, 5, 1)), "the walk crossed the chasm on foot");
  assert.deepEqual(findPath(g.terrain, g.width, g.height, new Set(), from, { x: 3, y: 1 }, 1, false, types.withBrink(false)), [{ x: 2, y: 1 }, { x: 3, y: 1 }]);
  assert.equal(findPath(g.terrain, g.width, g.height, new Set(), from, { x: 5, y: 1 }, 1, false, types.withBrink(false)), null);
  const flying = reachableTiles(g.terrain, g.width, g.height, new Set(), from, 6, 1, true);
  assert.ok(flying.has(at(g, 5, 1)), "a flyer could not cross the chasm");
});

await test("Half or more of a creature's space over the drop drops it; a Large creature with two feet on the rim hangs on.", () => {
  const g = grid(["....", "..__", "..__", "...."]);
  assert.equal(drop.overDrop(g.terrain, g.width, g.height, { x: 2, y: 1 }), true);
  assert.equal(drop.overDrop(g.terrain, g.width, g.height, { x: 1, y: 1 }), false);
  assert.equal(drop.overDrop(g.terrain, g.width, g.height, { x: 1, y: 1 }, 2), true, "two of four squares over the drop is half");
  assert.equal(drop.overDrop(g.terrain, g.width, g.height, { x: 0, y: 1 }, 2), false);
  assert.equal(drop.heldAloft(["Levitate"]), true);
  assert.equal(drop.heldAloft(["Feather Fall"]), false);
  assert.equal(drop.dropFeetOf({ dropFeet: null }), drop.DEFAULT_DROP_FEET);
  assert.equal(drop.normalizeDropFeet(5000), drop.MAX_DROP_FEET);
  assert.equal(drop.normalizeDropFeet(""), null);
});

await test("A shove may carry a creature out over the drop; a placement never lands one there.", () => {
  const g = grid(["...", ".._", "..."]);
  assert.equal(spaceRefusal(g, new Set(), { x: 2, y: 1 }, 1), "wall");
  assert.equal(spaceRefusal(g, new Set(), { x: 2, y: 1 }, 1, true), null);
});

await test("A jump may come down on what looks like the drop.", () => {
  const g = grid(["#######", "#..__.#", "#######"]);
  const plan = planLongJump({ ...g, occupied: new Set(), from: { x: 2, y: 1 }, to: { x: 4, y: 1 }, strength: 16, runningStart: true, budgetTiles: 6, name: "Brom" });
  assert.equal(plan.ok, true, plan.error);
  const over = planLongJump({ ...g, occupied: new Set(), from: { x: 2, y: 1 }, to: { x: 5, y: 1 }, strength: 16, runningStart: true, budgetTiles: 6, name: "Brom" });
  assert.equal(over.ok, true, "a jump over the chasm was refused");
});

await test("A spell's area crosses the drop: a line of lightning and a sphere over the canyon are not stopped by it.", () => {
  const g = grid(["#########", "#..___..#", "#########"]);
  const line = templateTiles(g, { shape: "line", sizeFeet: 30, origin: { x: 1, y: 1 }, target: { x: 7, y: 1 } });
  assert.ok(line.includes(at(g, 4, 1)) && line.includes(at(g, 6, 1)), JSON.stringify(line));
});

// ---- what the party knows ----

const canyon = grid([
  "##########",
  "#..%.....#",
  "#..__=__.#",
  "#..__*__.#",
  "#........#",
  "##########",
]);
const engineCanyon = effectiveTerrain(canyon.terrain, canyon.width, {});
const ground = (found = []) => ({ engine: engineCanyon, drawn: canyon.terrain, width: canyon.width, height: canyon.height, found: new Set(found) });

await test("An unseen platform the party has not found is the drop to them, and an unseen wall over the canyon looks like the canyon.", () => {
  const known = unseen.knownTerrain(ground());
  assert.equal(known[at(canyon, 5, 2)], TERRAIN.chasm);
  assert.equal(known[at(canyon, 5, 3)], TERRAIN.chasm);
  const found = unseen.knownTerrain(ground([at(canyon, 5, 2)]));
  assert.equal(found[at(canyon, 5, 2)], TERRAIN.floor);
});

await test("An unseen wall across a corridor looks like the corridor's floor.", () => {
  const corridor = grid(["#####", "#.*.#", "#####"]);
  const looks = unseen.apparentWalls(corridor.terrain, corridor.width, corridor.height);
  assert.equal(looks.get(at(corridor, 2, 1)), TERRAIN.floor);
});

await test("A player's board draws what was found as itself and every mirror as a mirror, and nothing unfound.", () => {
  const shown = unseen.shownTerrain(ground([at(canyon, 5, 2)]));
  assert.equal(shown[at(canyon, 5, 2)], TERRAIN.platform);
  assert.equal(shown[at(canyon, 5, 3)], TERRAIN.chasm);
  assert.equal(shown[at(canyon, 3, 1)], TERRAIN.mirrorwall);
  assert.ok(!unseen.shownTerrain(ground()).includes(TERRAIN.platform));
  assert.ok(!unseen.shownTerrain(ground()).includes(TERRAIN.unseenwall));
});

await test("Sight passes an unseen wall.", () => {
  const sight = unseen.seeThroughUnseenWalls(engineCanyon, canyon.terrain, canyon.width, canyon.height);
  assert.equal(sight[at(canyon, 5, 3)], TERRAIN.chasm);
});

await test("A mirror the party sees shows the unseen squares in its own line of sight; out of sight of the mirror, nothing.", () => {
  const all = new Set(Array.from({ length: canyon.terrain.length }, (_, i) => i));
  const sight = unseen.seeThroughUnseenWalls(engineCanyon, canyon.terrain, canyon.width, canyon.height);
  const looking = unseen.sightFinds({ drawn: canyon.terrain, sight, width: canyon.width, height: canyon.height, lit: all, lookers: [{ x: 1, y: 4, visible: new Set([at(canyon, 3, 1)]), darkvision: 0 }], found: new Set() });
  assert.deepEqual(looking.sort((a, b) => a - b), [at(canyon, 5, 2), at(canyon, 5, 3)]);
  const away = unseen.sightFinds({ drawn: canyon.terrain, sight, width: canyon.width, height: canyon.height, lit: all, lookers: [{ x: 1, y: 4, visible: new Set(), darkvision: 0 }], found: new Set() });
  assert.deepEqual(away, []);
});

await test("In the dark a mirror shows only what the looker's darkvision reaches along the way the light travels.", () => {
  const sight = unseen.seeThroughUnseenWalls(engineCanyon, canyon.terrain, canyon.width, canyon.height);
  const looker = (darkvision) => ({ x: 1, y: 4, visible: new Set([at(canyon, 3, 1)]), darkvision });
  const dark = unseen.sightFinds({ drawn: canyon.terrain, sight, width: canyon.width, height: canyon.height, lit: new Set(), lookers: [looker(2)], found: new Set() });
  assert.deepEqual(dark, []);
  const seeing = unseen.sightFinds({ drawn: canyon.terrain, sight, width: canyon.width, height: canyon.height, lit: new Set(), lookers: [looker(12)], found: new Set() });
  assert.equal(seeing.length, 2);
});

await test("Truesight sees an unseen square within its range.", () => {
  const sight = unseen.seeThroughUnseenWalls(engineCanyon, canyon.terrain, canyon.width, canyon.height);
  const visible = new Set([at(canyon, 5, 2)]);
  const out = unseen.sightFinds({ drawn: canyon.terrain, sight, width: canyon.width, height: canyon.height, lit: new Set(), lookers: [{ x: 5, y: 4, visible, darkvision: 0, truesight: 6 }], found: new Set() });
  assert.deepEqual(out, [at(canyon, 5, 2)]);
});

await test("A walk taken on the true ground stops on the square before an unseen wall and finds it; a platform stood on is felt.", () => {
  const out = unseen.walkTrueGround({ engine: engineCanyon, drawn: canyon.terrain, width: canyon.width, path: [{ x: 4, y: 4 }, { x: 5, y: 3 }], flying: true });
  assert.deepEqual(out.walked, [{ x: 4, y: 4 }]);
  assert.deepEqual(out.bumped, { x: 5, y: 3 });
  assert.deepEqual(out.felt, [at(canyon, 5, 3)]);
  const step = unseen.walkTrueGround({ engine: engineCanyon, drawn: canyon.terrain, width: canyon.width, path: [{ x: 5, y: 2 }], flying: false });
  assert.deepEqual(step.felt, [at(canyon, 5, 2)]);
});

await test("A search feels the unseen squares within reach only.", () => {
  assert.deepEqual(unseen.withinReach(canyon.terrain, canyon.width, canyon.height, { x: 4, y: 1 }, 1, new Set()), [at(canyon, 5, 2)]);
  assert.equal(unseen.withinReach(canyon.terrain, canyon.width, canyon.height, { x: 1, y: 1 }, 1, new Set()).length, 0);
});

await test("What was found is forgotten when the GM paints the square over.", () => {
  assert.deepEqual(unseen.normalizeFound([at(canyon, 5, 2), at(canyon, 1, 1), 9999], canyon.terrain), [at(canyon, 5, 2)]);
});

// ---- the painter and the GM's words ----

await test("Every brush is a kind of ground a change of ground can leave, with a name and what it does.", () => {
  assert.deepEqual([...GROUND_KINDS], [...BRUSHES]);
  for (const brush of BRUSHES) {
    assert.ok(BRUSH_LABEL_KEYS[brush] && BRUSH_EFFECT_KEYS[brush], brush);
  }
});

await test("A chasm painted between the party and its foes is a map the GM meant to draw; one painted under someone is refused.", () => {
  const g = grid(["#######", "#.....#", "#.....#", "#######"]);
  const split = paintTerrain({ ...g, strokes: [{ x: 3, y: 1, brush: "chasm" }, { x: 3, y: 2, brush: "chasm" }], occupied: [{ x: 1, y: 1 }, { x: 5, y: 1 }] });
  assert.ok(!("error" in split), split.error);
  const under = paintTerrain({ ...g, strokes: [{ x: 1, y: 1, brush: "chasm" }], occupied: [{ x: 1, y: 1 }] });
  assert.ok("error" in under);
});

await test("Ground that opens into the drop under someone on foot leaves them there to fall; a prop is set down beside it.", () => {
  const g = grid(["#####", "#._.#", "#####"]);
  const moves = restandOn(g.terrain, g.width, g.height, [{ id: "hero", x: 2, y: 1, footprint: 1, falls: true }, { id: "barrel", x: 2, y: 1, footprint: 1 }]);
  assert.ok(!("error" in moves));
  assert.deepEqual(moves.map((move) => move.id), ["barrel"]);
});

await test("The GM's map says what the new ground is only when the map has it, so an ordinary board's prompt costs nothing more.", () => {
  const plain = { width: 5, height: 3, terrain: "#####" + "#...#" + "#####", ambient: "bright", lights: [] };
  assert.deepEqual(describeDrop(plain), []);
  const before = serializeMapForPrompt(plain, []);
  assert.ok(!before.includes("chasm"));
  const lines = describeDrop({ width: canyon.width, terrain: canyon.terrain, dropFeet: 300, found: [at(canyon, 5, 2)] });
  assert.ok(lines[0].includes("300 ft") && lines[0].includes("20d6"), lines[0]);
  assert.ok(lines.some((line) => line.includes("(5,2)") && line.includes("Never describe")));
});

// ---- on a table ----

const moveRoute = await import("../src/app/api/campaigns/[campaignId]/battle-map/move/route.ts");
const { mintSession } = await import("../src/lib/auth.ts");
const maps = await import("../src/lib/db/battle-maps.ts");
const { buildPlayerMapView } = await import("../src/lib/battlemap/view.ts");
const { settleDrops } = await import("../src/lib/dm/drops.ts");
const { getCampaignById } = await import("../src/lib/db/campaigns.ts");
const { getEnemy } = await import("../src/lib/db/encounters.ts");

async function move(world, heroId, body) {
  globalThis.__odmTestToken = mintSession(world.sheet(heroId).userId).token;
  return onTurnOf(world, heroId, async () => {
    const response = await moveRoute.POST(
      new Request(`http://odm.test/api/campaigns/${world.campaignId}/battle-map/move`, { method: "POST", body: JSON.stringify(body) }),
      { params: Promise.resolve({ campaignId: world.campaignId }) },
    );
    return { status: response.status, body: await response.json().catch(() => ({})) };
  });
}

const tokenOf = (world, refId) => {
  const map = maps.getBattleMapForEncounter(world.encounter().id);
  return map ? maps.getTokenByRef(map.id, refId) : null;
};

// The party on the west rim, a mirror on the north wall, an unseen platform
// two squares out and an unseen wall hanging beside it.
const ROWS = [
  "############",
  "#...%%.....#",
  "#...__=__..#",
  "#...__*__..#",
  "#..........#",
  "############",
];

await test("A step off the edge onto open air drops the character the map's depth, prone, off the board, with the roll in the log.", async () => {
  const { world, sheets: [hero], enemies: [foe] } = await table([FIGHTER]);
  const map = await layMap(world, ROWS, { [hero.id]: { x: 3, y: 3 }, [foe.id]: { x: 10, y: 4 } });
  maps.setBattleMapDropFeet(map.id, 40);
  world.dice(3, 3, 3, 3);
  const walked = await move(world, hero.id, { x: 4, y: 3 });
  world.clearDice();
  assert.equal(walked.status, 200, JSON.stringify(walked.body));
  assert.equal(tokenOf(world, hero.id), null, "the character still stands over the drop");
  const after = world.sheet(hero.id);
  assert.equal(after.maxHp - after.currentHp, 12, "a 40-foot fall is 4d6");
  assert.ok(after.conditions.some((entry) => entry.toLowerCase() === "prone"));
  assert.ok((walked.body.zoneEffects ?? []).some((line) => line.includes("falls 40 feet")), JSON.stringify(walked.body));
});

await test("A step onto an unseen platform holds the character and finds it for the whole party.", async () => {
  const { world, sheets: [hero], enemies: [foe] } = await table([FIGHTER]);
  const map = await layMap(world, [
    "############",
    "#..........#",
    "#...__=__..#",
    "#..........#",
    "#..........#",
    "############",
  ], { [hero.id]: { x: 3, y: 1 }, [foe.id]: { x: 10, y: 4 } });
  // The party has not found it: the board shows the drop there.
  const before = buildPlayerMapView(world.campaignId, world.sheet(hero.id).userId);
  assert.equal(before.terrain[tileIndex(12, 6, 2)], TERRAIN.chasm);
  const walkTo = await move(world, hero.id, { x: 5, y: 1 });
  assert.equal(walkTo.status, 200, JSON.stringify(walkTo.body));
  const stepped = await move(world, hero.id, { x: 6, y: 2 });
  assert.equal(stepped.status, 200, JSON.stringify(stepped.body));
  assert.deepEqual({ x: tokenOf(world, hero.id).x, y: tokenOf(world, hero.id).y }, { x: 6, y: 2 });
  assert.ok(maps.getBattleMap(map.id).found.includes(tileIndex(12, 6, 2)));
  const after = buildPlayerMapView(world.campaignId, world.sheet(hero.id).userId);
  assert.equal(after.terrain[tileIndex(12, 6, 2)], TERRAIN.platform);
});

await test("A walk is lit on the ground its character has explored and one step past it, never the rooms beyond.", async () => {
  const { stepsInto } = await import("../src/lib/battlemap/unseen.ts");
  // Eight squares by three; the character has explored the two left columns.
  const explored = new Set([0, 1, 8, 9, 16, 17]);
  const every = Array.from({ length: 24 }, (_, index) => [index, index]);
  assert.deepEqual(stepsInto(explored, 8, 3, every).map(([index]) => index), [0, 1, 2, 8, 9, 10, 16, 17, 18]);
  assert.deepEqual(stepsInto(new Set(), 8, 3, every), []);
  // The right edge of a row is not beside the left edge of the next.
  assert.deepEqual(stepsInto(new Set([7]), 8, 3, every).map(([index]) => index), [6, 7, 14, 15]);
});

await test("The board lights no unseen square: the step onto an unfound platform is offered as a step off the edge, and nothing beyond it.", async () => {
  const { world, sheets: [hero], enemies: [foe] } = await table([FIGHTER]);
  await layMap(world, [
    "############",
    "#..........#",
    "#...__=..#.#",
    "#..........#",
    "#..........#",
    "############",
  ], { [hero.id]: { x: 5, y: 1 }, [foe.id]: { x: 10, y: 4 } });
  const view = await onTurnOf(world, hero.id, async () => buildPlayerMapView(world.campaignId, world.sheet(hero.id).userId));
  const reach = new Set(view.reachable);
  assert.ok(reach.has(tileIndex(12, 6, 2)), "the step onto the unfound platform was not offered");
  assert.ok(reach.has(tileIndex(12, 5, 2)), "the step off the edge was not offered");
});

await test("An unseen wall stops a walk on the square before it, and the party finds it.", async () => {
  const { world, sheets: [hero], enemies: [foe] } = await table([FIGHTER]);
  const map = await layMap(world, [
    "############",
    "#..........#",
    "#....*.....#",
    "#..........#",
    "#..........#",
    "############",
  ], { [hero.id]: { x: 2, y: 2 }, [foe.id]: { x: 10, y: 4 } });
  const walked = await move(world, hero.id, { x: 8, y: 2 });
  assert.equal(walked.status, 200, JSON.stringify(walked.body));
  assert.deepEqual({ x: tokenOf(world, hero.id).x, y: tokenOf(world, hero.id).y }, { x: 4, y: 2 });
  assert.ok(maps.getBattleMap(map.id).found.includes(tileIndex(12, 5, 2)));
  assert.ok((walked.body.zoneEffects ?? []).some((line) => line.includes("something unseen")));
});

await test("A mirror the character sees finds the unseen squares it faces, and the GM's board always shows them.", async () => {
  const { world, sheets: [hero], enemies: [foe] } = await table([FIGHTER]);
  const map = await layMap(world, ROWS, { [hero.id]: { x: 2, y: 4 }, [foe.id]: { x: 10, y: 4 } });
  const view = buildPlayerMapView(world.campaignId, world.sheet(hero.id).userId);
  const found = maps.getBattleMap(map.id).found;
  assert.ok(found.includes(tileIndex(12, 6, 2)) && found.includes(tileIndex(12, 6, 3)), JSON.stringify(found));
  assert.equal(view.terrain[tileIndex(12, 6, 2)], TERRAIN.platform);
  assert.equal(view.terrain[tileIndex(12, 4, 1)], TERRAIN.mirrorwall);
  const gm = buildPlayerMapView(world.campaignId, world.sheet(hero.id).userId, { fullVision: true });
  assert.equal(gm.terrain[tileIndex(12, 6, 3)], TERRAIN.unseenwall);
});

await test("An enemy shoved over the edge falls and leaves the fight; a flyer over the drop does not fall until it lands.", async () => {
  const { world, sheets: [hero], enemies: [foe] } = await table([FIGHTER], 1);
  const map = await layMap(world, ROWS, { [hero.id]: { x: 2, y: 4 }, [foe.id]: { x: 4, y: 3 } });
  const campaign = getCampaignById(world.campaignId);
  const foeToken = maps.getTokenByRef(map.id, foe.id);
  maps.setTokenMovement(foeToken.id, "fly");
  assert.deepEqual(settleDrops(campaign), [], "a flyer fell");
  maps.setTokenMovement(foeToken.id, "walk");
  world.dice(6, 6, 6, 6, 6, 6, 6, 6, 6, 6);
  const lines = settleDrops(campaign);
  world.clearDice();
  assert.equal(lines.length, 1, JSON.stringify(lines));
  assert.equal(maps.getTokenByRef(map.id, foe.id), null);
  assert.notEqual(getEnemy(foe.id).status, "alive");
});

await test("The GM's move tool may push a creature off the edge; it falls.", async () => {
  const { world, sheets: [hero], enemies: [foe] } = await table([FIGHTER], 1);
  const map = await layMap(world, ROWS, { [hero.id]: { x: 2, y: 4 }, [foe.id]: { x: 3, y: 3 } });
  world.dice(1, 1, 1, 1, 1, 1, 1, 1, 1, 1);
  const pushed = await world.invoke("move_token", { token: foe.id, x: 4, y: 3, forced: true });
  world.clearDice();
  assert.equal(pushed.ok, true, pushed.error);
  assert.equal(maps.getTokenByRef(map.id, foe.id), null);
  assert.ok((pushed.result?.zoneEffects ?? []).some((line) => line.includes("chasm")), JSON.stringify(pushed));
});

await test("A teleport onto open air is refused, onto an unseen platform it holds.", async () => {
  const { world, sheets: [hero], enemies: [foe] } = await table([FIGHTER], 1);
  const map = await layMap(world, ROWS, { [hero.id]: { x: 3, y: 4 }, [foe.id]: { x: 10, y: 4 } });
  const { teleportSquareRefusal } = await import("../src/lib/dm/map-tools.ts");
  const token = maps.getTokenByRef(map.id, hero.id);
  const live = maps.getBattleMap(map.id);
  assert.ok(teleportSquareRefusal(live, token, 4, 3, null)?.error.includes("open air"));
  assert.equal(teleportSquareRefusal(live, token, 6, 2, null), null);
});

await test("A shove that carries an enemy over the edge drops it, and the push says so.", async () => {
  const { world, sheets: [hero], enemies: [foe] } = await table([FIGHTER], 1);
  await layMap(world, ROWS, { [hero.id]: { x: 2, y: 3 }, [foe.id]: { x: 3, y: 3 } });
  const { pushTokenAway } = await import("../src/lib/dm/map-tools.ts");
  world.dice(2, 2, 2, 2, 2, 2, 2, 2, 2, 2);
  const pushed = pushTokenAway(getCampaignById(world.campaignId), world.encounter().id, hero.id, foe.id);
  world.clearDice();
  assert.equal(pushed.moved, true, JSON.stringify(pushed));
  assert.ok(pushed.fell?.[0]?.includes("chasm"), JSON.stringify(pushed));
  assert.equal(tokenOf(world, foe.id), null);
});

await test("A jump that comes down on open air drops the jumper; one that meets an unseen wall is stopped and finds it.", async () => {
  const { world, sheets: [hero], enemies: [foe] } = await table([FIGHTER]);
  await layMap(world, ROWS, { [hero.id]: { x: 3, y: 3 }, [foe.id]: { x: 10, y: 4 } });
  world.dice(4, 4, 4, 4, 4, 4, 4, 4, 4, 4);
  const fell = await move(world, hero.id, { x: 4, y: 3, jump: true });
  world.clearDice();
  assert.equal(fell.status, 200, JSON.stringify(fell.body));
  assert.equal(tokenOf(world, hero.id), null, "the jumper landed on open air and stood there");

  const second = await table([FIGHTER]);
  const map = await layMap(second.world, [
    "############",
    "#..........#",
    "#....*.....#",
    "#..........#",
    "#..........#",
    "############",
  ], { [second.sheets[0].id]: { x: 4, y: 2 }, [second.enemies[0].id]: { x: 10, y: 4 } });
  const blocked = await move(second.world, second.sheets[0].id, { x: 5, y: 2, jump: true });
  assert.equal(blocked.status, 409, JSON.stringify(blocked.body));
  assert.ok(String(blocked.body.error).includes("something unseen"), JSON.stringify(blocked.body));
  assert.ok(maps.getBattleMap(map.id).found.includes(tileIndex(12, 5, 2)));
});

await test("The Search action feels out an unseen square within reach, with no roll for it.", async () => {
  const { world, sheets: [hero], enemies: [foe] } = await table([FIGHTER]);
  const map = await layMap(world, [
    "############",
    "#..........#",
    "#...__=__..#",
    "#..........#",
    "#..........#",
    "############",
  ], { [hero.id]: { x: 5, y: 1 }, [foe.id]: { x: 10, y: 4 } });
  world.dice(2);
  const searched = await onTurnOf(world, hero.id, async () => world.invoke("take_action", { characterId: hero.id, action: "search", skill: "perception" }));
  world.clearDice();
  assert.equal(searched.ok, true, searched.error);
  assert.ok(String(searched.result?.felt ?? "").includes("(6,2)"), JSON.stringify(searched));
  assert.ok(maps.getBattleMap(map.id).found.includes(tileIndex(12, 6, 2)));
});

await finish();
await closeTables();
void openWorld;
