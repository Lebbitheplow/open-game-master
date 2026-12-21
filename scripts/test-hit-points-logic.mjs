// Rolled hit points (issue 1500; src/lib/bestiary/hit-points-logic.ts): which
// dice a stat block rolls for a creature entering a fight, and what a roll
// of them comes to. SRD 5.1, Monsters, Hit Points: "A monster's hit points
// are presented both as a die expression and as an average number."
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import { suite } from "./lib/enforce-harness.mjs";

register("./lib/register-alias.mjs", import.meta.url);

const { test, finish } = suite("test-hit-points-logic");

const { readHitDice, hitDiceText, hitDiceOf, hitPointsFromRoll } = await import("../src/lib/bestiary/hit-points-logic.ts");
const { parseMonster } = await import("../src/lib/bestiary/statblock.ts");
const { SRD_CREATURES } = await import("../src/lib/srd/srd-creatures.ts");
const { resolveMonster } = await import("../src/lib/bestiary/index.ts");

await test("a printed run of dice is read, and anything else is not", () => {
  assert.deepEqual(readHitDice("2d6"), { count: 2, sides: 6, bonus: 0 });
  assert.deepEqual(readHitDice("17d10+55"), { count: 17, sides: 10, bonus: 55 });
  assert.deepEqual(readHitDice("6d8 + 12"), { count: 6, sides: 8, bonus: 12 });
  assert.deepEqual(readHitDice("1D4-1"), { count: 1, sides: 4, bonus: -1 });
  for (const bad of ["", "7", "2d6+1d4", "d8", "0d8", "3d1", "2d6 fire", null, undefined, 12]) {
    assert.equal(readHitDice(bad), null, String(bad));
  }
  assert.equal(hitDiceText({ count: 1, sides: 4, bonus: -1 }), "1d4-1");
  assert.equal(hitDiceText({ count: 2, sides: 6, bonus: 0 }), "2d6");
});

await test("a block rolls the dice its book prints", () => {
  assert.deepEqual(hitDiceOf({ maxHp: 7, hitDice: "2d6", size: "Small" }), { count: 2, sides: 6, bonus: 0 });
});

await test("a block with no dice rolls its size's die with its Constitution on each", () => {
  // A goblin as the bundled table keeps it: Small, Constitution 10, 7 hit points.
  assert.deepEqual(hitDiceOf({ maxHp: 7, size: "Small", abilities: { con: 10 } }), { count: 2, sides: 6, bonus: 0 });
  // An ogre: Large, Constitution 16, 59 hit points is 7d10+21.
  assert.deepEqual(hitDiceOf({ maxHp: 59, size: "Large", abilities: { con: 16 } }), { count: 7, sides: 10, bonus: 21 });
  // No size is Medium and no scores a modifier of 0.
  assert.deepEqual(hitDiceOf({ maxHp: 22 }), { count: 5, sides: 8, bonus: 0 });
  // A die and its modifier never count for less than 1 hit point.
  assert.deepEqual(hitDiceOf({ maxHp: 3, size: "Tiny", abilities: { con: 1 } }), { count: 3, sides: 4, bonus: -15 });
});

await test("the dice's total is the creature's hit points where the block's are the dice's average", () => {
  const goblin = { maxHp: 7, hitDice: "2d6" };
  assert.equal(hitPointsFromRoll(goblin, 2), 2);
  assert.equal(hitPointsFromRoll(goblin, 12), 12);
  // 1d8 averages 4.5 and prints 4: a roll of 8 is 8 hit points.
  assert.equal(hitPointsFromRoll({ maxHp: 4, hitDice: "1d8" }, 8), 8);
});

await test("a block whose hit points are not its dice's average keeps them as the average", () => {
  // A variant made half again as tough keeps the base creature's dice.
  const tough = { maxHp: 11, hitDice: "2d6" };
  assert.equal(hitPointsFromRoll(tough, 7), 11);
  assert.equal(hitPointsFromRoll(tough, 2), 3);
  assert.equal(hitPointsFromRoll(tough, 12), 19);
});

await test("a creature has at least 1 hit point", () => {
  assert.equal(hitPointsFromRoll({ maxHp: 1, hitDice: "1d4-1" }, 0), 1);
  assert.equal(hitPointsFromRoll({ maxHp: 3, size: "Tiny", abilities: { con: 1 } }, -12), 1);
});

await test("a pack row's dice are kept on its block, and unreadable ones are left off", () => {
  const row = { name: "Goblin", armor_class: 15, hit_points: 7, hit_dice: "2d6", actions: [] };
  assert.equal(parseMonster(row, 0.25).hitDice, "2d6");
  assert.equal("hitDice" in parseMonster({ ...row, hit_dice: "see text" }, 0.25), false);
});

await test("every SRD pack row's dice are read, and average what the row prints", () => {
  const { rows } = JSON.parse(fs.readFileSync(new URL("./fixtures/srd-monster-rows.json", import.meta.url), "utf8"));
  assert.ok(rows.length > 0);
  for (const row of rows) {
    const dice = readHitDice(row.data.hit_dice);
    assert.ok(dice, `${row.slug}: ${row.data.hit_dice}`);
    const average = Math.floor((dice.count * (dice.sides + 1)) / 2 + dice.bonus);
    assert.equal(average, row.data.hit_points, row.slug);
  }
});

await test("the bundled SRD table keeps each creature's printed dice, and they reach its block", () => {
  // A server with no content pack fields these blocks. Worked out from size
  // and Constitution instead, all but two would come to the same dice (the
  // horned devil's corrected block and the reef shark's "4d8+1"); the table
  // keeps what the SRD prints, so the rule for a block with no dice is left
  // to monsters made by hand.
  for (const creature of SRD_CREATURES) {
    const dice = readHitDice(creature.hitDice);
    assert.ok(dice, `${creature.slug}: ${creature.hitDice}`);
    const block = { maxHp: creature.hp, hitDice: creature.hitDice, size: creature.size, abilities: creature.abilities };
    assert.deepEqual(hitDiceOf(block), dice, creature.slug);
    const average = (dice.count * (dice.sides + 1)) / 2 + dice.bonus;
    // A group of them still averages the block's own hit points.
    assert.ok(hitPointsFromRoll(block, Math.floor(average)) <= creature.hp, creature.slug);
    assert.ok(hitPointsFromRoll(block, Math.ceil(average)) >= creature.hp, creature.slug);
  }
  assert.equal(resolveMonster("goblin", {}).stats.hitDice, "2d6");
});

finish();
