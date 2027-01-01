// Procedural battle-map generation: determinism, borders, spawn
// connectivity, and steering by the place's scene kind.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { boardForOpening, CLOSE_OPENING_TILES, generateBattleMap, fnv1a, MAP_SIZE, mulberry32, sceneTheme, spotAtDistance, spotsForTokens, tilesBetweenSides } = await import("../src/lib/battlemap/generate.ts");
const { TERRAIN, blocksMove, tileIndex } = await import("../src/lib/battlemap/types.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const base = { seed: fnv1a("encounter-1"), pcCount: 4, enemyCount: 3 };

test("same seed generates identical maps", () => {
  const a = generateBattleMap({ ...base, scene: "crypt" });
  const b = generateBattleMap({ ...base, scene: "crypt" });
  assert.equal(a.terrain, b.terrain);
  assert.deepEqual(a.pcSpawns, b.pcSpawns);
  assert.deepEqual(a.enemySpawns, b.enemySpawns);
});

test("different seeds differ", () => {
  const a = generateBattleMap({ ...base, scene: "plains" });
  const b = generateBattleMap({ ...base, seed: fnv1a("encounter-2"), scene: "plains" });
  assert.notEqual(a.terrain, b.terrain);
});

test("borders are walls", () => {
  const map = generateBattleMap({ ...base, scene: "forest" });
  for (let x = 0; x < map.width; x += 1) {
    assert.equal(map.terrain[tileIndex(map.width, x, 0)], TERRAIN.wall);
    assert.equal(map.terrain[tileIndex(map.width, x, map.height - 1)], TERRAIN.wall);
  }
  for (let y = 0; y < map.height; y += 1) {
    assert.equal(map.terrain[tileIndex(map.width, 0, y)], TERRAIN.wall);
    assert.equal(map.terrain[tileIndex(map.width, map.width - 1, y)], TERRAIN.wall);
  }
});

test("requested spawn counts are honored", () => {
  for (const scene of ["cave", "swamp", "tavern", "river", null]) {
    const map = generateBattleMap({ ...base, scene });
    assert.equal(map.pcSpawns.length, 4, scene);
    assert.equal(map.enemySpawns.length, 3, scene);
  }
});

test("all spawns are mutually reachable", () => {
  for (const seedText of ["e1", "e2", "e3", "e4", "e5"]) {
    const map = generateBattleMap({ ...base, seed: fnv1a(seedText), scene: "cave" });
    const seen = new Set();
    const queue = [map.pcSpawns[0]];
    seen.add(tileIndex(map.width, map.pcSpawns[0].x, map.pcSpawns[0].y));
    while (queue.length) {
      const { x, y } = queue.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        const idx = tileIndex(map.width, nx, ny);
        if (
          nx >= 0 && ny >= 0 && nx < map.width && ny < map.height &&
          !seen.has(idx) && map.terrain[idx] !== TERRAIN.wall
        ) {
          seen.add(idx);
          queue.push({ x: nx, y: ny });
        }
      }
    }
    for (const spot of [...map.pcSpawns, ...map.enemySpawns]) {
      assert.ok(seen.has(tileIndex(map.width, spot.x, spot.y)), `${seedText} spawn unreachable`);
    }
  }
});

test("a fence pens no combatant in: a corridor opens the way as it does through rock", () => {
  // Fields whose fence met a boulder and shut a hero off from the rest.
  for (const seed of [2478053921, 2622459395, 4159780973, 2284078444, 1774165784]) {
    const map = generateBattleMap({ seed, scene: null, pcCount: 2, enemyCount: 1 });
    const start = map.pcSpawns[0];
    const seen = new Set([tileIndex(map.width, start.x, start.y)]);
    const queue = [start];
    while (queue.length) {
      const { x, y } = queue.pop();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const idx = tileIndex(map.width, x + dx, y + dy);
        if (!seen.has(idx) && !blocksMove(map.terrain[idx])) {
          seen.add(idx);
          queue.push({ x: x + dx, y: y + dy });
        }
      }
    }
    for (const spot of [...map.pcSpawns, ...map.enemySpawns]) {
      assert.ok(seen.has(tileIndex(map.width, spot.x, spot.y)), `seed ${seed}: a combatant is penned in`);
    }
  }
});

