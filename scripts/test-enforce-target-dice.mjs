// Issue 1539: a spell whose die follows its target. Toll the Dead (ODM's own
// wording, src/lib/srd/authored-spells.json) deals d8s to a creature at full
// hit points and d12s to one that has lost any, at every cantrip tier, and
// nothing on a successful save. Every cast path rolled d8s: the dice were
// read with no target in hand.
//
// Below them, the rest of the same family: a cantrip whose tiers sit in its
// description, a die that changes only below half hit points, dice added
// against some creatures, and Call Lightning's d10 in a storm. The homebrew
// spells here are this suite's own words, so it runs with no content pack.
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
const { bonusApplies, targetBonusOf, woundedDieOf, woundedDice, woundedEnough } = await import("../src/lib/srd/target-dice-logic.ts");
const { spellDamageFor } = await import("../src/lib/content/index.ts");
const { deriveHand, FRESH_TURN } = await import("../src/lib/battlemap/hand.ts");

const SPELL = "Toll the Dead";
const setEnemyHp = (id, hp) => getDatabase().prepare("UPDATE encounter_enemies SET current_hp = ? WHERE id = ?").run(hp, id);
// The damage dice of one call: every die that is not the save's d20.
const damageSides = (log) => log.filter((die) => die.sides !== 20).map((die) => die.sides);

