// The pure halves of growing items and enhancements
// (src/lib/homebrew/item-growth.ts, enhancement-data.ts, craft-cost.ts):
// what feeds a counter, where its stages fall, what a reached stage folds
// into the snapshot, what an enhancement fits and why it is refused.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { checkItemGrowth, growthFrom, grow, stageOf, formAt, grownGear, growthView } = await import("../src/lib/homebrew/item-growth.ts");
const { normalizeEffects } = await import("../src/lib/homebrew/item-data.ts");
const { enhancementFits, enhanceProblem, enhancedSnapshot, enhanceSlotsOf, normalizeEnhancementData } = await import("../src/lib/homebrew/enhancement-data.ts");
const { checkCraftCost, describeCraftCost, craftDays } = await import("../src/lib/homebrew/craft-cost.ts");
const { mergeWeaponRiders } = await import("../src/lib/srd/magic-gear.ts");

const checked = checkItemGrowth(
  {
    counter: "victories",
    feeds: [
      { on: "slay", amount: 2, creatureType: "dragon", minSize: "large" },
      { on: "slay", amount: 1 },
      { on: "charge", amount: 3 },
      { on: "nonsense", amount: 9 },
    ],
    stages: [
      { at: 10, name: "Wyrmbane", rarity: "rare", looks: "magic-staff", weaponRiders: { bonus: 2 } },
      { at: 3, effects: [{ kind: "save_bonus", amount: 1 }], weaponRiders: { bonus: 1, extra: [{ dice: "1d6", type: "fire" }] }, charges: 4 },
      { at: 3, name: "a duplicate threshold is dropped" },
    ],
  },
  normalizeEffects,
);
assert.ok("growth" in checked && checked.growth);
const growth = checked.growth;
assert.deepEqual(growth.stages.map((stage) => stage.at), [3, 10], "stages sort by threshold and a repeated one is dropped");
assert.equal(growth.feeds.length, 3, "an unknown feed is dropped");

// What feeds it.
assert.equal(growthFrom(growth, { on: "slay", creatureType: "Dragon", size: "Huge" }), 3, "a large dragon feeds both slaying rows");
assert.equal(growthFrom(growth, { on: "slay", creatureType: "dragon", size: "Medium" }), 1, "a small dragon misses the size");
assert.equal(growthFrom(growth, { on: "slay", creatureType: "humanoid (any race)", size: "Medium" }), 1);
assert.equal(growthFrom(growth, { on: "charge", spent: 2 }), 6);
assert.equal(growthFrom(growth, { on: "rest" }), 0, "a rest feeds nothing that does not name it");

// Stages and the form.
assert.equal(stageOf(growth, 2), 0);
assert.equal(stageOf(growth, 3), 1);
assert.equal(stageOf(growth, 99), 2);
assert.deepEqual(grow(growth, 2, 1), { count: 3, from: 0, to: 1 });
assert.deepEqual(formAt(growth, 2), { name: "Wyrmbane", rarity: "rare", looks: "magic-staff" });
assert.deepEqual(growthView(growth, 4), { counter: "victories", count: 4, stage: 1, stages: 2, next: 10, nextName: "Wyrmbane" });

// A reached stage folds into the snapshot; an unreached one does not.
const base = { weapon: { name: "Fang", base: "Longsword", category: "martial", kind: "melee", damage: "1d8 slashing" }, magic: { requiresAttunement: true, effects: [{ kind: "resistance", types: ["cold"] }] } };
const atZero = grownGear(base, growth, 0, true);
assert.equal(atZero.def, undefined, "a stage not reached added riders");
assert.equal(atZero.growth.stage, 0);
const atOne = grownGear(base, growth, 3, true);
assert.equal(atOne.def.weapon.bonus, 1);
assert.deepEqual(atOne.def.weapon.extra, [{ dice: "1d6", type: "fire" }]);
assert.equal(atOne.def.charges.max, 4);
assert.deepEqual(atOne.def.base, { kind: "weapon", name: "Longsword" });
assert.equal(atOne.magic.effects.length, 2, "the stage's effect joins the item's own");
const atTwo = grownGear(base, growth, 10, true);
assert.equal(atTwo.def.weapon.bonus, 2, "the greater bonus of the stages holds");
assert.deepEqual(atTwo.def.weapon.extra, [{ dice: "1d6", type: "fire" }], "the dice of an earlier stage stay");
assert.equal(atTwo.looks, "magic-staff");