test("a fight indoors or from ambush opens thirty feet apart unless the story said how far", () => {
  const nearest = (map) => Math.min(...map.enemySpawns.flatMap((enemy) => map.pcSpawns.map((pc) => Math.max(Math.abs(pc.x - enemy.x), Math.abs(pc.y - enemy.y)))));
  for (let seed = 1; seed <= 6; seed += 1) {
    assert.equal(nearest(generateBattleMap({ ...base, seed, scene: "tavern" })), CLOSE_OPENING_TILES, `tavern, seed ${seed}`);
    assert.equal(nearest(generateBattleMap({ ...base, seed, scene: "plains", ambush: true })), CLOSE_OPENING_TILES, `ambush, seed ${seed}`);
    assert.equal(nearest(generateBattleMap({ ...base, seed, scene: "tavern", enemyDistanceTiles: 2 })), 2, `told, seed ${seed}`);
  }
});

test("the scene kind shapes terrain, light and rough ground", () => {
  const cave = generateBattleMap({ ...base, scene: "cave" });
  assert.equal(cave.theme, "cave");
  assert.equal(cave.ambient, "dark");
  const swamp = generateBattleMap({ ...base, scene: "swamp" });
  assert.ok(swamp.terrain.includes(TERRAIN.water));
  const day = generateBattleMap({ ...base, scene: "plains" });
  assert.equal(day.ambient, "bright");
  assert.equal(day.lights.length, 0);
  const tavern = generateBattleMap({ ...base, scene: "tavern" });
  assert.equal(tavern.theme, "interior");
  assert.equal(tavern.ambient, "dim");
  // A place nobody classified is an open field.
  assert.equal(generateBattleMap({ ...base, scene: null }).theme, "field");
  // Rough ground: a desert is the same field with more of it.
  const rough = (scene) => [...generateBattleMap({ ...base, scene }).terrain].filter((ch) => ch === TERRAIN.difficult).length;
  assert.ok(rough("desert") > rough("plains"));
  // A person building a map on purpose outranks the scene.
  const told = generateBattleMap({ ...base, scene: "cave", theme: "forest", ambient: "bright" });
  assert.equal(told.theme, "forest");
  assert.equal(told.ambient, "bright");
});

test("spawns never sit on walls or stack", () => {
  const map = generateBattleMap({ ...base, scene: "dungeon" });
  const taken = new Set();
  for (const spot of [...map.pcSpawns, ...map.enemySpawns]) {
    const idx = tileIndex(map.width, spot.x, spot.y);
    assert.notEqual(map.terrain[idx], TERRAIN.wall);
    assert.ok(!taken.has(idx));
    taken.add(idx);
  }
});

// Issue 741: past the board's edge the enemies had no spawn at all, and the
// fight opened with no tokens. A fight holds eight enemies at most.
const LONG_SCENES = ["cave", "forest", "swamp", "tavern", "river", "dungeon", "plains", null];

test("a long opening distance still gives every token its own walkable tile", () => {
  for (const feet of [60, 100, 200, 600]) {
    for (const scene of LONG_SCENES) {
      for (let seed = 1; seed <= 40; seed += 1) {
        for (const enemyCount of [1, 3, 8]) {
          const map = generateBattleMap({ seed, scene, pcCount: 4, enemyCount, enemyDistanceTiles: feet / 5 });
          const label = `${feet} ft, ${scene}, seed ${seed}, ${enemyCount} enemies`;
          assert.equal(map.pcSpawns.length, 4, label);
          assert.equal(map.enemySpawns.length, enemyCount, label);
          const all = [...map.pcSpawns, ...map.enemySpawns].map((spot) => tileIndex(map.width, spot.x, spot.y));
          assert.equal(new Set(all).size, all.length, `${label}: tokens stacked`);
          all.forEach((tile) => assert.ok(!blocksMove(map.terrain[tile]), `${label}: on a wall`));
        }
      }
    }
  }
});

test("a distance the board cannot hold opens at the farthest it has, on the ground the seed drew", () => {
  // The fallback that clears the board's middle is for a board with no room,
  // not for a long distance: it changed the ground under the fight, opening a
  // band of walls that the same seed drew at a distance the board holds.
  const walls = (map) => [...map.terrain].filter((tile) => tile === TERRAIN.wall).length;
  let same = 0;
  let boards = 0;
  for (const scene of LONG_SCENES) {
    for (let seed = 1; seed <= 20; seed += 1) {
      const far = generateBattleMap({ seed, scene, pcCount: 4, enemyCount: 3, enemyDistanceTiles: 120 });
      const apart = tilesBetweenSides(far.pcSpawns, far.enemySpawns);
      assert.ok(apart >= CLOSE_OPENING_TILES && apart < 120, `${scene}, seed ${seed}: ${apart} tiles`);
      const held = generateBattleMap({ seed, scene, pcCount: 4, enemyCount: 3, enemyDistanceTiles: 4 });
      boards += 1;
      same += walls(held) === walls(far) ? 1 : 0;
    }
  }
  // A corridor carved to a walled-off enemy can differ; the ground does not.
  assert.ok(same >= boards * 0.8, `${same} of ${boards} boards kept their walls`);
});

