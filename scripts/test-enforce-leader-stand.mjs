// Where a side's leader stands as a fight opens, on real boards (issue 1501,
// step 5; src/lib/dm/leader-stand.ts). The board picks the side's squares
// and the leader trades with one of its own: a captain ends up behind the
// ones it leads, a pack's strongest beast in front of them. Each fight has a
// board of its own (seeded from the fight's id), so every case runs on
// several.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-leader-stand");

const world = await openWorld({ campaign: { maxPlayers: 4 } });
const kit = await combatKit(world);
const { getBattleMapForEncounter, listTokens, placeToken, replaceBattleMapTerrain } = await import("../src/lib/db/battle-maps.ts");
const { seatBigFoes, seatNear } = await import("../src/lib/dm/mount-space.ts");
const { restandLeader } = await import("../src/lib/dm/leader-stand.ts");
const { leaderOf } = await import("../src/lib/dm/morale-logic.ts");

const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
const { deployTemplate } = await import("../src/lib/dm/encounter-templates.ts");
const { createPreparedMap } = await import("../src/lib/db/prepared-maps.ts");
const { deployPreparedMap } = await import("../src/lib/dm/map-library.ts");
const { enemyFootprint, footprintIndexes, spaceRefusal } = await import("../src/lib/battlemap/footprint.ts");

// Seasoned enough that a hill giant with its goblins, or an elephant with
// its wolves, is a fight the table allows them.
const heroes = ["Kara", "Orin"].map((name) =>
  world.addHero({ name, class: "fighter", level: 14, maxHp: 80, proficiencies: TRAINED, equipment: [{ name: "Longsword", qty: 1, equipped: true }] }),
);
const BOARDS = 8;

// The fight's board as it stands: each enemy's tiles to its nearest hero, and
// the side's leader as morale reads it. A body is measured whole, from the
// square of it nearest the party: a Large creature's token is kept at one
// corner of its space, and the corner alone reads a square too far on the
// side its body lies.
function standing() {
  const tokens = listTokens(getBattleMapForEncounter(world.encounter().id).id);
  const party = tokens.filter((token) => token.kind === "pc");
  const side = world.enemies();
  const tiles = (enemy) => {
    const token = tokens.find((each) => each.refId === enemy.id);
    const reach = enemyFootprint(enemy) - 1;
    const gap = (from, to) => (from < to ? to - from : Math.max(0, from - to - reach));
    return Math.min(...party.map((hero) => Math.max(gap(hero.x, token.x), gap(hero.y, token.y))));
  };
  const leaderId = leaderOf(side.map((enemy) => ({ id: enemy.id, cr: enemy.cr })));
  const far = new Map(side.map((enemy) => [enemy.id, tiles(enemy)]));
  return { side, leaderId, far, squares: new Set(tokens.map((token) => `${token.x},${token.y}`)), count: tokens.length };
}

// One opened fight as the board was first laid.
async function opened(roster, args = {}) {
  await kit.endFight();
  await world.beginFight(roster, { heroFaces: Object.fromEntries(heroes.map((hero) => [hero.id, 20])), ...args });
  return standing();
}

await test("a captain stands behind the bandits it leads, on every board", async () => {
  for (let board = 0; board < BOARDS; board += 1) {
    const fight = await opened([{ monster: "bandit", count: 4 }, { monster: "bandit-captain", count: 1 }]);
    const captain = fight.side.find((enemy) => enemy.id === fight.leaderId);
    assert.match(captain?.displayName ?? "", /Captain/, "the captain leads");
    const own = fight.far.get(captain.id);
    for (const enemy of fight.side) {
      assert.ok(fight.far.get(enemy.id) <= own, `board ${board}: ${enemy.displayName} at ${fight.far.get(enemy.id)} tiles stands behind the captain at ${own}`);
    }
    assert.equal(fight.squares.size, fight.count, "nobody shares a square");
  }
});

await test("a pack's strongest beast stands in front of it", async () => {
  for (let board = 0; board < BOARDS; board += 1) {
    const fight = await opened([{ monster: "wolf", count: 4 }, { monster: "dire-wolf", count: 1 }]);
    const alpha = fight.side.find((enemy) => enemy.id === fight.leaderId);
    assert.match(alpha?.displayName ?? "", /Dire/, "the dire wolf leads");
    const own = fight.far.get(alpha.id);
    for (const enemy of fight.side) {
      // A dire wolf takes four squares: on a board in a few hundred it does not
      // fit where it would lead from, and stands one square back.
      assert.ok(fight.far.get(enemy.id) >= own - 1, `board ${board}: ${enemy.displayName} at ${fight.far.get(enemy.id)} tiles stands in front of the dire wolf at ${own}`);
    }
  }
});

