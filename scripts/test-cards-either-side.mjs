// Polymorph, True Polymorph and Enlarge/Reduce may be cast at a friend or at
// an unwilling creature, which then saves (SRD 5.1). Their cards offered the
// party alone, and Enlarge/Reduce at a creature on a stat block was refused by
// cast_buff and cast_at_enemy both, each naming the other. Levitate and
// Resilient Sphere are the same ("An unwilling creature that succeeds on a
// Constitution saving throw is unaffected"), and offered the enemies alone.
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
const { handReady, intentBody, previewRows } = await import("../src/lib/battlemap/hand-play.ts");
const { cardTargets } = await import("../src/lib/battlemap/hand-suggest.ts");
const { aimedCard } = await import("../src/lib/battlemap/hand-odds.ts");
const { optionFeatureName } = await import("../src/lib/srd/options.ts");
const { breakConcentration } = await import("../src/lib/dm/concentration.ts");

const EITHER = ["Polymorph", "True Polymorph", "Enlarge/Reduce", "Levitate", "Resilient Sphere"];
const SPELLS = [...EITHER, "Haste"];
const mage = world.addHero({
  name: "Mira", class: "wizard", level: 17, maxHp: 80, abilities: { int: 20 }, equipment: [],
  spellcasting: { ability: "int", slots: { 2: { max: 20, used: 0 }, 3: { max: 3, used: 0 }, 4: { max: 20, used: 0 }, 9: { max: 1, used: 0 } }, known: [], prepared: SPELLS, cantrips: [], spellbook: SPELLS },
});
// Everyone a later test needs: a hero joins before the fight that places them.
const friend = world.addHero({ name: "Bram", class: "fighter", level: 5, maxHp: 40, equipment: [] });
const wearer = world.addHero({
  name: "Tamsin", class: "fighter", level: 9, maxHp: 60,
  equipment: ["Boots of Levitation", "Ring of Jumping", "Cloak of the Bat"].map((name, index) => ({ id: `worn-${index}`, name, quantity: 1, equipped: true, attuned: true })),
});
// A hero whose feature casts a spell on themselves, with `known` on a list too.
const withOption = (kind, option, hero) => {
  const made = world.addHero({ maxHp: 50, equipment: [], ...hero });
  world.patch(made.id, { features: [...made.features, { id: "picked", name: optionFeatureName(kind, option), source: kind, description: "" }] });
  return made;
};
const pact = (name, known) =>
  withOption("invocation", "Ascendant Step", {
    name, class: "warlock", level: 9, abilities: { cha: 18 },
    spellcasting: { ability: "cha", slots: { 5: { max: 2, used: 0 } }, known, prepared: [], cantrips: [] },
  });
const windrider = withOption("discipline", "Ride the Wind", {
  name: "Sable", class: "monk", level: 11, abilities: { wis: 16 },
  spellcasting: { ability: "wis", slots: { 3: { max: 2, used: 0 } }, known: ["Fly"], prepared: [], cantrips: [] },
});
world.patch(windrider.id, { resources: { ...world.sheet(windrider.id).resources, ki: { max: 11, used: 0 } } });
const stepper = pact("Nerys", []);
const both = pact("Odile", ["Levitate"]);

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
  for (const spell of EITHER) {
    assert.deepEqual(offered(spell), [mage.id, ...foes.map((foe) => foe.id)], spell);
    assert.equal(handReady(cardOf(spell), null), false, `${spell} waits for a target`);
  }
  assert.deepEqual(offered("Haste"), [mage.id]);
});

