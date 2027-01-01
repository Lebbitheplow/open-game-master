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

const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
const { deployTemplate } = await import("../src/lib/dm/encounter-templates.ts");
const { enemyFootprint, footprintIndexes, spaceRefusal } = await import("../src/lib/battlemap/footprint.ts");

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
      // A dire wolf takes four squares: on a board in a few hundred it does not
      // fit where it would lead from, and stands one square back.
      assert.ok(fight.far.get(enemy.id) >= own - 1, `board ${board}: ${enemy.displayName} at ${fight.far.get(enemy.id)} tiles stands in front of the dire wolf at ${own}`);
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
const prepared = (more) => ({
  campaignId: world.campaignId, battlefield: "", notes: "", createdByUserId: world.owner.id,
  enemies: [{ monster: "ogre", count: 1 }, { monster: "goblin", count: 2 }, { monster: "wolf", count: 2 }],
  map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null }, extras: {}, ...more,
});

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
