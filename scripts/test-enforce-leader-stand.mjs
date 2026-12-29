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
const { getBattleMapForEncounter, listTokens } = await import("../src/lib/db/battle-maps.ts");
const { leaderOf } = await import("../src/lib/dm/morale-logic.ts");

const heroes = ["Kara", "Orin"].map((name) =>
  world.addHero({ name, class: "fighter", level: 5, maxHp: 80, proficiencies: TRAINED, equipment: [{ name: "Longsword", qty: 1, equipped: true }] }),
);
const BOARDS = 8;

// One opened fight as the board was first laid: each enemy's tiles to its
// nearest hero, and the side's leader as morale reads it.
async function opened(roster, args = {}) {
  await kit.endFight();
  await world.beginFight(roster, { heroFaces: Object.fromEntries(heroes.map((hero) => [hero.id, 20])), ...args });
  const tokens = listTokens(getBattleMapForEncounter(world.encounter().id).id);
  const party = tokens.filter((token) => token.kind === "pc");
  const tiles = (token) => Math.min(...party.map((hero) => Math.max(Math.abs(hero.x - token.x), Math.abs(hero.y - token.y))));
  const side = world.enemies();
  const leaderId = leaderOf(side.map((enemy) => ({ id: enemy.id, cr: enemy.cr })));
  const far = new Map(side.map((enemy) => [enemy.id, tiles(tokens.find((token) => token.refId === enemy.id))]));
  return { side, leaderId, far, squares: new Set(tokens.map((token) => `${token.x},${token.y}`)), count: tokens.length };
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
      assert.ok(fight.far.get(enemy.id) >= own, `board ${board}: ${enemy.displayName} at ${fight.far.get(enemy.id)} tiles stands in front of the dire wolf at ${own}`);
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

await finish();
