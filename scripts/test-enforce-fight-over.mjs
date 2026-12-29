// A fight that is over says so, and a foe left alive is never called dead
// (arc run 2026-12-28, #24 and #28).
//   - A call that needs a fight, in the reply whose own calls ended it, is
//     told how it ended. "Call start_encounter first" had the storyteller
//     begin a second fight with the foes that had just fallen.
//   - A foe knocked out is "knocked out" in every answer, the players' list
//     and the storyteller's lines; the answer read "health: dead" beside
//     "knockedOut: true", and a spared priest was told as slain.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-fight-over");
const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: false } });
const kit = await combatKit(world);
const { foeHealth } = await import("../src/lib/dm/knockout.ts");
const hero = world.addHero({ name: "Sarnivax Vael", class: "fighter", level: 5, abilities: { str: 18, dex: 16 }, proficiencies: TRAINED, equipment: [{ name: "Longsword", qty: 1, equipped: true }] });
const model = await fakeModel();
model.pointAt(world);

async function lastFoe() {
  await kit.endFight();
  await kit.fight(1);
  const [enemy] = world.enemies();
  kit.setEnemy(enemy.id, { currentHp: 1, ac: 5 });
  kit.place(hero.id, 3, 3);
  kit.place(enemy.id, 4, 3);
  kit.giveTurn(hero.id);
  return world.enemies()[0];
}

await test("foeHealth tells one truth: knocked out, down, dead or how hurt", () => {
  const foe = { maxHp: 20, currentHp: 0, status: "alive", conditions: [], conditionMeta: {} };
  assert.equal(foeHealth({ ...foe, conditions: ["unconscious"], conditionMeta: { unconscious: { source: "knocked out" } } }), "knocked out");
  assert.equal(foeHealth(foe), "down", "a troll that will rise is not dead");
  assert.equal(foeHealth({ ...foe, status: "dead" }), "dead");
  assert.notEqual(foeHealth({ ...foe, currentHp: 20 }), "dead");
});

await test("a blow meant to spare leaves nothing in its answer that says dead", async () => {
  const enemy = await lastFoe();
  const swing = await kit.swing(hero.id, enemy.id, [15, 6], { weapon: "Longsword", nonlethal: true });
  assert.equal(swing.ok, true, swing.error);
  const told = JSON.stringify(swing.result);
  assert.match(told, /"knockedOut":true/);
  assert.match(told, /"health":"knocked out"/);
  assert.doesNotMatch(told, /"health":"dead"/);
});

await test("a call that needs a fight, in the reply that ended it, hears how it ended and not to start one", async () => {
  const enemy = await lastFoe();
  const swing = () => call("pc_attack", { characterId: hero.id, targetEnemyId: enemy.id, weapon: "Longsword" });
  const sent = [swing(), swing(), call("end_turn", { characterId: hero.id })];
  model.script([reply({ calls: sent }), reply({ text: "The last of them folds, and the road is quiet." })]);
  model.claims([]);
  world.dice(15, 6, 15, 6);
  await model.turn(world, "I cut it down, then again.", hero.id, hero.userId);
  world.clearDice();
  assert.equal(world.encounter(), null, "the staged blow did not end the fight");
  const told = model.results(model.requests[1]).map((entry) => entry.result);
  const refused = told.filter((entry) => typeof entry?.error === "string");
  assert.ok(refused.length, JSON.stringify(told).slice(0, 600));
  for (const answer of refused) {
    assert.match(answer.error, /^The fight is over: it ended this turn/);
    assert.match(answer.error, /Do not start another fight with those who are beaten/);
    assert.equal(answer.refused, "rules");
  }
  assert.doesNotMatch(JSON.stringify(told), /start_encounter first/);
});

await test("with no fight this turn, a call that needs one is still sent to start_encounter", async () => {
  const sent = [call("pc_attack", { characterId: hero.id, targetEnemyId: "nobody", weapon: "Longsword" })];
  model.script([reply({ calls: sent }), reply({ text: "Only the wind answers." })]);
  model.claims([]);
  await model.turn(world, "I swing at the dark.", hero.id, hero.userId);
  assert.doesNotMatch(JSON.stringify(model.results(model.requests[1])), /The fight is over/);
});

model.close();
world.close();
await finish();
