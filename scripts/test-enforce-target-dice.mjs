// Issue 1539: a spell whose die follows its target. Toll the Dead (ODM's own
// wording, src/lib/srd/authored-spells.json) deals d8s to a creature at full
// hit points and d12s to one that has lost any, at every cantrip tier, and
// nothing on a successful save. Every cast path rolled d8s: the dice were
// read with no target in hand.
//
// Dice forced; every check reads the dice the engine rolled (their sides),
// the damage it reports and the stored hit points.
import assert from "node:assert/strict";
import "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { freshTurn } from "./lib/enforce-spells.mjs";
import { caster, closeTables, enemyOf, FIGHTER, invokeAsAi, table } from "./lib/enforce-spell-kit.mjs";

const { test, finish } = suite("test-enforce-target-dice");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { woundedDieOf, woundedDice, missingHitPoints } = await import("../src/lib/srd/target-dice-logic.ts");
const { spellDamageFor } = await import("../src/lib/content/index.ts");
const { deriveHand, FRESH_TURN } = await import("../src/lib/battlemap/hand.ts");

const SPELL = "Toll the Dead";
const setEnemyHp = (id, hp) => getDatabase().prepare("UPDATE encounter_enemies SET current_hp = ? WHERE id = ?").run(hp, id);
// The damage dice of one call: every die that is not the save's d20.
const damageSides = (log) => log.filter((die) => die.sides !== 20).map((die) => die.sides);

await test("The rule is read from the spell's own words, and only a swap of the die counts", () => {
  assert.deepEqual(woundedDieOf("On a failed Wisdom saving throw it takes 1d8 necrotic damage, or 1d12 instead if it has already lost any hit points."), { from: 8, to: 12 });
  assert.deepEqual(woundedDieOf("The target takes 1d6 cold damage. If the target is missing any of its hit points, it instead takes 1d10 cold damage."), { from: 6, to: 10 });
  assert.equal(woundedDieOf("The target takes 8d6 fire damage on a failed save, or half as much on a successful one."), null);
  assert.equal(woundedDieOf("The target takes 2d6 damage, and an extra 1d6 if it is missing any of its hit points."), null);
  assert.equal(woundedDice("3d8", { from: 8, to: 12 }), "3d12");
  assert.equal(missingHitPoints({ currentHp: 10, maxHp: 10 }), false);
  assert.equal(missingHitPoints({ currentHp: 9, maxHp: 10 }), true);
  assert.equal(missingHitPoints(null), false);
});

await test("The dice for a caster: d8s with no target or a whole one, d12s at a wounded one, at levels 1, 5, 11 and 17", () => {
  for (const [level, count] of [[1, 1], [5, 2], [11, 3], [17, 4]]) {
    assert.equal(spellDamageFor({ spell: SPELL, casterLevel: level })?.dice, `${count}d8`);
    assert.equal(spellDamageFor({ spell: SPELL, casterLevel: level, target: { currentHp: 20, maxHp: 20 } })?.dice, `${count}d8`);
    assert.equal(spellDamageFor({ spell: SPELL, casterLevel: level, target: { currentHp: 19, maxHp: 20 } })?.dice, `${count}d12`);
  }
});

