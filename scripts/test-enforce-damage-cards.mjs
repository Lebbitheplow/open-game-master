// Every damage roll the server makes is a dice card the table sees, named for
// who made it and whom it hit (src/lib/dm/roll-card.ts): the spells that
// strike at a turn's start or end, the zones on enemies and on characters, a
// retort, the costs a caster pays in their own hit points, a character's
// fall, and harm no character dealt to an object. A flat amount rolls no dice
// and has no card. test-enforce-roll-attacker.mjs covers the attacks.
import assert from "node:assert/strict";
import { suite } from "./lib/enforce-harness.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { caster, closeTables, enemyOf, FIGHTER, field, table } from "./lib/enforce-spell-kit.mjs";
import { enemySwing, nextTurn } from "./lib/enforce-spell-tail.mjs";
import { layMap } from "./lib/enforce-spells.mjs";
import { board, holdTurn, nextTurn as nextZoneTurn } from "./lib/enforce-zones.mjs";

const { test, finish } = suite("test-enforce-damage-cards");
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { sheetAttacker, wordedCard } = await import("../src/lib/dm/roll-card.ts");
const { featureParts, nameTarget } = await import("../src/lib/roll-parts.ts");

const snapshot = (world) => new Set(listRecentRolls(world.campaignId, 200).map((roll) => roll.id));
const cardsSince = (world, before) =>
  listRecentRolls(world.campaignId, 200).filter((roll) => !before.has(roll.id) && roll.kind === "damage");
const asSheet = (world, id) => ({ kind: "sheet", id, name: world.sheet(id).name });

// The one damage card stored since `before`, as the table sees it.
function expectCard(world, before, { attacker, detail, characterId, total }) {
  const cards = cardsSince(world, before);
  assert.equal(cards.length, 1, `expected one damage card, got ${JSON.stringify(cards.map((card) => card.detail))}`);
  const [card] = cards;
  assert.deepEqual(card.attacker, attacker);
  assert.equal(card.detail, detail);
  assert.equal(card.characterId, characterId);
  assert.equal(card.visibility, "public");
  if (total !== undefined) {
    assert.equal(card.total, total);
  }
}

// ---- at a turn's start or end ----

await test("Spirit Guardians: the damage on an enemy starting its turn in the aura is the cleric's card.", async () => {
  const { world, sheets: [priest], enemies: [goblin] } = await table([caster("cleric", "wis", ["Spirit Guardians"])]);
  await layMap(world, field(), { [priest.id]: { x: 1, y: 2 }, [goblin.id]: { x: 2, y: 2 } });
  const cast = await world.invoke("cast_buff", { characterId: priest.id, spell: "Spirit Guardians", level: 3 });
  assert.equal(cast.ok, true, cast.error);
  const before = snapshot(world);
  world.dice(1, 4, 4, 4);
  nextTurn(world);
  world.clearDice();
  expectCard(world, before, { attacker: asSheet(world, priest.id), detail: `Spirit Guardians vs ${goblin.displayName}`, characterId: priest.id, total: 12 });
});

await test("An enemy hurt at its turn's start saves to keep concentration as on any damage: rolled as an enemy save, recorded for the DM.", async () => {
  const { world, sheets: [priest], enemies: [goblin] } = await table([caster("cleric", "wis", ["Spirit Guardians"])]);
  await layMap(world, field(), { [priest.id]: { x: 1, y: 2 }, [goblin.id]: { x: 2, y: 2 } });
  const cast = await world.invoke("cast_buff", { characterId: priest.id, spell: "Spirit Guardians", level: 3 });
  assert.equal(cast.ok, true, cast.error);
  const { setEnemyConcentration } = await import("../src/lib/db/encounters.ts");
  setEnemyConcentration(goblin.id, "Hold Person");
  const before = snapshot(world);
  world.dice(1, 4, 4, 4, 20);
  nextTurn(world);
  world.clearDice();
  const save = listRecentRolls(world.campaignId, 200).find((roll) => !before.has(roll.id) && roll.kind === "saving_throw" && roll.detail.includes("concentration"));
  assert.ok(save, "the concentration save left no record");
  assert.equal(save.detail, `${goblin.displayName}: concentration on Hold Person (CON save)`);
  assert.equal(save.visibility, "dm");
  assert.equal(enemyOf(world, goblin.id).concentration, "Hold Person", "a 20 kept the concentration");
});