await test("The rule is read from the spell's own words, and only a swap of the die counts", () => {
  assert.deepEqual(woundedDieOf("On a failed Wisdom saving throw it takes 1d8 necrotic damage, or 1d12 instead if it has already lost any hit points."), { from: 8, to: 12, at: "missing" });
  assert.deepEqual(woundedDieOf("The target takes 1d6 cold damage. If the target is missing any of its hit points, it instead takes 1d10 cold damage."), { from: 6, to: 10, at: "missing" });
  assert.equal(woundedDieOf("The target takes 8d6 fire damage on a failed save, or half as much on a successful one."), null);
  assert.equal(woundedDieOf("The target takes 2d6 damage, and an extra 1d6 if it is missing any of its hit points."), null);
  assert.equal(woundedDice("3d8", { from: 8, to: 12 }), "3d12");
  assert.equal(woundedEnough({ currentHp: 10, maxHp: 10 }, "missing"), false);
  assert.equal(woundedEnough({ currentHp: 9, maxHp: 10 }, "missing"), true);
  assert.equal(woundedEnough(null, "missing"), false);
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
  // The expressions alone: a card's random id can hold "2d8".
  const thrown = listRecentRolls(world.campaignId, 200).filter((roll) => !before.has(roll.id)).map((roll) => roll.expression);
  assert.ok(thrown.includes("2d12"), thrown.join(", "));
  assert.ok(!thrown.includes("2d8"), thrown.join(", "));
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

// ---- tiers in the description, and a die that changes below half ----

const { createHomebrew } = await import("../src/lib/db/homebrew.ts");
const spellOf = (world, name, data) => createHomebrew(world.owner.id, { kind: "spell", name, data: { school: "necromancy", classes: ["cleric", "wizard"], range: "60 feet", casting_time: "1 action", ...data } });
const KNELL = {
  level: 0,
  desc: "One creature in range must succeed on a Wisdom saving throw or take 1d8 necrotic damage. If it is below half its maximum hit points, the damage increases to 1d12.\n\nThe damage increases by one die when you reach 5th level (2d8 or 2d12), 11th level (3d8 or 3d12), and 17th level (4d8 or 4d12).",
};

await test("A die that changes below half is read as that, not as any wound", () => {
  assert.deepEqual(woundedDieOf(KNELL.desc), { from: 8, to: 12, at: "half" });
  assert.equal(woundedEnough({ currentHp: 10, maxHp: 20 }, "half"), false);
  assert.equal(woundedEnough({ currentHp: 9, maxHp: 20 }, "half"), true);
  assert.equal(woundedEnough({ currentHp: 10, maxHp: 21 }, "half"), true);
});

await test("Cantrip tiers are read wherever the book prints them, and only the plain die of each", async () => {
  const { cantripTiers } = await import("../src/lib/srd/spell-scaling.ts");
  assert.deepEqual(cantripTiers("increases by 1d10 when you reach 5th level (2d10), 11th level (3d10), and 17th level (4d10)."), ["2d10", "3d10", "4d10"]);
  assert.deepEqual(cantripTiers("one die when you reach 5th level (2d8 or 2d12), 11th level (3d8 or 3d12), and 17th level (4d8 or 4d12)."), ["2d8", "3d8", "4d8"]);
  assert.deepEqual(cantripTiers("1d4 when you reach 5th level (2d4 + 2d4), 11th level (3d4 + 3d4), and 17th level (4d4 + 4d4)."), ["2d4+2d4", "3d4+3d4", "4d4+4d4"]);
  assert.deepEqual(cantripTiers("increases to 2d6 when you reach 5th level, 3d6 when you reach 11th level, and 4d6 when you reach 17th level."), ["2d6", "3d6", "4d6"]);
  assert.deepEqual(cantripTiers("The damage increases when you reach higher levels: 2d8 at 5th level, 3d8 at 11th level, and 4d8 at 17th level."), ["2d8", "3d8", "4d8"]);
  assert.equal(cantripTiers("The burning creature takes 2d6 fire damage at the start of its turn."), null);
});

for (const [level, count] of [[1, 1], [5, 2], [11, 3], [17, 4]]) {
  await test(`Level ${level}: ${count}d8 at exactly half hit points, ${count}d12 one point below`, async () => {
    const { world, sheets: [cleric], enemies: [wolf] } = await table([caster("cleric", "wis", [], ["Hollow Knell"], level)], 1, { maxHp: 200 });
    spellOf(world, "Hollow Knell", KNELL);
    for (const [hp, sides] of [[100, 8], [99, 12]]) {
      setEnemyHp(wolf.id, hp);
      await freshTurn(world);
      world.diceLog();
      world.dice(1, ...new Array(count).fill(5));
      const out = await world.invoke("cast_at_enemy", { characterId: cleric.id, targetEnemyId: wolf.id, spell: "Hollow Knell" });
      const log = world.diceLog();
      world.clearDice();
      assert.equal(out.ok, true, out.error);
      assert.deepEqual(damageSides(log), new Array(count).fill(sides));
      assert.equal(enemyOf(world, wolf.id).currentHp, hp - 5 * count);
    }
  });
}

await test("With no target in hand the dice are the plain ones, and the rule says when they change", async () => {
  const { mechSpellDamage } = await import("../src/lib/srd/spell-dice.ts");
  const rolled = mechSpellDamage({ spell: "Hollow Knell", mech: null, spellLevel: 0, casterLevel: 5, desc: KNELL.desc, higherLevel: "" });
  assert.deepEqual([rolled.dice, rolled.wounded, rolled.woundedAt], ["2d8", "2d12", "half"]);
});

// ---- dice added against some creatures ----

const target = (type, extra = {}) => ({ currentHp: 10, maxHp: 10, stats: { type }, ...extra });
const REBUKE = { level: 1, desc: "The creature must succeed on a Constitution saving throw or take 1d8 radiant damage. If the creature is a fiend or undead, it takes an extra 1d8 radiant damage." };
const SUNDER = { level: 4, desc: "Make a ranged spell attack against a creature in range. On a hit, the target takes 5d8 cold damage. If the target isn't native to the plane you're on, it takes an extra 3d6 psychic damage." };
const BRINE = { level: 3, desc: "The target must succeed on a Constitution saving throw or take 2d8 slashing damage. Constructs and undead shrug off the pain; plants and creatures composed mostly of water, such as water elementals, also take an additional 2d8 necrotic damage if they fail the saving throw." };

await test("Who the added dice are for is read from the clause that adds them", () => {
  assert.deepEqual(targetBonusOf(REBUKE.desc), { dice: "1d8", type: "radiant", types: ["fiend", "undead"], water: false, foreign: false });
  assert.deepEqual(targetBonusOf(SUNDER.desc), { dice: "3d6", type: "psychic", types: [], water: false, foreign: true });
  // The constructs and undead of the clause before are not its creatures, and
  // the water elementals are an example of water, not all elementals.
  assert.deepEqual(targetBonusOf(BRINE.desc), { dice: "2d8", type: "necrotic", types: ["plant"], water: true, foreign: false });
  assert.equal(targetBonusOf("The target takes an extra 2d6 fire damage at the start of its next turn."), null);
  const brine = targetBonusOf(BRINE.desc);
  assert.equal(bonusApplies(brine, target("Plant")), true);
  assert.equal(bonusApplies(brine, target("undead")), false);
  assert.equal(bonusApplies(brine, target("elemental", { slug: "water-elemental" })), true);
  assert.equal(bonusApplies(brine, target("elemental", { slug: "fire-elemental" })), false);
  assert.equal(bonusApplies(brine, { currentHp: 1, maxHp: 1 }), false);
  const sunder = targetBonusOf(SUNDER.desc);
  assert.deepEqual(["fiend", "celestial", "fey", "elemental", "beast", "humanoid", "undead"].map((type) => bonusApplies(sunder, target(type))), [true, true, true, true, false, false, false]);
});

const castAt = async (world, tool, args, faces) => {
  await freshTurn(world);
  world.diceLog();
  world.dice(...faces);
  const out = await world.invoke(tool, args);
  const log = world.diceLog();
  world.clearDice();
  assert.equal(out.ok, true, JSON.stringify(out).slice(0, 400));
  return { out: out.result ?? out, sides: damageSides(log) };
};

for (const [type, count] of [["fiend", 2], ["undead (shapechanger)", 2], ["beast", 1]]) {
  await test(`Added dice of the spell's own type: ${count}d8 radiant at a ${type}, one more a slot level up`, async () => {
    const { world, sheets: [cleric], enemies: [foe] } = await table([caster("cleric", "wis", ["Last Rebuke"], [], 9)], 1, { maxHp: 200, type });
    spellOf(world, "Last Rebuke", { ...REBUKE, higher_level: "The damage increases by 1d8 for each slot level above 1st." });
    const args = { characterId: cleric.id, targetEnemyId: foe.id, spell: "Last Rebuke" };
    assert.deepEqual((await castAt(world, "cast_at_enemy", { ...args, level: 1 }, [1, 4, 4, 4])).sides, new Array(count).fill(8));
    assert.equal(enemyOf(world, foe.id).currentHp, 200 - 4 * count);
    assert.deepEqual((await castAt(world, "cast_at_enemy", { ...args, level: 2 }, [1, 4, 4, 4])).sides, new Array(count + 1).fill(8));
  });
}

for (const [type, resist, dealt] of [["fiend", "", 25 + 9], ["fiend", "psychic", 25 + 4], ["beast", "", 25]]) {
  await test(`Added dice of another type on a spell attack: ${dealt} damage to a ${type}${resist ? ` resistant to ${resist}` : ""}`, async () => {
    const { world, sheets: [wizard], enemies: [foe] } = await table([caster("wizard", "int", ["Plane Sunder"], [], 9)], 1, { maxHp: 200, type, resist });
    spellOf(world, "Plane Sunder", SUNDER);
    const { sides } = await castAt(world, "pc_attack", { characterId: wizard.id, targetEnemyId: foe.id, spell: "Plane Sunder" }, [15, 5, 5, 5, 5, 5, 3, 3, 3]);
    assert.deepEqual(sides, [8, 8, 8, 8, 8, ...(type === "fiend" ? [6, 6, 6] : [])]);
    assert.equal(enemyOf(world, foe.id).currentHp, 200 - dealt);
  });
}

for (const [type, resist, dealt] of [["plant", "", 20], ["plant", "necrotic", 15], ["undead", "", 10]]) {
  await test(`Added dice of another type on a save spell: ${dealt} damage to ${type}${resist ? ` resistant to ${resist}` : ""}, none on a save`, async () => {
    const { world, sheets: [wizard], enemies: [foe] } = await table([caster("wizard", "int", ["Brine Edge"], [], 9)], 1, { maxHp: 200, type, resist });
    spellOf(world, "Brine Edge", BRINE);
    const args = { characterId: wizard.id, targetEnemyId: foe.id, spell: "Brine Edge" };
    assert.deepEqual((await castAt(world, "cast_at_enemy", args, [20])).sides, []);
    assert.equal(enemyOf(world, foe.id).currentHp, 200);
    assert.deepEqual((await castAt(world, "cast_at_enemy", args, [1, 5, 5, 5, 5])).sides, new Array(type === "plant" ? 4 : 2).fill(8));
    assert.equal(enemyOf(world, foe.id).currentHp, 200 - dealt);
    // The same creature caught alone by the area tool.
    assert.deepEqual((await castAt(world, "aoe_damage", { casterCharacterId: wizard.id, enemyIds: [foe.id], spell: "Brine Edge" }, [5, 5, 5, 5, 1])).sides.length, type === "plant" ? 4 : 2);
    assert.equal(enemyOf(world, foe.id).currentHp, 200 - 2 * dealt);
  });
}

// ---- Call Lightning in a storm ----

const { getClock, setClock } = await import("../src/lib/db/clock.ts");
const sky = (world, kind) => setClock(world.campaignId, { ...getClock(world.campaignId), weather: { sky: kind, temperature: "mild", wind: "calm", precipitation: 0 } });
const roof = (map, outdoors) => getDatabase().prepare("UPDATE battle_maps SET outdoors = ? WHERE id = ?").run(outdoors ? 1 : 0, map.id);

for (const [label, kind, outdoors, count] of [["a storm, outdoors", "storm", true, 4], ["a storm, under a roof", "storm", false, 3], ["rain, outdoors", "rain", true, 3]]) {
  await test(`Call Lightning cast in ${label}: ${count}d10, and a later bolt keeps it whatever the sky does`, async () => {
    const { layMap } = await import("./lib/enforce-spells.mjs");
    const { field } = await import("./lib/enforce-spell-kit.mjs");
    const { world, sheets: [druid], enemies: [foe] } = await table([caster("druid", "wis", ["Call Lightning"], [], 9)], 1, { maxHp: 300 });
    roof(await layMap(world, field(), { [druid.id]: { x: 1, y: 2 }, [foe.id]: { x: 6, y: 2 } }), outdoors);
    sky(world, kind);
    const area = { casterCharacterId: druid.id, spell: "Call Lightning", enemyIds: [foe.id] };
    const dice = (n) => new Array(n).fill(10);
    assert.deepEqual((await castAt(world, "aoe_damage", { ...area, level: 3 }, [5, 5, 5, 5, 5])).sides, dice(count));
    // The storm passes, or breaks: the casting stands as it was made.
    sky(world, kind === "storm" ? "clear" : "storm");
    assert.deepEqual((await castAt(world, "aoe_damage", area, [5, 5, 5, 5, 5])).sides, dice(count));
    assert.deepEqual((await castAt(world, "cast_at_enemy", { characterId: druid.id, targetEnemyId: foe.id, spell: "Call Lightning" }, [1, 5, 5, 5, 5])).sides, dice(count));
    assert.equal(world.sheet(druid.id).spellcasting.slots["3"].used, 1);
  });
}

await test("Call Lightning from a 4th level slot in a storm: 5d10", async () => {
  const { world, sheets: [druid], enemies: [foe] } = await table([caster("druid", "wis", ["Call Lightning"], [], 9)], 1, { maxHp: 300 });
  sky(world, "storm");
  assert.equal((await castAt(world, "aoe_damage", { casterCharacterId: druid.id, spell: "Call Lightning", enemyIds: [foe.id], level: 4 }, [5, 5, 5, 5, 5, 5])).sides.length, 5);
});

await test("The Hand's card for Call Lightning says what a storm adds", async () => {
  const { world, sheets: [druid] } = await table([caster("druid", "wis", ["Call Lightning"], [], 9)]);
  const card = deriveHand(world.sheet(druid.id), FRESH_TURN, {}).find((entry) => entry.name === "Call Lightning");
  assert.equal(card?.damage, "3d10");
  assert.ok(JSON.stringify(card).includes("+1d10 when cast outdoors in a storm."), JSON.stringify(card));
});

await test("An enemy's spell adds its dice against a party member of the kind it names, and Call Lightning's d10 in a storm", async () => {
  const known = (name, level) => ({ name, level });
  const block = { maxHp: 200, spells: ["Brine Edge", "Call Lightning"], spellcasting: { ability: "wis", dc: 15, attack: 7, casterLevel: 9, slots: { 3: 9 }, spells: [known("Brine Edge", 3), known("Call Lightning", 3)] } };
  const { world, sheets: [hero], enemies: [mage] } = await table([{ ...FIGHTER, name: "Aria" }], 1, block);
  spellOf(world, "Brine Edge", BRINE);
  const encounters = await import("../src/lib/db/encounters.ts");
  const castAtHero = async (spell, faces) => {
    const now = world.encounter();
    encounters.saveEncounter({ ...now, turnBudget: null, reactionsUsed: [], legendary: { ...now.legendary, acted: undefined, turns: undefined } });
    encounters.setEnemyConcentration(mage.id, null);
    world.patch(hero.id, { currentHp: world.sheet(hero.id).maxHp });
    world.diceLog();
    world.dice(...faces);
    const out = await world.invoke("cast_at_player", { characterId: hero.id, casterEnemyId: mage.id, spell });
    const log = world.diceLog();
    world.clearDice();
    assert.equal(out.ok, true, out.error);
    return { sides: damageSides(log), lost: world.sheet(hero.id).maxHp - world.sheet(hero.id).currentHp };
  };
  assert.deepEqual(await castAtHero("Brine Edge", [1, 2, 2, 3, 3]), { sides: [8, 8], lost: 4 });
  // It resists the added necrotic alone: 4 slashing and half of 6.
  const { setSheetSummon } = await import("../src/lib/db/sheets.ts");
  setSheetSummon(hero.id, { spell: "Awaken", casterId: hero.id, casterName: "Aria", form: "Awakened Shrub", creatureType: "plant", size: "Medium", cr: 0, attacks: [], attacksPerTurn: 1, resist: "necrotic", immune: "", vulnerable: "", conditionImmune: "", traits: "", concentration: false, castId: "" });
  assert.deepEqual(await castAtHero("Brine Edge", [1, 2, 2, 3, 3]), { sides: [8, 8, 8, 8], lost: 7 });
  sky(world, "clear");
  assert.equal((await castAtHero("Call Lightning", [1, 2, 2, 2, 2])).sides.length, 3);
  sky(world, "storm");
  assert.equal((await castAtHero("Call Lightning", [1, 2, 2, 2, 2])).sides.length, 4);
});

await test("The Hand's cards say what a foe below half takes, and which creatures take more dice", async () => {
  const { textKey } = await import("../src/lib/language/text-logic.ts");
  const fact = (data) => ({ school: "necromancy", castingTime: "1 action", range: "60 feet", higherLevel: "", concentration: false, ...data });
  const spells = { "Hollow Knell": fact(KNELL), "Last Rebuke": fact(REBUKE), "Plane Sunder": fact(SUNDER), "Brine Edge": fact(BRINE) };
  const { world, sheets: [wizard] } = await table([caster("wizard", "int", ["Last Rebuke", "Plane Sunder", "Brine Edge"], ["Hollow Knell"], 9)]);
  const hand = deriveHand(world.sheet(wizard.id), FRESH_TURN, { spells: Object.fromEntries(Object.entries(spells).map(([name, entry]) => [textKey(name), entry])) });
  for (const [name, dice, line] of [
    ["Hollow Knell", "2d8", "2d12 against a creature below half its hit points."],
    ["Last Rebuke", "1d8", "+1d8 radiant against: Fiend, Undead."],
    ["Plane Sunder", "5d8", "+3d6 psychic against a creature not native to this plane."],
    ["Brine Edge", "2d8", "+2d8 necrotic against: Plant, creatures made mostly of water."],
  ]) {
    const card = hand.find((entry) => entry.name === name);
    assert.equal(card?.damage, dice, name);
    assert.ok(JSON.stringify(card).includes(line), JSON.stringify(card));
  }
});

closeTables();
finish();