await test("aimed at an enemy the card shows the save it makes, and starts on Reduce; aimed at a friend it does neither", async () => {
  const { foes, cardOf } = await stage();
  const saveRow = (card, aim) => previewRows(card, aim).find((row) => row.tone === "save")?.value ?? null;
  for (const [spell, save] of [["Polymorph", "WIS save vs DC 19"], ["True Polymorph", "WIS save vs DC 19"], ["Enlarge/Reduce", "CON save vs DC 19"], ["Levitate", "CON save vs DC 19"], ["Resilient Sphere", "DEX save vs DC 19"]]) {
    assert.equal(saveRow(aimedCard(cardOf(spell), foes[0], []), foes[0]), save, spell);
    assert.equal(saveRow(aimedCard(cardOf(spell), self, []), self), null, `${spell} at herself`);
  }
  const card = cardOf("Enlarge/Reduce");
  assert.equal(intentBody(aimedCard(card, foes[0], []), foes[0], [], {}).variant, "reduced");
  assert.equal(intentBody(aimedCard(card, self, []), self, [], {}).variant, intentBody(card, self, [], {}).variant);
  const effect = (aim, choices) => previewRows(aimedCard(card, aim, []), aim, [], choices).find((row) => row.key === "Effect")?.value;
  assert.equal(effect(foes[0], {}), "reduced, -1d4");
  assert.equal(effect(foes[0], { choice: "enlarged" }), "enlarged, 1d4");
  assert.equal(effect(self, {}), "enlarged, 1d4");
  assert.equal(effect(self, { choice: "reduced" }), "reduced, -1d4", "the choice decides, whoever it is for");
  assert.equal(intentBody(aimedCard(card, foes[0], []), foes[0], [], { choice: "enlarged" }).variant, "enlarged", "the player's own pick stands");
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

await test("a creature in a globe the spell cannot pass makes no save and spends nothing against it", async () => {
  const { foes } = await stage();
  const { saveZones } = await import("../src/lib/dm/zone-store.ts");
  const map = kit.map();
  kit.setEnemy(foes[0].id, { stats: { legendaryResistances: 3 } });
  const cells = [];
  for (let y = 6; y <= 8; y += 1) for (let x = 4; x <= 6; x += 1) cells.push(y * map.width + x);
  saveZones(map.id, [...map.spellZones, { id: "globe", spell: "Globe of Invulnerability", casterId: foes[0].id, casterKind: "enemy", casterName: foes[0].name, origin: { x: 5, y: 7 }, cells, concentration: false, castRound: world.encounter().round, untilRound: null, slotLevel: 6, dc: null }]);
  world.dice(1);
  const { result: out } = await world.invoke("cast_buff", { characterId: mage.id, spell: "Enlarge/Reduce", targetEnemyId: foes[0].id, variant: "reduced" });
  assert.match(out.noEffect ?? "", /Globe of Invulnerability/, JSON.stringify(out));
  assert.doesNotMatch(out.noEffect ?? "", /save|legendary/i);
  assert.deepEqual(enemy(foes[0].id).conditions, []);
});

await test("the Polymorph card aimed at an enemy turns it into the beast picked", async () => {
  const { foes, cardOf } = await stage();
  world.dice(1);
  model.script([reply({ text: "Where the dummy stood, a rat." })]);
  await model.turn(world, "Mira casts Polymorph.", mage.id, mage.userId, { intent: intentBody(cardOf("Polymorph"), foes[0], [], { choice: "rat" }) });
  assert.ok(enemy(foes[0].id).conditions.includes("polymorphed"), JSON.stringify(model.requests.at(-1)?.messages.at(-1)).slice(0, 600));
});

const TAKEN = [["Levitate", "levitating", 2], ["Resilient Sphere", "enclosed", 4]];
// What a tool answered, done or refused.
const call = async (...args) => {
  const out = await world.invoke(...args);
  return out.result ?? out;
};
const spent = (level, hero = mage) => world.sheet(hero.id).spellcasting.slots[level].used;
const drop = () => breakConcentration(world.campaign(), null, mage.id, "the test ends it");

await test("SRD 5.1: Levitate and Resilient Sphere at a willing creature take hold with no save, for as long as the caster concentrates", async () => {
  for (const [spell, condition, level] of TAKEN) {
    const { cardOf } = await stage();
    const before = spent(level);
    world.dice(20);
    model.script([reply({ text: "It takes hold." })]);
    await model.turn(world, `Mira casts ${spell}.`, mage.id, mage.userId, { intent: intentBody(aimedCard(cardOf(spell), self, []), self, [], {}) });
    assert.ok(world.sheet(mage.id).conditions.includes(condition), `${spell}: ${JSON.stringify(world.sheet(mage.id).conditions)}`);
    assert.equal(spent(level), before + 1, spell);
    assert.ok(world.enemies().every((entry) => !entry.conditions.includes(condition)), `${spell} reaches no enemy`);
    drop();
    assert.ok(!world.sheet(mage.id).conditions.includes(condition), `${spell} ends with the concentration`);
  }
});

await test("their cards aimed at an enemy still ask for the save", async () => {
  for (const [spell, condition] of TAKEN) {
    for (const [die, held] of [[1, true], [20, false]]) {
      const { foes, cardOf } = await stage();
      world.dice(die);
      model.script([reply({ text: "The dummy answers the spell." })]);
      await model.turn(world, `Mira casts ${spell}.`, mage.id, mage.userId, { intent: intentBody(aimedCard(cardOf(spell), foes[0], []), foes[0], [], {}) });
      assert.equal(enemy(foes[0].id).conditions.includes(condition), held, `${spell} on a ${die}`);
      drop();
    }
  }
});

await test("either cast tool lays them on a friend, and cast_buff asks who when nobody is named", async () => {
  for (const [spell, condition, level] of TAKEN) {
    await stage();
    kit.place(friend.id, 4, 5);
    const before = spent(level);
    const asked = await call("cast_buff", { characterId: mage.id, spell });
    assert.equal(asked.retry, true, JSON.stringify(asked));
    assert.match(asked.error, /needs its creature/);
    assert.equal(spent(level), before, "nothing was spent");
    for (const [tool, aim] of [["cast_buff", { targetCharacterIds: [friend.id] }], ["cast_at_enemy", { targetEnemyId: friend.id }]]) {
      world.dice(20);
      kit.giveTurn(mage.id);
      const out = await call(tool, { characterId: mage.id, spell, ...aim });
      assert.ok(world.sheet(friend.id).conditions.includes(condition), `${tool}: ${JSON.stringify(out)}`);
      drop();
    }
  }
});

await test("a character fighting on the other side makes the save, whichever tool is called", async () => {
  const { moveToSide } = await import("../src/lib/dm/combat-sides.ts");
  await stage();
  kit.place(friend.id, 4, 5);
  moveToSide(world.campaign(), friend.id, "foe", { quiet: true });
  for (const [tool, aim] of [["cast_buff", { targetCharacterIds: [friend.id] }], ["cast_at_enemy", { targetEnemyId: friend.id }]]) {
    for (const [die, held] of [[20, false], [1, true]]) {
      world.dice(die);
      kit.giveTurn(mage.id);
      const out = await call(tool, { characterId: mage.id, spell: "Levitate", ...aim });
      assert.equal(world.sheet(friend.id).conditions.includes("levitating"), held, `${tool} on a ${die}: ${JSON.stringify(out)}`);
      drop();
    }
  }
  moveToSide(world.campaign(), friend.id, "party", { quiet: true });
});

const handOf = (hero) => deriveHand(world.sheet(hero.id), { myTurn: true, actionUsed: false, bonusUsed: false, reactionUsed: false, attacksMade: 0 });

await test("an item or an invocation that casts on its user offers nobody else, and is refused on them", async () => {
  const { foes } = await stage();
  kit.place(wearer.id, 4, 5);
  for (const spell of ["Levitate", "Jump", "Polymorph"]) {
    const card = handOf(wearer).find((entry) => entry.name === spell || entry.intent?.spell === spell);
    assert.ok(card, `${spell}: ${handOf(wearer).map((entry) => entry.name).join(", ")}`);
    assert.equal(card.target, "self", spell);
    assert.equal(card.eitherSide, undefined, spell);
  }
  kit.giveTurn(wearer.id);
  const used = await world.invoke("use_item", { characterId: wearer.id, item: "Boots of Levitation", spell: "Levitate" });
  for (const [tool, aim] of [["cast_buff", { targetCharacterIds: [mage.id] }], ["cast_at_enemy", { targetEnemyId: foes[0].id }]]) {
    const out = await call(tool, { characterId: wearer.id, spell: "Levitate", ...aim });
    assert.equal(out.refused, "rules", `${JSON.stringify(used)} ${JSON.stringify(out)}`);
    assert.match(out.error, /on Tamsin alone/);
  }
  const own = await call("cast_buff", { characterId: wearer.id, spell: "Levitate" });
  assert.ok(world.sheet(wearer.id).conditions.includes("levitating"), JSON.stringify(own));
});

await test("Ascendant Step lifts the warlock alone; one who has the spell on a list too lifts others from a slot", async () => {
  const { foes } = await stage();
  kit.place(stepper.id, 4, 5);
  kit.place(both.id, 3, 5);
  const card = handOf(stepper).find((entry) => entry.name === "Levitate");
  assert.equal(card?.target, "self", handOf(stepper).map((entry) => entry.name).join(", "));
  assert.equal(card.eitherSide, undefined);
  kit.giveTurn(stepper.id);
  const out = await call("cast_at_enemy", { characterId: stepper.id, spell: "Levitate", targetEnemyId: foes[0].id });
  assert.equal(out.refused, "rules", JSON.stringify(out));
  assert.match(out.error, /on themselves only/);
  kit.giveTurn(both.id);
  world.dice(1);
  const lifted = await call("cast_at_enemy", { characterId: both.id, spell: "Levitate", targetEnemyId: foes[0].id });
  assert.ok(enemy(foes[0].id).conditions.includes("levitating"), JSON.stringify(lifted));
  assert.equal(spent(5, both), 1, "the slot pays for another creature");
});

await test("a counted casting on oneself leaves the same spell's slots free for a friend", async () => {
  await stage();
  kit.place(windrider.id, 4, 5);
  kit.place(friend.id, 4, 6);
  kit.giveTurn(windrider.id);
  const ki = () => world.sheet(windrider.id).resources.ki.used;
  const out = await call("cast_buff", { characterId: windrider.id, spell: "Fly", targetCharacterIds: [friend.id] });
  assert.ok(world.sheet(friend.id).conditions.includes("flying"), JSON.stringify(out));
  assert.deepEqual([spent(3, windrider), ki()], [1, 0], "a slot, and no ki, for the friend");
  kit.giveTurn(windrider.id);
  await call("cast_buff", { characterId: windrider.id, spell: "Fly", targetCharacterIds: [windrider.id] });
  assert.deepEqual([spent(3, windrider), ki()], [1, 4], "ki for the monk's own flight");
});

await test("the Polymorph card tells its player to choose the beast, in no words of the storyteller's", async () => {
  const { cardOf } = await stage();
  const words = JSON.stringify(cardOf("Polymorph"));
  assert.match(words, /Choose the beast form/);
  assert.doesNotMatch(words, /Pass variant/);
});

model.close();
world.close();
await finish();
