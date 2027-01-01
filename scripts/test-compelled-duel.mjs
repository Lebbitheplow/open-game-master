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
const { duelTurnEnd } = await import("../src/lib/dm/compelled-duel.ts");
const { breakConcentration } = await import("../src/lib/dm/concentration.ts");

const paladin = world.addHero({
  name: "Perrin", class: "paladin", level: 5, maxHp: 44, abilities: { str: 16, cha: 16 }, proficiencies: TRAINED, equipment: [{ name: "Longsword", qty: 1, equipped: true }],
  spellcasting: { ability: "cha", slots: { 1: { max: 10, used: 0 } }, known: [], prepared: ["Compelled Duel"], cantrips: [] },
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

// The rest of the spell's text: what its caster does to end it, and the save
// its creature makes to walk away. All of it was left to the table.
async function duel() {
  const { foes } = await stage();
  world.dice(1);
  await world.invoke("cast_at_enemy", { characterId: paladin.id, spell: "Compelled Duel", targetEnemyId: foes[0].id });
  assert.ok(enemy(foes[0].id).conditions.includes("goaded"));
  return foes;
}
const holds = (foes) => enemy(foes[0].id).conditions.includes("goaded") && world.sheet(paladin.id).concentratingOn === "Compelled Duel";

await test("an attack at the foe of the duel keeps it, and one at anyone else ends it", async () => {
  const foes = await duel();
  kit.place(paladin.id, 5, 6);
  world.dice(10, 4);
  await kit.attack(paladin.id, foes[0].id, { weapon: "Longsword" });
  assert.ok(holds(foes), "her own foe");
  kit.giveTurn(paladin.id);
  world.dice(10, 4);
  const out = await kit.attack(paladin.id, foes[1].id, { weapon: "Longsword" });
  assert.ok(!holds(foes), JSON.stringify(out));
  assert.match(JSON.stringify(out), /Compelled Duel ends: Perrin turned on someone other than/);
  assert.equal(world.sheet(paladin.id).concentratingOn ?? null, null);
});

await test("a friend's attack on someone else does not end it", async () => {
  const foes = await duel();
  kit.place(friend.id, 7, 6);
  kit.giveTurn(friend.id);
  world.dice(10, 4);
  await kit.attack(friend.id, foes[1].id, {});
  assert.ok(holds(foes));
});

await test("a turn of the caster's that ends more than 30 feet from the foe ends it; one within does not", async () => {
  const foes = await duel();
  kit.place(paladin.id, 5, 13);
  assert.deepEqual(duelTurnEnd(world.campaign(), [paladin.id]), [], "30 feet");
  kit.place(paladin.id, 5, 14);
  assert.match(duelTurnEnd(world.campaign(), [paladin.id]).join(), /more than 30 feet/);
  assert.ok(!holds(foes));
});

await test("the foe saves once a turn to walk more than 30 feet away: a failure keeps it there, a success lets it go", async () => {
  const foes = await duel();
  const walk = (y) => world.invoke("move_token", { token: foes[0].id, x: 5, y });
  const at = () => kit.token(foes[0].id).y;
  kit.enemyTurn(foes[0].id);
  kit.place(foes[0].id, 5, 10);
  world.dice(1);
  assert.match((await walk(13)).error ?? "", /held in a duel by Perrin \(WIS save/);
  assert.equal(at(), 10);
  world.dice(20);
  assert.match((await walk(13)).error ?? "", /held in a duel by Perrin:/, "the turn's one save stands");
  assert.ok(!(await walk(11)).error, "within 30 feet it goes where it likes");
  const second = await duel();
  kit.enemyTurn(second[0].id);
  kit.place(second[0].id, 5, 10);
  world.dice(20);
  const gone = await world.invoke("move_token", { token: second[0].id, x: 5, y: 13 });
  assert.ok(!gone.error, JSON.stringify(gone));
  assert.ok(enemy(second[0].id).conditions.includes("goaded"), "goaded all the same");
});

model.close();
world.close();
await finish();