await test("Phantasmal Killer: the damage at the end of the target's turn is the caster's card.", async () => {
  const { world, sheets: [wizard], enemies: [goblin] } = await table([caster("wizard", "int", ["Phantasmal Killer"])]);
  world.dice(1);
  await world.invoke("cast_at_enemy", { characterId: wizard.id, targetEnemyId: goblin.id, spell: "Phantasmal Killer", saveAbility: "wis", level: 4 });
  world.clearDice();
  nextTurn(world);
  const before = snapshot(world);
  world.dice(1, 5, 5, 5, 5);
  nextTurn(world);
  world.clearDice();
  expectCard(world, before, { attacker: asSheet(world, wizard.id), detail: `Phantasmal Killer vs ${goblin.displayName}`, characterId: wizard.id, total: 20 });
});

await test("Acid Arrow: the second burn at the end of the target's next turn is the caster's card.", async () => {
  const { world, sheets: [wizard], enemies: [goblin] } = await table([caster("wizard", "int", ["Acid Arrow"])]);
  world.dice(15, 1, 1, 1, 1);
  const out = await world.invoke("pc_attack", { characterId: wizard.id, targetEnemyId: goblin.id, spell: "Acid Arrow", level: 2 });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  nextTurn(world);
  const before = snapshot(world);
  world.dice(2, 2);
  nextTurn(world);
  world.clearDice();
  expectCard(world, before, { attacker: asSheet(world, wizard.id), detail: `Acid Arrow (second burn) vs ${goblin.displayName}`, characterId: wizard.id, total: 4 });
  assert.equal(enemyOf(world, goblin.id).maxHp - enemyOf(world, goblin.id).currentHp, 8);
});

// ---- zones ----

await test("Moonbeam: the damage on an enemy starting its turn in the beam is the druid's card.", async () => {
  const { world, sheets: [druid, fighter], enemies: [goblin] } = await board([caster("druid", "wis", ["Moonbeam"]), FIGHTER], { 0: { x: 2, y: 4 }, 1: { x: 4, y: 8 }, e0: { x: 14, y: 4 } });
  const cast = await world.invoke("use_spell_slot", { characterId: druid.id, spell: "Moonbeam", level: 2, atX: 14, atY: 4 });
  assert.equal(cast.ok, true, cast.error);
  holdTurn(world, fighter.id);
  const before = snapshot(world);
  world.dice(1, 5, 5);
  nextZoneTurn(world);
  world.clearDice();
  expectCard(world, before, { attacker: asSheet(world, druid.id), detail: `Moonbeam vs ${goblin.displayName}`, characterId: druid.id, total: 10 });
});

await test("Wall of Fire: the damage on a character ending their turn by the wall is the caster's card, about that character.", async () => {
  const { world, sheets: [wizard, fighter] } = await board([caster("wizard", "int", ["Wall of Fire"]), FIGHTER], [{ x: 4, y: 4 }, { x: 13, y: 4 }]);
  const cast = await world.invoke("use_spell_slot", { characterId: wizard.id, spell: "Wall of Fire", level: 4, atX: 12, atY: 0, towardX: 12, towardY: 8 });
  assert.equal(cast.ok, true, cast.error);
  holdTurn(world, fighter.id);
  const before = snapshot(world);
  world.dice(1, 1, 1, 1, 1);
  nextZoneTurn(world);
  world.clearDice();
  expectCard(world, before, { attacker: asSheet(world, wizard.id), detail: `Wall of Fire vs ${world.sheet(fighter.id).name}`, characterId: fighter.id, total: 5 });
});

// ---- a retort ----

await test("Fire Shield: the burn on a creature that hits the holder is the holder's card.", async () => {
  const { world, sheets: [wizard], enemies: [goblin] } = await table([caster("wizard", "int", ["Fire Shield"])]);
  const cast = await world.invoke("cast_buff", { characterId: wizard.id, spell: "Fire Shield", variant: "fire shield (cold)", level: 4 });
  assert.equal(cast.ok, true, cast.error);
  const before = snapshot(world);
  world.dice(19, 3, 4, 4);
  await enemySwing(world, goblin.id, wizard.id);
  world.clearDice();
  const burn = cardsSince(world, before).filter((card) => card.detail.startsWith("Fire Shield"));
  assert.equal(burn.length, 1);
  assert.deepEqual(burn[0].attacker, asSheet(world, wizard.id));
  assert.equal(burn[0].detail, `Fire Shield vs ${goblin.displayName}`);
  assert.equal(burn[0].total, 8);
});