const PACK = [{ monster: "wolf", count: 4 }, { monster: "dire-wolf", count: 1 }];

await test("a pack led by a Large beast opens exactly as far off as the story told, its leader's body the nearest", async () => {
  for (const feet of [30, 60]) {
    for (let board = 0; board < BOARDS; board += 1) {
      const fight = await opened(PACK, { distanceFeet: feet });
      assert.equal(Math.min(...fight.far.values()), feet / 5, `${feet} feet, board ${board}`);
      assert.equal(fight.far.get(fight.leaderId), feet / 5, `${feet} feet, board ${board}: the dire wolf's body is the nearest`);
    }
  }
});

await test("a Large leader that leads from behind opens with nobody behind it, and its side as far off as the story told", async () => {
  for (let board = 0; board < BOARDS; board += 1) {
    const fight = await opened([{ monster: "ogre", count: 1 }, { monster: "wolf", count: 4 }]);
    const ogre = fight.side.find((enemy) => enemy.id === fight.leaderId);
    assert.match(ogre?.displayName ?? "", /Ogre/, "the ogre leads");
    assert.equal(Math.min(...fight.far.values()), 12, `board ${board}`);
    assert.equal(fight.far.get(ogre.id), Math.max(...fight.far.values()), `board ${board}: somebody stands behind the ogre`);
  }
});

// Two boards a fight drew on main, kept as they were laid before anyone took
// a whole space: the ground, and the one square the board picked each
// creature, all twelve tiles off. On the first the wolf under the dire wolf
// had rock above and the wall below, and stepped a square nearer the party,
// in front of its leader; on the second the party stood on the side the dire
// wolf's body lies, which reached a square nearer than the story told.
const LAID = [
  {
    name: "a wolf with rock above and the wall below",
    terrain: [
      "##############################",
      "#............................#",
      "#...............,............#",
      "#............................#",
      "#................##.#........#",
      "#................##..........#",
      "#.,,,.#......................#",
      "#.,,,...,...............##.#.#",
      "#.........|||||||..|||||##...#",
      "#..#.........................#",
      "#....#.......,,.....##.......#",
      "#............,,.....##....,,##",
      "#..........##.............,,##",
      "#..........##................#",
      "##############################",
    ],
    party: [{ x: 8, y: 11 }, { x: 7, y: 10 }],
    foes: { "Dire Wolf": { x: 20, y: 12 }, "Wolf 1": { x: 20, y: 1 }, "Wolf 2": { x: 20, y: 9 }, "Wolf 3": { x: 20, y: 13 }, "Wolf 4": { x: 20, y: 7 } },
  },
  {
    name: "the party on the side the dire wolf's body lies",
    terrain: [
      "##############################",
      "#............................#",
      "#.....................##.....#",
      "#...............##..##..#....#",
      "#.........|.....##..##..,,...#",
      "#.........|..........#..,,...#",
      "#.........|..,,..............#",
      "#............,,...,...,......#",
      "#...##.........#.............#",
      "#...##....|..........,.......#",
      "#....##...|..................#",
      "#....##...|..................#",
      "#.....................,,.....#",
      "#.....................,,.....#",
      "##############################",
    ],
    party: [{ x: 22, y: 6 }, { x: 23, y: 8 }],
    foes: { "Dire Wolf": { x: 10, y: 1 }, "Wolf 1": { x: 10, y: 2 }, "Wolf 2": { x: 10, y: 12 }, "Wolf 3": { x: 10, y: 13 }, "Wolf 4": { x: 10, y: 8 } },
  },
];

// A prepared fight, as the workshop saves one.
const prepared = (more) => ({
  campaignId: world.campaignId, battlefield: "", notes: "", createdByUserId: world.owner.id,
  enemies: [{ monster: "ogre", count: 1 }, { monster: "goblin", count: 2 }, { monster: "wolf", count: 2 }],
  map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null }, extras: {}, ...more,
});

