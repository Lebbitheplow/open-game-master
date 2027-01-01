// Polymorph, True Polymorph and Enlarge/Reduce may be cast at a friend or at
// an unwilling creature, which then saves (SRD 5.1). Their cards offered the
// party alone, and Enlarge/Reduce at a creature on a stat block was refused by
// cast_buff and cast_at_enemy both, each naming the other.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-cards-either-side");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const model = await fakeModel();
model.pointAt(world);
const kit = await combatKit(world);
const { deriveHand } = await import("../src/lib/battlemap/hand.ts");
const { handReady, intentBody } = await import("../src/lib/battlemap/hand-play.ts");
const { cardTargets } = await import("../src/lib/battlemap/hand-suggest.ts");
const { breakConcentration } = await import("../src/lib/dm/concentration.ts");

const SPELLS = ["Polymorph", "True Polymorph", "Enlarge/Reduce", "Haste"];
const mage = world.addHero({
  name: "Mira", class: "wizard", level: 17, maxHp: 80, abilities: { int: 20 }, equipment: [],
  spellcasting: { ability: "int", slots: { 2: { max: 3, used: 0 }, 3: { max: 3, used: 0 }, 4: { max: 3, used: 0 }, 9: { max: 1, used: 0 } }, known: [], prepared: SPELLS, cantrips: [], spellbook: SPELLS },
});

async function stage() {
  await kit.endFight();
  await kit.fight(2);
  const enemies = world.enemies();
  kit.place(mage.id, 5, 5);
  enemies.forEach((enemy, index) => kit.place(enemy.id, 5 + index, 7));
  kit.giveTurn(mage.id);
  const hand = deriveHand(world.sheet(mage.id), { myTurn: true, actionUsed: false, bonusUsed: false, reactionUsed: false, attacksMade: 0 });
  const foes = enemies.map((enemy) => ({ id: enemy.id, name: enemy.displayName, kind: "enemy" }));
  return { foes, cardOf: (spell) => hand.find((card) => card.name === spell) };
}
const self = { id: mage.id, name: mage.name, kind: "self" };
const enemy = (id) => world.enemies().find((entry) => entry.id === id);

await test("the cards offer the party and the enemies; a spell for a willing creature offers the party alone", async () => {
  const { foes, cardOf } = await stage();
  const offered = (spell) => cardTargets(cardOf(spell), { enemies: foes, party: [self], dead: [] }).map((entry) => entry.id);
  for (const spell of SPELLS.slice(0, 3)) {
    assert.deepEqual(offered(spell), [mage.id, ...foes.map((foe) => foe.id)], spell);
    assert.equal(handReady(cardOf(spell), null), false, `${spell} waits for a target`);
  }
  assert.deepEqual(offered("Haste"), [mage.id]);
});

await test("the Enlarge/Reduce card aimed at an enemy shrinks the one picked when it fails its save", async () => {
  const { foes, cardOf } = await stage();
  const before = world.sheet(mage.id).spellcasting.slots[2].used;
  world.dice(1);
  model.script([reply({ text: "The second dummy dwindles." })]);
  await model.turn(world, "Mira casts Enlarge/Reduce.", mage.id, mage.userId, { intent: intentBody(cardOf("Enlarge/Reduce"), foes[1], [], { choice: "reduced" }) });
  assert.ok(enemy(foes[1].id).conditions.includes("reduced"), JSON.stringify(enemy(foes[1].id).conditions));
  assert.ok(!enemy(foes[0].id).conditions.includes("reduced"));
  assert.ok(!world.sheet(mage.id).conditions.includes("reduced"), "and not its caster");
  assert.equal(world.sheet(mage.id).spellcasting.slots[2].used, before + 1);
});

await test("an enemy that makes the Constitution save is not changed, and the slot is spent", async () => {
  const { foes } = await stage();
  const before = world.sheet(mage.id).spellcasting.slots[2].used;
  world.dice(20);
  const out = await world.invoke("cast_buff", { characterId: mage.id, spell: "Enlarge/Reduce", targetEnemyId: foes[0].id, variant: "reduced" });
  assert.match(JSON.stringify(out), /resists Enlarge\/Reduce \(CON save/);
  assert.deepEqual(enemy(foes[0].id).conditions, []);
  assert.equal(world.sheet(mage.id).spellcasting.slots[2].used, before + 1);
});

await test("cast_at_enemy takes it too, and the end of concentration gives the size back", async () => {
  const { foes } = await stage();
  world.dice(1);
  const out = await world.invoke("cast_at_enemy", { characterId: mage.id, spell: "Enlarge/Reduce", targetEnemyId: foes[0].id, condition: "reduced" });
  assert.ok(enemy(foes[0].id).conditions.includes("reduced"), JSON.stringify(out));
  breakConcentration(world.campaign(), null, mage.id, "the test ends it");
  assert.ok(!enemy(foes[0].id).conditions.includes("reduced"), "it ends with the concentration");
});

await test("a buff for the willing is still refused for an enemy, unspent", async () => {
  const { foes } = await stage();
  const before = world.sheet(mage.id).spellcasting.slots[3].used;
  const out = await world.invoke("cast_buff", { characterId: mage.id, spell: "Haste", targetEnemyId: foes[0].id });
  assert.match(JSON.stringify(out), /cannot be cast on an enemy/);
  assert.equal(world.sheet(mage.id).spellcasting.slots[3].used, before);
});

await test("the Polymorph card aimed at an enemy turns it into the beast picked", async () => {
  const { foes, cardOf } = await stage();
  world.dice(1);
  model.script([reply({ text: "Where the dummy stood, a rat." })]);
  await model.turn(world, "Mira casts Polymorph.", mage.id, mage.userId, { intent: intentBody(cardOf("Polymorph"), foes[0], [], { choice: "rat" }) });
  assert.ok(enemy(foes[0].id).conditions.includes("polymorphed"), JSON.stringify(model.requests.at(-1)?.messages.at(-1)).slice(0, 600));
});

model.close();
world.close();
await finish();
