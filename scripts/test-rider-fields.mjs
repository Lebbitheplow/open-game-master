// A rider named in another rider's field is taken as what it is
// (pc-attack-riders.ts ridersInTheirFields).
//
// Arc run F146: Grusha's Reckless Attack was sent as
// `maneuver: "Reckless Attack"` and refused: "No maneuver called "Reckless
// Attack" is known. They have no maneuver picks. Send the one meant, by the
// name on the sheet." The model had to guess the field and send again.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-rider-fields");
const world = await openWorld();
const kit = await combatKit(world);
const { ridersInTheirFields } = await import("../src/lib/dm/pc-attack-riders.ts");

await test("a rider with its own flag sets it, from maneuver or from feature", () => {
  assert.deepEqual(ridersInTheirFields({ weapon: "Greataxe", maneuver: "Reckless Attack" }), { weapon: "Greataxe", maneuver: undefined, reckless: true });
  assert.deepEqual(ridersInTheirFields({ feature: "reckless attack" }), { feature: undefined, reckless: true });
  assert.deepEqual(ridersInTheirFields({ maneuver: "Stunning Strike" }), { maneuver: undefined, stunningStrike: true });
  assert.deepEqual(ridersInTheirFields({ maneuver: "Great Weapon Master" }), { maneuver: undefined, powerAttack: true });
});

await test("a rider the server applies itself asks for nothing; a real maneuver or feature is left alone", () => {
  assert.deepEqual(ridersInTheirFields({ maneuver: "Sneak Attack" }), { maneuver: undefined });
  assert.deepEqual(ridersInTheirFields({ maneuver: "Trip Attack", feature: "Frenzy" }), { maneuver: "Trip Attack", feature: "Frenzy" });
  assert.deepEqual(ridersInTheirFields({ maneuver: "Maneuver: Precision Attack" }), { maneuver: "Maneuver: Precision Attack" });
});

const grusha = world.addHero({
  name: "Grusha", class: "barbarian", level: 3, maxHp: 35, proficiencies: TRAINED,
  abilities: { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 10 },
  equipment: [{ name: "Greataxe", qty: 1 }],
});

await test("the run's call goes through as a Reckless Attack: two d20s, the higher kept", async () => {
  await kit.fight(1, { heroFaces: { [grusha.id]: 19 }, enemyFace: 1 });
  const [foe] = world.enemies();
  kit.place(grusha.id, 5, 5);
  kit.place(foe.id, 5, 6);
  const swing = await kit.swing(grusha.id, foe.id, [4, 17, 6], { weapon: "Greataxe", maneuver: "Reckless Attack" });
  assert.equal(swing.ok, true, swing.error);
  assert.match(swing.toHit.expression, /2d20kh1/, swing.toHit.expression);
  kit.giveTurn(grusha.id);
  const plain = await kit.swing(grusha.id, foe.id, [4, 6], { weapon: "Greataxe", maneuver: "Divine Smite" });
  assert.equal(plain.ok, false);
  assert.match(plain.error, /Divine Smite is not a maneuver: send smite with the slot level to spend/);
  await kit.endFight();
});

finish();