for (const [level, count] of [[1, 1], [5, 2], [11, 3], [17, 4]]) {
  for (const path of ["storyteller", "table"]) {
    await test(`Level ${level}, ${path}: ${count}d8 at a whole creature, ${count}d12 at a wounded one, nothing on a successful save`, async () => {
      // The storyteller casts for a companion it plays (the report's cleric);
      // a player's own character is cast for at the table.
      const { world, sheets: [cleric], enemies: [wolf] } = await table([caster("cleric", "wis", [], [SPELL], level)], 1, { maxHp: 200 });
      if (path === "storyteller") {
        getDatabase().prepare("UPDATE character_sheets SET is_companion = 1 WHERE id = ?").run(cleric.id);
      }
      const cast = async (saveFace, faces) => {
        await freshTurn(world);
        world.diceLog();
        world.dice(saveFace, ...faces);
        const args = { characterId: cleric.id, targetEnemyId: wolf.id, spell: SPELL };
        const out = path === "storyteller" ? await invokeAsAi(world, "cast_at_enemy", args) : await world.invoke("cast_at_enemy", args);
        const log = world.diceLog();
        world.clearDice();
        assert.equal(out.ok, true, out.error);
        return { out: out.result ?? out, sides: damageSides(log) };
      };
      // Whole, and it saves: no dice, no damage.
      const spared = await cast(20, []);
      assert.equal(spared.out.saved, true);
      assert.deepEqual(spared.sides, []);
      assert.equal(enemyOf(world, wolf.id).currentHp, 200);
      // Whole, and it fails: d8s.
      const whole = await cast(1, new Array(count).fill(8));
      assert.deepEqual(whole.sides, new Array(count).fill(8));
      assert.equal(whole.out.damage, 8 * count);
      assert.equal(enemyOf(world, wolf.id).currentHp, 200 - 8 * count);
      // Now it has lost hit points, and fails: d12s.
      const wounded = await cast(1, new Array(count).fill(12));
      assert.deepEqual(wounded.sides, new Array(count).fill(12));
      assert.equal(wounded.out.damage, 12 * count);
      assert.equal(enemyOf(world, wolf.id).currentHp, 200 - 20 * count);
      // Wounded, and it saves: nothing still.
      const held = await cast(20, []);
      assert.equal(held.out.saved, true);
      assert.deepEqual(held.sides, []);
      assert.equal(enemyOf(world, wolf.id).currentHp, 200 - 20 * count);
    });
  }
}

await test("The damage card of a casting at a wounded creature is rolled as 2d12", async () => {
  const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
  const { world, sheets: [cleric], enemies: [wolf] } = await table([caster("cleric", "wis", [], [SPELL], 5)], 1, { maxHp: 200 });
  setEnemyHp(wolf.id, 150);
  const before = new Set(listRecentRolls(world.campaignId, 200).map((roll) => roll.id));
  world.dice(1, 5, 5);
  const out = await world.invoke("cast_at_enemy", { characterId: cleric.id, targetEnemyId: wolf.id, spell: SPELL });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  const cards = JSON.stringify(listRecentRolls(world.campaignId, 200).filter((roll) => !before.has(roll.id)));
  assert.match(cards, /2d12/);
  assert.doesNotMatch(cards, /2d8/);
});

await test("The Hand's card shows the plain dice and says what a wounded creature takes", async () => {
  const { world, sheets: [cleric] } = await table([caster("cleric", "wis", [], [SPELL], 5)]);
  const card = deriveHand(world.sheet(cleric.id), FRESH_TURN, {}).find((entry) => entry.name === SPELL);
  assert.ok(card, "the cantrip has a card");
  assert.equal(card.damage, "2d8");
  assert.ok(JSON.stringify(card).includes("2d12 against a creature missing hit points."), JSON.stringify(card));
});

await test("Two creatures of one turn each take their own die: the wounded one d12s, the whole one d8s", async () => {
  const { world, sheets: [cleric], enemies: [hurt, whole] } = await table([caster("cleric", "wis", [], [SPELL], 5)], 2, { maxHp: 200 });
  setEnemyHp(hurt.id, 150);
  const sidesAt = async (enemyId) => {
    await freshTurn(world);
    world.diceLog();
    world.dice(1, 5, 5);
    const out = await world.invoke("cast_at_enemy", { characterId: cleric.id, targetEnemyId: enemyId, spell: SPELL });
    const log = world.diceLog();
    world.clearDice();
    assert.equal(out.ok, true, out.error);
    return damageSides(log);
  };
  assert.deepEqual(await sidesAt(hurt.id), [12, 12]);
  assert.deepEqual(await sidesAt(whole.id), [8, 8]);
});

await test("One casting at a wounded creature and a whole one (a Death cleric's Reaper): the second creature rolls its own d8s, not the first one's d12s", async () => {
  const reaper = { subclass: "Death Domain", features: [{ name: "Reaper", source: "subclass", description: "" }] };
  const { world, sheets: [cleric], enemies: [hurt, whole] } = await table([caster("cleric", "wis", [], [SPELL], 5, reaper)], 2, { maxHp: 200 });
  setEnemyHp(hurt.id, 150);
  // One casting at both: each creature's save, then its own dice. Sharing
  // the first creature's roll gave the whole one 10 from d12s and no dice.
  world.diceLog();
  world.dice(1, 5, 5, 1, 6, 6);
  const out = await world.invoke("cast_at_enemy", { characterId: cleric.id, targets: [{ targetEnemyId: hurt.id }, { targetEnemyId: whole.id }], spell: SPELL });
  const log = world.diceLog();
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(damageSides(log), [12, 12, 8, 8]);
  assert.equal(enemyOf(world, hurt.id).currentHp, 140);
  assert.equal(enemyOf(world, whole.id).currentHp, 188);
});