await test("Bestow Curse: the extra necrotic when the curser's spell harms the creature is the curser's card.", async () => {
  const { world, sheets: [cleric], enemies: [goblin] } = await table([caster("cleric", "wis", ["Bestow Curse"], ["Sacred Flame"])]);
  world.dice(1);
  const cursed = await world.invoke("cast_at_enemy", { characterId: cleric.id, targetEnemyId: goblin.id, spell: "Bestow Curse", condition: "necrotic", saveAbility: "wis", level: 3 });
  world.clearDice();
  assert.equal(cursed.ok, true, cursed.error);
  const { freshTurn } = await import("./lib/enforce-spells.mjs");
  await freshTurn(world);
  const before = snapshot(world);
  // Its DEX save, Sacred Flame's 2d8 at 9th level, the curse's 1d8.
  world.dice(1, 5, 5, 3);
  const out = await world.invoke("cast_at_enemy", { characterId: cleric.id, targetEnemyId: goblin.id, spell: "Sacred Flame", saveAbility: "dex" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  const burn = cardsSince(world, before).filter((card) => card.detail.startsWith("Bestow Curse"));
  assert.equal(burn.length, 1, "no Bestow Curse card");
  assert.deepEqual(burn[0].attacker, asSheet(world, cleric.id));
  assert.equal(burn[0].detail, `Bestow Curse vs ${goblin.displayName}`);
  assert.equal(burn[0].total, 3);
});

// At a live table of 2026-12-12 a Sacred Flame the target saved against still
// showed a damage card of 6 beside "takes no damage".
await test("A save that stops all of a spell's damage throws no damage dice: no card for a Sacred Flame the target saved against, one for the failure.", async () => {
  const { world, sheets: [cleric], enemies: [goblin] } = await table([caster("cleric", "wis", [], ["Sacred Flame"])]);
  const { freshTurn } = await import("./lib/enforce-spells.mjs");
  let before = snapshot(world);
  // Its DEX save alone: a natural 20 saves.
  world.dice(20);
  const saved = await world.invoke("cast_at_enemy", { characterId: cleric.id, targetEnemyId: goblin.id, spell: "Sacred Flame", saveAbility: "dex" });
  assert.equal(world.clearDice(), 0, "the save was not rolled");
  assert.equal(saved.ok, true, saved.error);
  assert.deepEqual([saved.result.saved, saved.result.damage], [true, 0]);
  assert.deepEqual(cardsSince(world, before), [], "a damage card for dice that landed on nobody");
  await freshTurn(world);
  before = snapshot(world);
  // The save failed on a 1, then Sacred Flame's 2d8 at 9th level.
  world.dice(1, 5, 5);
  const failed = await world.invoke("cast_at_enemy", { characterId: cleric.id, targetEnemyId: goblin.id, spell: "Sacred Flame", saveAbility: "dex" });
  assert.equal(world.clearDice(), 0, "the damage was not rolled");
  assert.equal(failed.ok, true, failed.error);
  assert.deepEqual([failed.result.saved, failed.result.damage], [false, 10]);
  assert.equal(cardsSince(world, before).length, 1);
});

// ---- costs paid in the caster's own hit points ----

await test("Overchannel's second use: the necrotic it costs is the wizard's own roll.", async () => {
  const { world, sheets: [wizard], enemies: [goblin] } = await table([caster("wizard", "int", ["Fireball"], [], 14)]);
  world.patch(wizard.id, { features: [...world.sheet(wizard.id).features, { name: "Overchannel", source: "test" }] });
  world.dice(1);
  await world.invoke("aoe_damage", { casterCharacterId: wizard.id, spell: "Fireball", enemyIds: [goblin.id], saveAbility: "dex", dc: 15, level: 3, overchannel: true });
  world.clearDice();
  const { freshTurn } = await import("./lib/enforce-spells.mjs");
  await freshTurn(world);
  const before = snapshot(world);
  world.dice(1, ...new Array(6).fill(1));
  await world.invoke("aoe_damage", { casterCharacterId: wizard.id, spell: "Fireball", enemyIds: [goblin.id], saveAbility: "dex", dc: 15, level: 3, overchannel: true });
  world.clearDice();
  const cost = cardsSince(world, before).find((card) => card.detail === "Overchannel");
  assert.ok(cost, "no Overchannel card");
  assert.deepEqual(cost.attacker, { kind: "sheet", id: wizard.id, name: world.sheet(wizard.id).name });
  assert.equal(cost.characterId, wizard.id);
  assert.equal(cost.total, 6);
});

await test("Contact Other Plane: the psychic backlash of a failed save is the caster's own roll.", async () => {
  const world = await openWorld();
  const wizard = world.addHero(caster("wizard", "int", ["Contact Other Plane"], [], 9));
  const before = snapshot(world);
  world.dice(1, 1, 1, 1, 1, 1, 1);
  const cast = await world.invoke("use_spell_slot", { characterId: wizard.id, spell: "Contact Other Plane", level: 5 });
  world.clearDice();
  assert.equal(cast.ok, true, cast.error);
  expectCard(world, before, { attacker: { kind: "sheet", id: wizard.id, name: world.sheet(wizard.id).name }, detail: "Contact Other Plane", characterId: wizard.id, total: 6 });
  world.close();
});

// ---- hazards and objects ----
// A roll nobody at the table made names its source (issue 915, ruling 2): the
// source is its attacker, a "hazard" with no id and a field that says what it
// is, and the character it lands on is its target. Named in front of the
// card, the source is not said again in the detail.

await test("A character's fall is the fall's roll, and names who fell as its target, as an enemy's fall does.", async () => {
  const { world, sheets: [fighter] } = await table([{ ...FIGHTER, name: "Aria" }]);
  const before = snapshot(world);
  world.dice(2, 2, 2);
  const out = await world.invoke("apply_hazard", { type: "falling", characterIds: [fighter.id], feet: 30 });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  expectCard(world, before, { attacker: { kind: "hazard", id: null, name: "the fall", hazard: "fall" }, detail: "30 ft, 3d6 bludgeoning on Aria", characterId: fighter.id, total: 6 });
});

await test("A potion of poison's damage is the potion's roll, with the drinker as its target.", async () => {
  const { world, sheets: [fighter] } = await table([{ ...FIGHTER, name: "Aria", equipment: [...FIGHTER.equipment, { name: "Potion of Poison", qty: 1 }] }]);
  const before = snapshot(world);
  world.dice(2, 2, 2, 20);
  const out = await world.invoke("use_item", { characterId: fighter.id, item: "Potion of Poison" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  expectCard(world, before, { attacker: { kind: "hazard", id: null, name: "Potion of Poison", hazard: "item" }, detail: "3d6 poison on Aria", characterId: fighter.id, total: 6 });
});

await test("Dice of harm no character dealt to an object are the GM's roll, and name the object.", async () => {
  const { world } = await table([FIGHTER]);
  const before = snapshot(world);
  world.dice(3, 3);
  const out = await world.invoke("damage_object", { name: "the oak door", material: "wood", size: "medium", damage: "2d6", damageType: "fire" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  expectCard(world, before, { attacker: { kind: "hazard", id: null, name: "the GM", hazard: "gm" }, detail: "2d6 fire on the oak door", characterId: null, total: 6 });
});

// ---- the rest of the server's dice ----

const newRolls = (world, before) => listRecentRolls(world.campaignId, 200).filter((roll) => !before.has(roll.id));

await test("An enemy's initiative is a roll the DM alone sees, as its saves are.", async () => {
  const { world, enemies: [goblin] } = await table([FIGHTER]);
  const roll = listRecentRolls(world.campaignId, 200).find((entry) => entry.kind === "initiative" && entry.detail === `${goblin.displayName}: initiative`);
  assert.ok(roll, "the enemy's initiative left no record");
  assert.equal(roll.visibility, "dm");
  assert.equal(roll.characterId, null);
});

await test("Prismatic Spray: the d8 that picks each creature's ray is a card the table sees.", async () => {
  const { world, sheets: [wizard, fighter], enemies: [goblin] } = await table([caster("wizard", "int", ["Prismatic Spray"], [], 13), { ...FIGHTER, name: "Bren" }]);
  const before = snapshot(world);
  world.dice(1, 1, ...new Array(10).fill(2), 1, 1, ...new Array(10).fill(2));
  const out = await world.invoke("aoe_damage", { casterCharacterId: wizard.id, spell: "Prismatic Spray", enemyIds: [goblin.id], characterIds: [fighter.id], saveAbility: "dex", dc: 17, level: 7 });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  const rays = newRolls(world, before).filter((roll) => roll.detail.startsWith("Prismatic Spray: the ray"));
  assert.deepEqual(rays.map((roll) => [roll.detail, roll.total, roll.visibility]), [
    [`Prismatic Spray: the ray that strikes ${goblin.displayName}`, 1, "public"],
    ["Prismatic Spray: the ray that strikes Bren", 1, "public"],
  ]);
});

await test("Treasure's gold, a potion's duration and False Life's temporary hit points are cards.", async () => {
  const { world, sheets: [wizard] } = await table([{ ...caster("wizard", "int", ["False Life"]), equipment: [{ name: "Potion of Growth", qty: 1 }] }]);
  let before = snapshot(world);
  const gold = await world.invoke("roll_treasure", { cr: 1, characterIds: [wizard.id] });
  assert.equal(gold.ok, true, gold.error);
  assert.ok(newRolls(world, before).some((roll) => roll.detail.startsWith("Treasure: gold") && roll.visibility === "public"), "no gold card");
  before = snapshot(world);
  world.dice(3);
  const drunk = await world.invoke("use_item", { characterId: wizard.id, item: "Potion of Growth" });
  world.clearDice();
  assert.equal(drunk.ok, true, drunk.error);
  const hours = newRolls(world, before).find((roll) => roll.detail === "Potion of Growth: hours it lasts");
  assert.ok(hours, "no duration card");
  assert.equal(hours.total, 3);
  before = snapshot(world);
  const cast = await world.invoke("cast_buff", { characterId: wizard.id, spell: "False Life", level: 1 });
  assert.equal(cast.ok, true, cast.error);
  const temp = newRolls(world, before).find((roll) => roll.detail === "False Life: temporary hit points");
  assert.ok(temp, "no temporary hit point card");
  assert.equal(temp.characterId, wizard.id);
});

await test("Treasure's gold card names the sum that is paid: a hoard's multiplier, and none on one foe's pocket, which is a tenth of it.", async () => {
  const { world, sheets: [wizard] } = await table([caster("wizard", "int", [])]);
  const goldCard = (before) => newRolls(world, before).find((roll) => roll.detail.startsWith("Treasure: gold"));
  const purse = () => world.sheet(wizard.id).gold;
  let before = snapshot(world);
  let held = purse();
  world.dice(6, 5, 4, 3);
  const hoard = await world.invoke("roll_treasure", { cr: 1, characterIds: [wizard.id], reason: "the chest" });
  world.clearDice();
  assert.equal(hoard.ok, true, hoard.error);
  assert.equal(goldCard(before).detail, "Treasure: gold (4d6 × 10)");
  assert.equal(purse() - held, 180);
  before = snapshot(world);
  held = purse();
  world.dice(6, 5, 4, 3);
  const pocket = await world.invoke("roll_treasure", { cr: 1, characterIds: [wizard.id], reason: "the pilgrim's purse", individual: true });
  world.clearDice();
  assert.equal(pocket.ok, true, pocket.error);
  const card = goldCard(before);
  assert.equal(card.detail, "Treasure: gold (4d6)");
  assert.equal(card.total, 18);
  assert.equal(purse() - held, 18, "the card's total is the gold paid");
  // A pocket is coin, at any CR: the hoard's magic items are not suggested.
  world.dice(3, 3, 3);
  const purse5 = await world.invoke("roll_treasure", { cr: 5, characterIds: [wizard.id], reason: "the captain's purse", individual: true });
  world.clearDice();
  assert.equal(purse5.ok, true, purse5.error);
  assert.equal(purse5.result.suggestedMagicItems, 0);
  assert.doesNotMatch(purse5.result.note, /magic item/);
  world.dice(3, 3, 3);
  const hoard5 = await world.invoke("roll_treasure", { cr: 5, characterIds: [wizard.id], reason: "the captain's chest" });
  world.clearDice();
  assert.equal(hoard5.result.suggestedMagicItems, 1, "a hoard still suggests its items");
});

await test("Mirror Image: the d20 that decides whether a duplicate is struck is a card about the caster.", async () => {
  const { world, sheets: [wizard], enemies: [goblin] } = await table([caster("wizard", "int", ["Mirror Image"])]);
  const cast = await world.invoke("cast_buff", { characterId: wizard.id, spell: "Mirror Image", level: 2 });
  assert.equal(cast.ok, true, cast.error);
  const before = snapshot(world);
  world.dice(19, 15, 3);
  await enemySwing(world, goblin.id, wizard.id);
  world.clearDice();
  const decoy = newRolls(world, before).find((roll) => roll.detail.startsWith("Mirror Image"));
  assert.ok(decoy, "no Mirror Image card");
  assert.equal(decoy.characterId, wizard.id);
  assert.equal(decoy.visibility, "public");
});

await test("A flat amount rolls no dice and stores no card; dice always do.", async () => {
  const { world, sheets: [fighter] } = await table([FIGHTER]);
  const before = snapshot(world);
  const aura = featureParts("Aura of Conquest", nameTarget("enemy", "Goblin"));
  assert.equal(wordedCard(world.campaign(), null, fighter.id, "damage", aura, "5", sheetAttacker(fighter)).total, 5);
  assert.equal(cardsSince(world, before).length, 0, "a flat 5 was carded");
  world.dice(3);
  wordedCard(world.campaign(), null, fighter.id, "damage", aura, "1d4", sheetAttacker(fighter));
  world.clearDice();
  assert.equal(cardsSince(world, before).length, 1);
});

closeTables();
finish();