// The fight now open, laid again on a kept board: its ground, and the one
// square the board picked each creature. Then the opening's own two steps
// (map-tools.ts): every body takes its whole space, and the leader stands
// where it leads from.
function relaid(board) {
  const encounter = world.encounter();
  const map = getBattleMapForEncounter(encounter.id);
  replaceBattleMapTerrain(map.id, { width: board.terrain[0].length, height: board.terrain.length, terrain: board.terrain.join(""), ambient: map.ambient, theme: map.theme, lights: [], seed: map.seed });
  const tokens = listTokens(map.id);
  tokens.filter((token) => token.kind === "pc").forEach((token, index) => placeToken(token.id, board.party[index].x, board.party[index].y));
  for (const token of tokens.filter((each) => each.kind === "enemy")) {
    assert.ok(board.foes[token.name], `no square kept for ${token.name}`);
    placeToken(token.id, board.foes[token.name].x, board.foes[token.name].y);
  }
  seatBigFoes(map.id, { picked: true });
  restandLeader(encounter, getBattleMapForEncounter(encounter.id), new Set());
  return standing();
}
const OPEN = ["##############################", ...new Array(13).fill("#............................#"), "##############################"];

await test("two boards that opened a pack wrongly, laid again square for square", async () => {
  for (const board of LAID) {
    await opened(PACK);
    const fight = relaid(board);
    assert.deepEqual([...fight.far.values()], [12, 12, 12, 12, 12], board.name);
    assert.deepEqual(unseated(), [], board.name);
  }
});

// A board a fight drew with a hill giant on it, kept as it was laid: the
// giant took its space, two goblins under it stepped aside and one found no
// ground left at twelve tiles, so the giant, who leads from behind, traded
// with it. The goblin was set on the giant's token corner, which lies two
// squares behind the giant's body on this side, and opened behind its leader.
await test("a goblin that trades with a Huge leader is set as far off as the leader's body stood, not on its corner", async () => {
  await kit.endFight();
  const template = insertEncounterTemplate(prepared({ name: "The giant's own", enemies: [{ monster: "hill-giant", count: 1 }, { monster: "goblin", count: 4 }], map: { ...prepared().map, theme: "field", seed: 1 } }));
  const out = await deployTemplate(world.campaign(), world.owner.id, template);
  assert.ok(!out.error, out.error);
  const fight = relaid({
    terrain: [
      "##############################",
      "#............................#",
      "#..#........#................#",
      "#........|...........#,......#",
      "#........|,..................#",
      "#........|...............,...#",
      "#.#.....##...........,.......#",
      "#.......##.......#...........#",
      "#........|...................#",
      "#........|.........,,........#",
      "#........|..#......,,........#",
      "#..............#...........###",
      "#..........,#..............###",
      "#..........##................#",
      "##############################",
    ],
    party: [{ x: 21, y: 7 }, { x: 21, y: 12 }],
    foes: { "Hill Giant": { x: 9, y: 12 }, "Goblin 1": { x: 9, y: 1 }, "Goblin 2": { x: 9, y: 11 }, "Goblin 3": { x: 9, y: 2 }, "Goblin 4": { x: 9, y: 13 } },
  });
  assert.equal(Math.min(...fight.far.values()), 12);
  assert.equal(fight.far.get(fight.leaderId), Math.max(...fight.far.values()), "somebody stands behind the giant");
  assert.deepEqual(unseated(), []);
});

await test("a Large beast that trades with a smaller leader is set as far off as the leader stood, not on its square", async () => {
  // The captain the nearest, twelve tiles off, and the party on the side the
  // dire wolf's body lies: on the captain's square it would reach eleven.
  await opened([{ monster: "bandit-captain", count: 1 }, { monster: "dire-wolf", count: 1 }]);
  const fight = relaid({ terrain: OPEN, party: [{ x: 24, y: 7 }, { x: 24, y: 8 }], foes: { "Bandit Captain": { x: 12, y: 7 }, "Dire Wolf": { x: 10, y: 4 } } });
  assert.equal(Math.min(...fight.far.values()), 12, "the side opens as far off as it was laid");
  assert.equal(fight.far.get(fight.leaderId), 14, "and the captain stands where the dire wolf's body stood");
  assert.deepEqual(unseated(), []);
});