await test("Twinned Spell at a wounded creature and a whole one, cast by the storyteller: the second creature rolls its own d8s", async () => {
  const { world, sheets: [sorcerer], enemies: [hurt, whole] } = await table([caster("sorcerer", "cha", [], [SPELL], 5)], 2, { maxHp: 200 });
  getDatabase().prepare("UPDATE character_sheets SET is_companion = 1 WHERE id = ?").run(sorcerer.id);
  world.patch(sorcerer.id, {
    features: [...world.sheet(sorcerer.id).features, { name: "Metamagic: Twinned Spell", source: "choice", description: "" }],
    resources: { ...world.sheet(sorcerer.id).resources, sorcery_points: { max: 5, used: 0 } },
  });
  setEnemyHp(hurt.id, 150);
  const twinned = await invokeAsAi(world, "use_resource", { characterId: sorcerer.id, resource: "Sorcery Points", variant: "Twinned Spell", amount: 1 });
  assert.equal(twinned.ok, true, twinned.error);
  const castAt = async (enemyId, faces) => {
    world.diceLog();
    world.dice(...faces);
    const out = await invokeAsAi(world, "cast_at_enemy", { characterId: sorcerer.id, targetEnemyId: enemyId, spell: SPELL });
    const log = world.diceLog();
    world.clearDice();
    assert.equal(out.ok, true, out.error);
    return { out: out.result ?? out, sides: damageSides(log) };
  };
  assert.deepEqual((await castAt(hurt.id, [1, 5, 5])).sides, [12, 12]);
  // The casting's second creature, on the same turn with no new action.
  const second = await castAt(whole.id, [1, 6, 6]);
  assert.ok(second.out.continuing, "the second creature is the same casting's");
  assert.deepEqual(second.sides, [8, 8]);
  assert.equal(enemyOf(world, whole.id).currentHp, 188);
});

await test("The one-creature spell sent through aoe_damage with its one creature still follows that creature", async () => {
  const { world, sheets: [cleric], enemies: [hurt] } = await table([caster("cleric", "wis", [], [SPELL], 5)], 1, { maxHp: 200 });
  setEnemyHp(hurt.id, 150);
  world.diceLog();
  world.dice(5, 5, 1);
  const out = await world.invoke("aoe_damage", { casterCharacterId: cleric.id, enemyIds: [hurt.id], spell: SPELL });
  const log = world.diceLog();
  world.clearDice();
  assert.equal(out.ok, true, JSON.stringify(out).slice(0, 400));
  assert.deepEqual(damageSides(log), [12, 12]);
});

await test("An enemy caster's Toll the Dead: d8s at a hero at full hit points behind temporary ones, d12s at a wounded hero", async () => {
  const block = { maxHp: 200, spells: [SPELL], spellcasting: { ability: "wis", dc: 15, attack: 7, casterLevel: 5, slots: {}, spells: [{ name: SPELL, level: 0 }] } };
  const { world, sheets: [hero], enemies: [priest] } = await table([{ ...FIGHTER, name: "Aria" }], 1, block);
  const full = world.sheet(hero.id).maxHp;
  const castAt = async () => {
    const encounters = await import("../src/lib/db/encounters.ts");
    const now = world.encounter();
    // The priest's action back for each casting.
    encounters.saveEncounter({ ...now, turnBudget: null, reactionsUsed: [], legendary: { ...now.legendary, acted: undefined, turns: undefined } });
    world.diceLog();
    world.dice(1, 6, 6);
    const out = await world.invoke("cast_at_player", { characterId: hero.id, casterEnemyId: priest.id, spell: SPELL });
    const log = world.diceLog();
    world.clearDice();
    assert.equal(out.ok, true, out.error);
    return damageSides(log);
  };
  world.patch(hero.id, { currentHp: full, tempHp: 5 });
  assert.deepEqual(await castAt(), [8, 8]);
  world.patch(hero.id, { currentHp: full - 3, tempHp: 0 });
  assert.deepEqual(await castAt(), [12, 12]);
});

closeTables();
finish();
