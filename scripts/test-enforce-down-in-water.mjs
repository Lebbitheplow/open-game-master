// A hero down in water (src/lib/dm/drowning-logic.ts). In the arc run of
// 2026-12-26 a barbarian fell to 0 hit points face down in chest-deep water
// and nothing in GAME STATE said the water mattered. The engine has the
// drowning rule (apply_hazard) and never said when it applies.
import assert from "node:assert/strict";
import { combatKit } from "./lib/enforce-combat.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-enforce-down-in-water");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const { downInWaterLine, nearestDrySquare } = await import("../src/lib/dm/drowning-logic.ts");
const { buildEncounterState } = await import("../src/lib/dm/turn-encounter-state.ts");
const { buildGameStateBlock } = await import("../src/lib/dm/prompt.ts");

await test("The nearest dry square is the plain way out: not water, not a wall, nobody on it.", () => {
  // A pool three wide with floor to its east.
  const water = (x, y) => x >= 2 && x <= 4 && y >= 2 && y <= 4;
  const none = () => false;
  assert.deepEqual(nearestDrySquare({ x: 4, y: 3 }, 10, 10, water, none), { x: 5, y: 3 });
  // From the middle, any of the four straight ways out, two squares off.
  const middle = nearestDrySquare({ x: 3, y: 3 }, 10, 10, water, none);
  assert.equal(Math.abs(middle.x - 3) + Math.abs(middle.y - 3), 2, JSON.stringify(middle));
  // With that one taken, the next plainest.
  const taken = (x, y) => x === 5 && y === 3;
  assert.notDeepEqual(nearestDrySquare({ x: 4, y: 3 }, 10, 10, water, taken), { x: 5, y: 3 });
  assert.equal(nearestDrySquare({ x: 1, y: 1 }, 3, 3, () => true, none), null, "a board that is all water has none");
});

await test("The line gives the fact, the rule with its number, the way out and the call.", () => {
  const line = downInWaterLine({ name: "Grusha", characterId: "g1", at: { x: 6, y: 5 }, rounds: 2, dry: { x: 7, y: 5 } });
  assert.match(line, /^Grusha is down at 0 HP on a water square at \(6,5\)\./);
  assert.match(line, /If this water is deep enough to cover someone lying in it, Grusha cannot breathe: by the rules they last 2 rounds from going under/);
  assert.match(line, /cannot be healed or stabilised until their head is above water/);
  assert.match(line, /drags them to a dry square \(the nearest is \(7,5\)\)/);
  assert.match(line, /apply_hazard type drowning for characterId=g1 with roundsWithoutAir counted from the round they fell/);
  assert.match(downInWaterLine({ name: "Pip", characterId: "p1", at: { x: 1, y: 1 }, rounds: 1, dry: null }), /they last 1 round from going under/);
});

const grushaUser = world.addUser("grusha");
const grusha = world.addHero({ user: grushaUser, name: "Grusha", class: "barbarian", level: 3 });
const tobinUser = world.addUser("tobin");
const tobin = world.addHero({ user: tobinUser, name: "Tobin", class: "cleric", level: 3 });
await kit.fight(1, { heroFaces: { [grusha.id]: 19, [tobin.id]: 12 } });
const block = () =>
  buildGameStateBlock({ campaign: world.campaign(), members: [], sheets: world.sheets(), encounter: buildEncounterState(world.campaignId, world.sheets()), recentRolls: [], storySummary: "" });
const flood = () => {
  const paint = [];
  for (let y = 3; y <= 7; y += 1) {
    for (let x = 3; x <= 7; x += 1) {
      paint.push([x, y, "~"]);
    }
  }
  kit.openField(paint);
};

await test("A hero at 0 HP on a water square is told to the GM with their own number; on dry ground, or on their feet, nothing is said.", () => {
  flood();
  kit.place(grusha.id, 7, 5);
  kit.place(tobin.id, 12, 5);
  assert.doesNotMatch(block(), /is down at 0 HP on a water square/, "on her feet in the water: nothing");
  world.patch(grusha.id, { currentHp: 0, conditions: ["unconscious", "prone"], deathSaves: { successes: 0, failures: 0, stable: false, dead: false } });
  const text = block();
  const con = Math.max(1, Math.floor((world.sheet(grusha.id).abilities.con - 10) / 2));
  assert.match(text, new RegExp(`Grusha is down at 0 HP on a water square at \\(7,5\\)\\..*by the rules they last ${con} round${con === 1 ? "" : "s"} from going under`));
  assert.match(text, /drags them to a dry square \(the nearest is \(8,5\)\)/);
  assert.match(text, new RegExp(`apply_hazard type drowning for characterId=${grusha.id}`));
  kit.place(grusha.id, 10, 5);
  assert.doesNotMatch(block(), /is down at 0 HP on a water square/, "down on dry ground: nothing");
});

await test("One who breathes water is never listed, and the dead are past drowning.", () => {
  kit.place(grusha.id, 7, 5);
  world.patch(grusha.id, { features: [...world.sheet(grusha.id).features, { name: "Amphibious", description: "You can breathe air and water." }] });
  assert.doesNotMatch(block(), /is down at 0 HP on a water square/);
  world.patch(grusha.id, { features: world.sheet(grusha.id).features.filter((feature) => feature.name !== "Amphibious"), deathSaves: { successes: 0, failures: 3, stable: false, dead: true } });
  assert.doesNotMatch(block(), /is down at 0 HP on a water square/);
});

await finish();