await test("a board seated once is left as it stands by a second pass, unless the pass is told its squares were just picked", async () => {
  for (let board = 0; board < BOARDS; board += 1) {
    const before = await opened(board % 2 ? PACK : [{ monster: "ogre", count: 1 }, { monster: "wolf", count: 4 }]);
    const encounter = world.encounter();
    const map = getBattleMapForEncounter(encounter.id);
    assert.equal(seatBigFoes(map.id), false, `board ${board}`);
    assert.equal(restandLeader(encounter, getBattleMapForEncounter(encounter.id), new Set()), false, `board ${board}: the leader trades again`);
    assert.deepEqual([...standing().squares].sort(), [...before.squares].sort(), `board ${board}`);
  }
  // Why a pass must not take a seated board for a fresh one: a token is kept
  // at its body's corner, and read as the one square a fresh board picks,
  // the corner lies a square farther than the body on this side, so the
  // body is set back to it.
  await opened([{ monster: "bandit-captain", count: 1 }, { monster: "dire-wolf", count: 1 }]);
  relaid({ terrain: OPEN, party: [{ x: 24, y: 7 }, { x: 24, y: 8 }], foes: { "Bandit Captain": { x: 12, y: 2 }, "Dire Wolf": { x: 12, y: 10 } } });
  const map = getBattleMapForEncounter(world.encounter().id);
  const wolf = () => listTokens(map.id).find((token) => token.name === "Dire Wolf");
  assert.equal(wolf().x, 11, "its body twelve tiles off");
  assert.equal(seatBigFoes(map.id), false);
  assert.equal(seatBigFoes(map.id, { picked: true }), true, "told the squares were picked, it reads the corner as one");
  assert.equal(wolf().x, 10);
});

await test("a stored map laid under a running fight leaves big enemies in melee where they stand, however often it is laid", async () => {
  await opened([{ monster: "ogre", count: 1 }, { monster: "dire-wolf", count: 1 }, { monster: "hill-giant", count: 1 }]);
  const map = getBattleMapForEncounter(world.encounter().id);
  replaceBattleMapTerrain(map.id, { width: 30, height: 15, terrain: OPEN.join(""), ambient: map.ambient, theme: map.theme, lights: [], seed: map.seed });
  // Each beside a hero, the party on a different side of each body.
  const melee = { Kara: { x: 14, y: 7 }, Orin: { x: 14, y: 8 }, Ogre: { x: 15, y: 5 }, "Dire Wolf": { x: 12, y: 8 }, "Hill Giant": { x: 14, y: 9 } };
  for (const token of listTokens(map.id)) {
    assert.ok(melee[token.name], `no square for ${token.name}`);
    placeToken(token.id, melee[token.name].x, melee[token.name].y);
  }
  const stored = createPreparedMap({ campaignId: world.campaignId, name: "The same field", width: 30, height: 15, terrain: OPEN.join(""), ambient: "bright", theme: "field", seed: 1 });
  for (let laid = 1; laid <= 3; laid += 1) {
    const out = deployPreparedMap(world.campaign(), stored.id);
    assert.equal(out.ok, true, out.error);
    for (const token of listTokens(map.id).filter((each) => melee[each.name])) {
      assert.deepEqual({ x: token.x, y: token.y }, melee[token.name], `laid ${laid} times: ${token.name}`);
    }
  }
});

await test("a big creature with no ground at the distance told within six squares opens a little farther off, not across the board", async () => {
  await opened(PACK);
  const party = [{ x: 24, y: 7 }];
  // A wall down the line twelve tiles off, from the top to `rows` down, and
  // a dire wolf given the square at its head.
  const walled = (rows) => {
    const map = getBattleMapForEncounter(world.encounter().id);
    const terrain = OPEN.map((row, y) => (y >= 1 && y <= rows ? `${row.slice(0, 12)}#${row.slice(13)}` : row));
    replaceBattleMapTerrain(map.id, { width: 30, height: 15, terrain: terrain.join(""), ambient: map.ambient, theme: map.theme, lights: [], seed: map.seed });
    return seatNear(getBattleMapForEncounter(world.encounter().id), { x: 12, y: 1 }, 2, new Set(), party, 12);
  };
  assert.deepEqual(walled(5), { x: 11, y: 6 }, "five squares along the line, it keeps the distance");
  assert.deepEqual(walled(9), { x: 10, y: 1 }, "nine squares along, it stands a square farther beside where it was");
});

