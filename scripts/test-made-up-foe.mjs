// A foe made up at the table: a name the bestiary does not know and a
// challenge rating (src/lib/bestiary/synthesize.ts, made-up-foe.ts).
//
// Arc run F104: start_encounter made "The Wardenless" from its name and a
// rating, and the GM was handed "Strike +4 (4d6+3 untyped)", two swings a
// turn. Untyped damage meets no resistance, so the raging barbarian took 17
// and 15 whole and went down; and 34 a round is more than the table gives a
// challenge 4 creature. The blow has a real type now, the round's damage is
// the rating's, and a name that says what the thing is gives it its kind.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-made-up-foe");
const world = await openWorld();
const kit = await combatKit(world);

const { synthesizeStats } = await import("../src/lib/bestiary/synthesize.ts");
const { madeUpFoeStats } = await import("../src/lib/bestiary/made-up-foe.ts");
const { namedKind } = await import("../src/lib/bestiary/creature-draft-logic.ts");
const { CR_TABLE, damagePerRound } = await import("../src/lib/bestiary/derive-cr.ts");
const { DAMAGE_TYPES } = await import("../src/lib/bestiary/kit.ts");
const { isValidExpression } = await import("../src/lib/dice.ts");

await test("a made-up foe's blow has a real damage type at every rating", () => {
  for (const row of CR_TABLE) {
    const [strike] = synthesizeStats(row.cr).attacks;
    assert.ok(DAMAGE_TYPES.includes(strike.type), `CR ${row.cr}: ${strike.type}`);
    assert.equal(strike.type, "bludgeoning");
    assert.ok(isValidExpression(strike.damage), strike.damage);
  }
});

await test("its damage for the round is inside the table's band for the rating", () => {
  for (const row of CR_TABLE) {
    const stats = synthesizeStats(row.cr);
    const round = damagePerRound(stats).perRound;
    assert.ok(
      round >= row.damageMin && round <= Math.max(1, row.damageMax),
      `CR ${row.cr}: ${stats.attacks[0].damage} x${stats.attacksPerTurn} is ${round} a round, the table says ${row.damageMin} to ${row.damageMax}`,
    );
  }
  // The run's foe, sent at challenge 3.5: two swings of 4d6+3 (34 a round).
  const wardenless = synthesizeStats(3.5);
  assert.equal(wardenless.attacksPerTurn, 2);
  assert.ok(damagePerRound(wardenless).perRound <= 26, wardenless.attacks[0].damage);
});

await test("a name that says what the thing is gives it its kind; a name that only sounds like one does not", () => {
  assert.equal(namedKind("Drowned Sailor"), "undead");
  assert.equal(namedKind("Clockwork Sentinels"), "construct");
  assert.equal(namedKind("The Wardenless"), null);
  assert.equal(namedKind("The Tidefather"), null);
  // "bone" and "thorn" start these words; neither is the word.
  assert.equal(namedKind("Bonecrusher"), null);
  assert.equal(namedKind("Thornwood Bandit"), "humanoid");

  const sailor = madeUpFoeStats(1, "Drowned Sailor");
  assert.equal(sailor.type, "undead");
  assert.match(sailor.immune, /poison/);
  assert.match(sailor.conditionImmune, /poisoned/);
  assert.equal(sailor.attacks[0].type, "bludgeoning");
  assert.equal(sailor.attacks[0].damage, synthesizeStats(1).attacks[0].damage);

  const plain = madeUpFoeStats(3.5, "The Wardenless The Wardenless");
  assert.equal(plain.type, undefined);
  assert.deepEqual(plain.attacks, synthesizeStats(3.5).attacks);
});

await test("a raging barbarian halves a made-up foe's blow", async () => {
  const grusha = world.addHero({
    name: "Grusha", class: "barbarian", level: 5, race: "half_orc", abilities: { str: 16, con: 14 },
    maxHp: 40, proficiencies: TRAINED, equipment: [{ name: "Greataxe", qty: 1 }],
  });
  await world.beginFight([{ monster: "The Wardenless", name: "The Wardenless", cr: 2 }], { heroFaces: { [grusha.id]: 19 } });
  const [foe] = world.enemies();
  assert.equal(foe.stats.attacks[0].type, "bludgeoning");
  kit.openField();
  kit.place(grusha.id, 5, 5);
  kit.place(foe.id, 5, 6);
  world.patch(grusha.id, { conditions: ["raging"], ac: 5, acOverride: true });
  const before = world.sheet(grusha.id).currentHp;
  // To hit 15, then every damage die a 4: 4d6+3 is 19, halved to 9.
  world.dice(15, 4, 4, 4, 4);
  const out = await world.invoke("enemy_attack", { enemyId: foe.id, targetCharacterId: grusha.id });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  const rolled = Number(/^(\d+)d6\+(\d+)$/.exec(foe.stats.attacks[0].damage)?.slice(1).reduce((sum, part, index) => sum + (index === 0 ? Number(part) * 4 : Number(part)), 0));
  assert.equal(before - world.sheet(grusha.id).currentHp, Math.floor(rolled / 2), JSON.stringify(out.result).slice(0, 400));
  await kit.endFight();
});

await test("the GM assistant's made-up block is the same one", async () => {
  const { quickStatblock } = await import("../src/lib/dm/assist.ts");
  const block = quickStatblock(world.campaign(), { ref: "Drowned Helmsman", cr: 2 });
  assert.equal(block.synthesized, true);
  assert.equal(block.stats.type, "undead");
  assert.equal(block.stats.attacks[0].type, "bludgeoning");
});

finish();
