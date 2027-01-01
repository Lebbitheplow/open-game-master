// Compelled Duel stood among the spells a table narrates: its card asked for
// no creature, and neither the Wisdom save nor the disadvantage on attacks at
// anyone but the caster was the engine's.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-compelled-duel");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const model = await fakeModel();
model.pointAt(world);
const kit = await combatKit(world);
const { deriveHand } = await import("../src/lib/battlemap/hand.ts");
const { handReady, intentBody } = await import("../src/lib/battlemap/hand-play.ts");
const { goadedAway } = await import("../src/lib/dm/goaded.ts");
const { breakConcentration } = await import("../src/lib/dm/concentration.ts");

const paladin = world.addHero({
  name: "Perrin", class: "paladin", level: 5, maxHp: 44, abilities: { str: 16, cha: 16 }, proficiencies: TRAINED, equipment: [{ name: "Longsword", qty: 1, equipped: true }],
  spellcasting: { ability: "cha", slots: { 1: { max: 4, used: 0 } }, known: [], prepared: ["Compelled Duel"], cantrips: [] },
});
const friend = world.addHero({ name: "Wren", class: "rogue", level: 5, maxHp: 33 });
const enemy = (id) => world.enemies().find((entry) => entry.id === id);

async function stage() {
  await kit.endFight();
  await kit.fight(2);
  const enemies = world.enemies();
  kit.place(paladin.id, 5, 5);
  kit.place(friend.id, 6, 5);
  enemies.forEach((foe, index) => kit.place(foe.id, 5 + index, 7));
  kit.giveTurn(paladin.id);
  const card = deriveHand(world.sheet(paladin.id), { myTurn: true, actionUsed: false, bonusUsed: false, reactionUsed: false, attacksMade: 0 }).find((entry) => entry.name === "Compelled Duel");
  return { card, foes: enemies.map((foe) => ({ id: foe.id, name: foe.displayName, kind: "enemy" })) };
}

await test("its card asks for an enemy, and the one picked is goaded by the caster when it fails the save", async () => {
  const { card, foes } = await stage();
  assert.equal(card.target, "enemy");
  assert.equal(card.cost, "bonus");
  assert.equal(handReady(card, null), false, "it waits for a target");
  world.dice(1);
  model.script([reply({ text: "The second dummy turns to face Perrin." })]);
  await model.turn(world, "Perrin casts Compelled Duel.", paladin.id, paladin.userId, { intent: intentBody(card, foes[1]) });
  const held = enemy(foes[1].id);
  assert.ok(held.conditions.includes("goaded"), JSON.stringify(held.conditions));
  assert.equal(goadedAway(held, friend.id), paladin.id, "an attack at anyone else is made at disadvantage");
  assert.equal(goadedAway(held, paladin.id), null, "one at the caster is not");
  assert.deepEqual(enemy(foes[0].id).conditions, []);
  assert.equal(world.sheet(paladin.id).concentratingOn, "Compelled Duel");
});

await test("a creature that makes the save is not goaded", async () => {
  const { foes } = await stage();
  world.dice(20);
  await world.invoke("cast_at_enemy", { characterId: paladin.id, spell: "Compelled Duel", targetEnemyId: foes[0].id });
  assert.deepEqual(enemy(foes[0].id).conditions, []);
});

await test("the goad ends with the caster's concentration", async () => {
  const { foes } = await stage();
  world.dice(1);
  await world.invoke("cast_at_enemy", { characterId: paladin.id, spell: "Compelled Duel", targetEnemyId: foes[0].id });
  assert.ok(enemy(foes[0].id).conditions.includes("goaded"));
  breakConcentration(world.campaign(), null, paladin.id, "the test ends it");
  assert.deepEqual(enemy(foes[0].id).conditions, []);
});

model.close();
world.close();
await finish();