// Refusals.
const unnamed = checkItemGrowth({ counter: "", stages: [{ at: 1 }] }, normalizeEffects);
assert.match(unnamed.error, /names what it counts/);
const many = checkItemGrowth({ counter: "x", stages: [1, 2, 3, 4, 5, 6, 7].map((at) => ({ at })) }, normalizeEffects);
assert.match(many.error, /6 stages at most/);
assert.deepEqual(checkItemGrowth({ counter: "x", stages: [] }, normalizeEffects), { growth: null }, "an item with no stages does not grow");

// Riders.
assert.deepEqual(mergeWeaponRiders({ bonus: 2, extra: [{ dice: "1d4", type: "cold" }] }, { bonus: 1, extra: [{ dice: "1d6", type: "fire" }] }), { bonus: 2, extra: [{ dice: "1d4", type: "cold" }, { dice: "1d6", type: "fire" }] }, "a lesser bonus never lowers a greater one");

// Enhancements.
const rune = normalizeEnhancementData({ noun: "rune", appliesTo: ["shield", "armor", "nonsense"], effects: [{ kind: "ac_bonus", amount: 1 }, { kind: "set_ability", ability: "str", score: 19 }], craft: { gp: 100, days: 5, tool: "Smith's Tools", minLevel: 3 } }, normalizeEffects);
assert.ok("data" in rune);
assert.deepEqual(rune.data.appliesTo, ["shield", "armor"]);
assert.deepEqual(rune.data.effects, [{ kind: "ac_bonus", amount: 1 }], "a score set outright is no enhancement's to give");
const def = { noun: "rune", appliesTo: rune.data.appliesTo, effects: rune.data.effects, actions: [] };
assert.equal(enhancementFits(def, { name: "Shield" }), true);
assert.equal(enhancementFits(def, { name: "Chain Mail" }), true);
assert.equal(enhancementFits(def, { name: "Longsword" }), false);
assert.equal(enhancementFits({ appliesTo: ["melee"] }, { name: "Longbow" }), false);
assert.equal(enhancementFits({ appliesTo: ["ranged"] }, { name: "Longbow" }), true);
assert.equal(enhancementFits({ appliesTo: ["any"] }, { name: "Rope, hempen (50 feet)" }), true);
assert.match(enhanceProblem("Ward Rune", def, { name: "Longsword" }), /goes on a shield or a suit of armour, and Longsword is not one/);
assert.match(enhanceProblem("Ward Rune", def, { name: "Shield", enhancements: [{ id: "a", name: "Ward Rune" }] }), /already bears Ward Rune/);
assert.match(enhanceProblem("Iron Rune", def, { name: "Shield", enhancements: [{ id: "a", name: "Ward Rune" }] }), /holds one at most/);
assert.equal(enhanceProblem("Iron Rune", def, { name: "Shield", gear: { enhanceSlots: 2 }, enhancements: [{ id: "a", name: "Ward Rune" }] }), null, "an entry that holds two takes a second");
assert.equal(enhanceSlotsOf({ name: "Shield" }), 1);
const body = normalizeEnhancementData({ noun: "tattoo", appliesTo: ["melee", "body"], weaponRiders: { bonus: 1 } }, normalizeEffects);
assert.deepEqual(body.data.appliesTo, ["body"], "the body stands alone");
assert.equal(body.data.weaponRiders, undefined, "a body enhancement has no weapon to ride");
assert.match(normalizeEnhancementData({ appliesTo: [] }, normalizeEffects).error, /Pick what it can be laid on/);
const snapshot = enhancedSnapshot([
  { name: "A", def: { ...def, weaponRiders: { extra: [{ dice: "1d4", type: "fire" }] } } },
  { name: "B", def: { ...def, effects: [{ kind: "save_bonus", amount: 1 }] } },
]);
assert.deepEqual(snapshot.names, ["A", "B"]);
assert.equal(snapshot.effects.length, 2);
assert.equal(enhancedSnapshot([]), null);

// What making something asks.
assert.deepEqual(checkCraftCost({ gp: "250", days: 10.4, tool: "Smith's Tools", minLevel: 1, materials: "" }), { gp: 250, days: 10, tool: "Smith's Tools" }, "level 1 is no requirement");
assert.equal(checkCraftCost({}), null);
assert.equal(describeCraftCost({ gp: 250, days: 10, tool: "Smith's Tools", minLevel: 5, materials: "a drake's heartstone" }), "250 gp, 10 days with Smith's Tools, from level 5; a drake's heartstone");
assert.equal(craftDays({ gp: 5 }), 1);

console.log("test-item-growth: ok");