test("a distance the board holds is kept exactly", () => {
  for (const scene of ["forest", "plains", "river"]) {
    for (let seed = 1; seed <= 20; seed += 1) {
      const map = generateBattleMap({ seed, scene, pcCount: 4, enemyCount: 3, enemyDistanceTiles: 10 });
      assert.equal(tilesBetweenSides(map.pcSpawns, map.enemySpawns), 10, `${scene}, seed ${seed}`);
    }
  }
});

// Player report, 2026-12-31: a bow shot from 120 feet opened at 20.
// One narrow tunnel in forty had no floor where the words put the enemy, and
// opened a fight told at fifteen feet at twenty-five to forty.
test("a cramped cave keeps the distance told, whatever rock the seed drew there", () => {
  for (const tiles of [1, 3, 6, 12]) {
    const board = boardForOpening("cave", { room: "small", tiles, squares: 5, largest: 1 });
    for (let seed = 1; seed <= 600; seed += 1) {
      const map = generateBattleMap({ seed: seed * 7919, scene: "mine", width: board.width, height: board.height, behindTiles: board.behind, oneRoom: true, pcCount: 3, enemyCount: 2, enemyDistanceTiles: board.tiles });
      const apart = tilesBetweenSides(map.pcSpawns, map.enemySpawns);
      assert.ok(apart >= tiles && apart <= tiles + 1, `told ${tiles} squares, seed ${seed}: ${apart}`);
      const squares = [...map.pcSpawns, ...map.enemySpawns].map((spot) => `${spot.x},${spot.y}`);
      assert.equal(new Set(squares).size, 5, `seed ${seed}: two on one square`);
    }
  }
});

test("the board is as big as the fight's opening needs, the distance told is kept, and nobody is squeezed out", () => {
  const cases = [
    ["plains", { tiles: 24 }], ["forest", { tiles: 24 }], ["river", { tiles: 24 }], ["swamp", { tiles: 30 }], ["plains", { tiles: 50 }],
    ["cave", { tiles: 24 }], ["tavern", { tiles: 16 }], ["plains", { tiles: 1 }], ["forest", { close: true }], ["plains", {}],
  ];
  for (const [scene, asked] of cases) {
    const board = boardForOpening(sceneTheme(scene), asked);
    for (let seed = 1; seed <= 25; seed += 1) {
      const map = generateBattleMap({ seed: seed * 7919, scene, width: board.width, height: board.height, behindTiles: board.behind, pcCount: 4, enemyCount: 6, enemyDistanceTiles: board.tiles, ambush: asked.close });
      const said = `${scene} ${JSON.stringify(asked)}, seed ${seed}`;
      assert.equal(map.pcSpawns.length + map.enemySpawns.length, 10, said);
      const apart = tilesBetweenSides(map.pcSpawns, map.enemySpawns);
      const want = asked.tiles ?? (asked.close ? CLOSE_OPENING_TILES : 12);
      assert.ok(Math.abs(apart - want) <= 1, `${said}: ${apart} tiles`);
    }
  }
  assert.deepEqual([boardForOpening("field", {}).width, boardForOpening("interior", {}).width, boardForOpening("cave", {}).width], [30, 20, 20]);
  assert.equal(boardForOpening("field", { tiles: 24 }).width, 33);
  assert.equal(boardForOpening("field", { tiles: 200 }).width, MAP_SIZE.maxWidth, "never past the largest board");
  const north = boardForOpening("field", { tiles: 24, building: true, upright: true });
  assert.ok(north.height >= 30 && north.width === 20, "a house whose door faces north needs its yard to the north");
});