await test("a Huge beast opens in its whole space with its side as far off as the story told", async () => {
  for (let board = 0; board < BOARDS; board += 1) {
    const fight = await opened([{ monster: "elephant", count: 1 }, { monster: "wolf", count: 2 }]);
    assert.equal(enemyFootprint(fight.side.find((enemy) => enemy.id === fight.leaderId)), 3, "the elephant leads, three squares a side");
    assert.equal(Math.min(...fight.far.values()), 12, `board ${board}`);
    assert.deepEqual(unseated(), [], `board ${board}`);
  }
});

await test("indoors and underground a big leader and its side open in their whole spaces, no nearer than the board laid them", async () => {
  for (const scene of ["tavern", "castle_hall", "dungeon"]) {
    for (let board = 0; board < BOARDS / 2; board += 1) {
      const fight = await opened(board % 2 ? PACK : [{ monster: "ogre", count: 1 }, { monster: "wolf", count: 4 }], { scene, distanceFeet: 30 });
      assert.deepEqual(unseated(), [], `${scene}, board ${board}`);
      assert.ok(Math.min(...fight.far.values()) >= 6, `${scene}, board ${board}: ${Math.min(...fight.far.values())} tiles`);
    }
  }
});

await test("the nearest enemy is still as near as the story said", async () => {
  for (const feet of [10, 30, 60]) {
    const fight = await opened([{ monster: "bandit", count: 4 }, { monster: "bandit-captain", count: 1 }], { distanceFeet: feet });
    assert.equal(Math.min(...fight.far.values()), feet / 5, `${feet} feet`);
    assert.equal(fight.far.get(fight.leaderId), Math.max(...fight.far.values()), "and the captain is the farthest of them");
  }
});

await test("a side of equals has nobody to stand anywhere", async () => {
  const fight = await opened([{ monster: "goblin", count: 4 }]);
  assert.equal(fight.leaderId, null);
  assert.equal(fight.squares.size, fight.count);
});

// Each token's whole space on open ground that nobody else holds.
function unseated() {
  const map = getBattleMapForEncounter(world.encounter().id);
  const tokens = listTokens(map.id);
  const size = (token) => enemyFootprint(world.enemies().find((enemy) => enemy.id === token.refId));
  return tokens.flatMap((token) => {
    const others = new Set(tokens.filter((other) => other.id !== token.id).flatMap((other) => footprintIndexes(map.width, other, size(other))));
    const refused = spaceRefusal(map, others, token, size(token));
    return refused ? [`${token.name} at ${token.x},${token.y}: ${refused}`] : [];
  });
}

await test("an ogre that leads opens in its whole space, on every kind of ground and wherever it leads from", async () => {
  let seed = 0;
  for (const theme of ["cave", "interior", "swamp", "field"]) {
    for (const stands of ["front", "behind"]) {
      await kit.endFight();
      seed += 1;
      const template = insertEncounterTemplate(prepared({ name: `Ogre ${seed}`, extras: { leadWays: { stands } }, map: { ...prepared().map, theme, seed } }));
      const out = await deployTemplate(world.campaign(), world.owner.id, template);
      assert.ok(!out.error, out.error);
      assert.deepEqual(unseated(), [], `${theme}, ${stands}`);
    }
  }
  for (let board = 0; board < BOARDS; board += 1) {
    await opened([{ monster: "ogre", count: 1 }, { monster: "wolf", count: 4 }]);
    assert.deepEqual(unseated(), [], `board ${board}`);
  }
});

await test("an ogre its author stood on a square keeps it when it fits, and what is under it steps aside", async () => {
  await kit.endFight();
  const name = "The ford";
  const template = insertEncounterTemplate(prepared({ name, map: { ...prepared().map, theme: "field", seed: 3, width: 24, height: 18 }, extras: { placements: [{ slot: 0, x: 10, y: 8 }, { slot: 1, x: 11, y: 9 }] } }));
  const out = await deployTemplate(world.campaign(), world.owner.id, template);
  assert.ok(!out.error, out.error);
  assert.deepEqual(unseated(), []);
  const map = getBattleMapForEncounter(world.encounter().id);
  const ogre = listTokens(map.id).find((token) => /Ogre/.test(token.name));
  assert.equal(spaceRefusal(map, new Set(), { x: 10, y: 8 }, 2), null, "the square it was given is open ground on this board");
  assert.deepEqual([ogre.x, ogre.y], [10, 8]);
});

await finish();
