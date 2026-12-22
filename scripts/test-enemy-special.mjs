// What a creature's special is worth on a turn the server plays for it
// (src/lib/dm/enemy-special-logic.ts): which of a block's lines are actions
// the turn may spend, the area each fills, and when one beats its attacks.
// Pure: no database and no dice.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const logic = await import("../src/lib/dm/enemy-special-logic.ts");
const { standInSpecials, printedTextOf, specialArea, specialReachFeet, breathConeFor, unplacedCatch, worthUsing, betterCatch, specialLine } = logic;

let failed = 0;
function test(name, run) {
  try {
    run();
  } catch (error) {
    failed += 1;
    console.error(`FAILED ${name}\n  ${error.stack ?? error}`);
  }
}

const breath = { name: "Fire Breath", recharge: 5, save: "dex", dc: 17, damage: "16d6", damageType: "fire", halfOnSave: true };

test("Only a limited action that forces a save is the turn's to spend: no aura, legendary action, bonus action, reaction or second save.", () => {
  const specials = [
    breath,
    { name: "Stench", save: "con", dc: 10, condition: "poisoned" },
    { name: "Wing Attack", legendaryCost: 2, save: "dex", dc: 19, damage: "2d6+6", perDay: 1 },
    { name: "Snap", bonusAction: true, recharge: 5, save: "dex", dc: 12, damage: "2d6" },
    { name: "Dread", partOf: "Fire Breath", save: "wis", dc: 15, condition: "frightened", recharge: 5 },
    { name: "Teleport", recharge: 4 },
    { name: "Wail", perDay: 1, save: "con", dc: 13, damage: "3d6" },
    { name: "Rebuke", perDay: 1, save: "wis", dc: 13, damage: "2d8" },
  ];
  const traits = ["Reaction: Rebuke (1/Day). When hit, the attacker must make a DC 13 Wisdom saving throw."];
  assert.deepEqual(standInSpecials({ specials, traits }).map((entry) => entry.name), ["Fire Breath", "Wail"]);
  // A block with no parsed list is read from its lines, as the Hand reads it.
  const lines = [
    "Cold Breath (Recharge 5-6): The wolf exhales a blast of freezing wind in a 15-foot cone. Each creature in that area must make a DC 12 Dexterity saving throw, taking 18 (4d8) cold damage on a failed save, or half as much damage on a successful one.",
    "Legendary action: Chill (Costs 2 Actions; Recharge 5-6). Each creature must make a DC 12 Constitution saving throw or take 7 (2d6) cold damage.",
    "Keen Hearing and Smell: The wolf has advantage on Wisdom (Perception) checks.",
  ];
  assert.deepEqual(standInSpecials({ traits: lines }).map((entry) => entry.name), ["Cold Breath"]);
});

test("The area is the one the block's words give: the line's own, its part of a shared entry, a burst counted in feet, and a breath's cone by size when the block gives none.", () => {
  const shared = {
    size: "Huge",
    fullTraits: [
      "Breath Weapons (Recharge 5-6): The dragon uses one of the following breath weapons. Fire Breath. The dragon exhales fire in a 60-foot line that is 5 feet wide. Each creature in that line must make a DC 18 Dexterity saving throw. Sleep Breath. The dragon exhales sleep gas in a 60-foot cone. Each creature in that area must succeed on a DC 18 Constitution saving throw or fall unconscious.",
    ],
    traits: [],
  };
  const fire = { ...breath, group: "Breath Weapons" };
  assert.match(printedTextOf(shared, fire), /^The dragon exhales fire in a 60-foot line/);
  assert.deepEqual(specialArea(shared, fire), { shape: "line", feet: 60, self: true });
  assert.deepEqual(specialArea(shared, { ...fire, name: "Sleep Breath" }), { shape: "cone", feet: 60, self: true });
  const wail = { name: "Wail", perDay: 1, save: "con", dc: 13, damage: "3d6" };
  assert.deepEqual(specialArea({ traits: ["Wail (1/Day): The banshee releases a mournful wail. All other creatures within 30 feet of her that can hear her must make a DC 13 Constitution saving throw."] }, wail), { shape: "sphere", feet: 30, self: true });
  // A workshop block's special carries numbers and no words.
  assert.deepEqual(specialArea({ size: "Large", traits: [] }, { ...breath, name: "Cinder Breath" }), { shape: "cone", feet: 30, self: true });
  assert.deepEqual([undefined, "Small", "Medium", "Large", "Huge", "Gargantuan"].map((size) => breathConeFor(size).feet), [15, 15, 15, 30, 60, 90]);
  // Half on a save is what makes it a blast, whatever it is called.
  assert.deepEqual(specialArea({ size: "Huge", traits: [] }, { ...breath, name: "Souffle de cendres" }), { shape: "cone", feet: 60, self: true });
  assert.equal(specialArea({ size: "Huge", traits: [] }, { name: "Venom Breath", recharge: 5, save: "con", dc: 13, damage: "4d6", damageType: "poison" }), null);
  const gaze = { name: "Hex Gaze", recharge: 6, save: "wis", dc: 12, condition: "frightened" };
  assert.equal(specialArea({ traits: [] }, gaze), null);
  assert.equal(specialReachFeet({ traits: [] }, gaze), 30);
  assert.equal(specialReachFeet({ traits: ["Hex Gaze (Recharge 6): The hag fixes her gaze on one creature she can see within 60 feet of her."] }, gaze), 60);
  assert.deepEqual([null, { shape: "cone", feet: 30, self: true }, { shape: "sphere", feet: 10, self: true }, { shape: "line", feet: 60, self: true }].map(unplacedCatch), [1, 3, 2, 2]);
});