test("a board fits its place and its crowd: a closet, a great hall, a horde, a dragon", () => {
  const size = (theme, asked) => { const board = boardForOpening(theme, asked); return [board.width, board.height]; };
  const few = { squares: 6, largest: 1 };
  assert.deepEqual(size("interior", few), [20, 15]);
  assert.deepEqual(size("interior", { ...few, room: "small" }), [12, 10]);
  assert.deepEqual(size("interior", { ...few, room: "large" }), [28, 20]);
  assert.deepEqual(size("field", { ...few, room: "small" })[1], 15);
  assert.ok(size("field", { ...few, room: "small" })[0] < size("field", few)[0], "an alley is not an open field");
  const [width, height] = size("interior", { squares: 34 });
  assert.ok(width > 20 && height > 15, "a horde is not squeezed into an ordinary room");
  assert.ok(size("interior", { ...few, room: "small", squares: 20 })[0] > 12, "nor a crowd into a closet");
  const dragon = size("cave", { squares: 20, largest: 4 });
  assert.ok(dragon[0] >= 18 && dragon[1] >= 18, `a dragon has ground to turn on: ${dragon}`);
  assert.ok(size("interior", { ...few, room: "small", tiles: 10 })[0] > 12, "a distance told is still kept");
  assert.ok(size("field", { squares: 900, largest: 4 }).every((side, index) => side <= [MAP_SIZE.maxWidth, MAP_SIZE.maxHeight][index]));
  for (const [scene, asked, pcs, foes] of [["tavern", { room: "small", squares: 7 }, 4, 3], ["cave", { room: "small", squares: 7 }, 4, 3], ["tavern", { room: "large", squares: 8 }, 4, 4], ["cave", { room: "large", squares: 8 }, 4, 4], ["plains", { squares: 34 }, 4, 30], ["cave", { squares: 44 }, 4, 40]]) {
    const board = boardForOpening(sceneTheme(scene), asked);
    for (let seed = 1; seed <= 25; seed += 1) {
      const map = generateBattleMap({ seed: seed * 7919, scene, width: board.width, height: board.height, pcCount: pcs, enemyCount: foes, enemyDistanceTiles: board.tiles, oneRoom: Boolean(asked.room) });
      const said = `${scene} ${JSON.stringify(asked)}, seed ${seed}`;
      assert.equal(new Set([...map.pcSpawns, ...map.enemySpawns].map((spot) => tileIndex(map.width, spot.x, spot.y))).size, pcs + foes, said);
      if (board.tiles) assert.ok(Math.abs(tilesBetweenSides(map.pcSpawns, map.enemySpawns) - board.tiles) <= 1, said);
    }
  }
});

test("one who hangs back stands that far off, on the party's side, with the rest where they were told", () => {
  for (const [near, back] of [[1, 40], [2, 30], [6, 20], [undefined, 24]]) {
    const board = boardForOpening("field", { tiles: near, farther: back });
    for (let seed = 1; seed <= 25; seed += 1) {
      const map = generateBattleMap({ seed: seed * 104729, scene: "plains", width: board.width, height: board.height, behindTiles: board.behind, pcCount: 2, enemyCount: 4, enemyDistanceTiles: board.tiles });
      const taken = new Set([...map.pcSpawns, ...map.enemySpawns].map((spot) => tileIndex(map.width, spot.x, spot.y)));
      const spot = spotAtDistance(map, map.enemySpawns, map.pcSpawns, back, taken);
      const said = `${near} and ${back}, seed ${seed}`;
      assert.ok(spot && !taken.has(tileIndex(map.width, spot.x, spot.y)) && map.terrain[tileIndex(map.width, spot.x, spot.y)] === TERRAIN.floor, said);
      assert.ok(Math.abs(tilesBetweenSides([spot], map.enemySpawns) - back) <= 1, `${said}: ${tilesBetweenSides([spot], map.enemySpawns)}`);
      const side = (list) => list.reduce((sum, each) => sum + each.x, 0) / list.length;
      assert.equal(Math.sign(spot.x - side(map.enemySpawns)), Math.sign(side(map.pcSpawns) - side(map.enemySpawns)), said);
    }
  }
  assert.equal(spotAtDistance({ terrain: "", width: 0, height: 0 }, [], [], 5, new Set()), null);
});

test("a token with no spawn stands on open ground of its own, never on nothing", () => {
  const map = generateBattleMap({ ...base, scene: "plains" });
  const taken = new Set();
  const party = spotsForTokens(map, map.pcSpawns.slice(0, 1), 4, taken);
  const enemies = spotsForTokens(map, [], 3, taken);
  const all = [...party, ...enemies];
  assert.equal(all.length, 7);
  assert.equal(new Set(all.map((spot) => tileIndex(map.width, spot.x, spot.y))).size, 7);
  all.forEach((spot) => assert.ok(!blocksMove(map.terrain[tileIndex(map.width, spot.x, spot.y)])));
  assert.deepEqual(party[0], map.pcSpawns[0]);
});

test("mulberry32 is deterministic", () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  for (let i = 0; i < 10; i += 1) {
    assert.equal(a(), b());
  }
});

console.log(`test-battlemap-generate: ${passed} tests passed.`);