test("Worth the turn: two more of the other side than of its own, or everyone standing, or a condition or dice that beat its attacks on the one it catches; never for as many of its own.", () => {
  const dice = { standing: 4, average: 56, routineAverage: 43, condition: false };
  const weak = { standing: 4, average: 7, routineAverage: 19, condition: false };
  assert.equal(worthUsing({ foes: 3, allies: 0, cost: 0 }, weak), true);
  assert.equal(worthUsing({ foes: 2, allies: 0, cost: 0 }, weak), true);
  assert.equal(worthUsing({ foes: 1, allies: 0, cost: 0 }, weak), false, "a weak cone on one of four");
  assert.equal(worthUsing({ foes: 1, allies: 0, cost: 0 }, dice), true, "dice worth more than its attacks");
  assert.equal(worthUsing({ foes: 1, allies: 0, cost: 0 }, { ...weak, standing: 1 }), true, "the last one standing");
  assert.equal(worthUsing({ foes: 1, allies: 0, cost: 0 }, { ...weak, average: 0, condition: true }), true, "a gaze that lays a condition");
  assert.equal(worthUsing({ foes: 0, allies: 0, cost: 0 }, dice), false);
  assert.equal(worthUsing({ foes: 1, allies: 1, cost: 0 }, dice), false, "one of its own for one of theirs");
  assert.equal(worthUsing({ foes: 2, allies: 2, cost: 0 }, dice), false);
  assert.equal(worthUsing({ foes: 3, allies: 1, cost: 0 }, weak), true);
});

test("Of two placements the one further ahead wins, then the one that spares its own side, then the nearer.", () => {
  assert.equal(betterCatch({ foes: 3, allies: 0, cost: 4 }, { foes: 2, allies: 0, cost: 0 }), true);
  assert.equal(betterCatch({ foes: 2, allies: 0, cost: 0 }, { foes: 3, allies: 1, cost: 0 }), true, "the same lead, without burning its own");
  assert.equal(betterCatch({ foes: 3, allies: 1, cost: 0 }, { foes: 1, allies: 0, cost: 0 }), true, "three for one of its own beats one alone");
  assert.equal(betterCatch({ foes: 2, allies: 0, cost: 0 }, { foes: 2, allies: 0, cost: 3 }), true);
  assert.equal(betterCatch({ foes: 2, allies: 0, cost: 3 }, { foes: 2, allies: 0, cost: 3 }), false);
});

test("The table's line says who used what, the save, and each creature's roll, damage and condition.", () => {
  const line = specialLine({
    name: "Ember Wyrm",
    ability: "Fire Breath",
    save: "dex",
    dc: 17,
    type: "fire",
    movedTo: "(4,5)",
    rows: [
      { target: "Scout", save: 9, success: false, damage: 48 },
      { target: "Brace", save: 19, success: true, damage: 24, damageApplied: 12 },
      { target: "Corin", autoFailed: "paralyzed", success: false, damage: 48, dying: "Corin is dying." },
      { target: "Dax", save: 4, success: false, damage: 0, conditionApplied: "frightened" },
    ],
  });
  assert.equal(line, "Ember Wyrm moves to (4,5) and uses Fire Breath (DEX save DC 17): Scout fails (9), 48 fire damage; Brace saves (19), 12 fire damage; Corin fails, 48 fire damage and falls; Dax fails (4), frightened.");
});

if (failed) {
  throw new Error(`test-enemy-special: ${failed} failed`);
}
console.log("test-enemy-special: ok");
