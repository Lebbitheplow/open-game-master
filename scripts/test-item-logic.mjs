// Consumable knowledge for use_item: potion tiers, item matching.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { consumableEffect, findCarriedItem, itemUseProblem } = await import(
  "../src/lib/dm/item-logic.ts"
);

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

test("healing potion tiers", () => {
  assert.deepEqual(consumableEffect({ name: "Potion of Healing" }), { kind: "healing", expression: "2d4+2" });
  assert.deepEqual(consumableEffect({ name: "Potion of Greater Healing" }), { kind: "healing", expression: "4d4+4" });
  assert.deepEqual(consumableEffect({ name: "Potion of Superior Healing" }), { kind: "healing", expression: "8d4+8" });
  assert.deepEqual(consumableEffect({ name: "potion of supreme healing" }), { kind: "healing", expression: "10d4+20" });
  // A healing potion no row names heals as a plain Potion of Healing.
  assert.deepEqual(consumableEffect({ name: "Healing Draught", tags: ["consumable", "potion", "healing_potion"] }), { kind: "healing", expression: "2d4+2" });
});

test("non-healing consumables are generic", () => {
  assert.deepEqual(consumableEffect({ name: "Torch" }), { kind: "generic" });
  assert.deepEqual(consumableEffect({ name: "Potion of Invisibility" }), { kind: "generic" });
  assert.deepEqual(consumableEffect({ name: "Alchemist's Fire" }), { kind: "generic" });
});

const pack = [
  { name: "Potion of Healing", qty: 2 },
  { name: "Quiver of Arrows", qty: 20 },
  { name: "Crossbow bolts", qty: 10 },
  { name: "Rope", qty: 1 },
];

test("findCarriedItem takes the whole name, never words of it", () => {
  assert.equal(findCarriedItem(pack, "potion of healing").name, "Potion of Healing");
  assert.equal(findCarriedItem(pack, "healing potion"), null);
  assert.equal(findCarriedItem(pack, "Potion"), null);
  assert.equal(findCarriedItem(pack, "shield"), null);
});

test("a workshop item heals what its entry says, and is used up by it whatever its tags", () => {
  const bread = { name: "Baker's Bread", qty: 2, gear: { tags: ["food"], heals: "5" } };
  assert.deepEqual(consumableEffect(bread), { kind: "healing", expression: "5" });
  assert.equal(itemUseProblem(bread), null);
  // Filed as a magic item, it is still eaten: its heal says it is used up.
  const loaf = { name: "Blessed Loaf", qty: 1, gear: { magic: { requiresAttunement: false, effects: [] }, heals: "2d4" } };
  assert.equal(itemUseProblem(loaf), null);
  // Its own amount over the plain potion's, when its author tagged it a healing potion.
  assert.deepEqual(consumableEffect({ name: "Elderberry Tonic", gear: { tags: ["potion", "healing_potion"], heals: "1d4+1" } }), { kind: "healing", expression: "1d4+1" });
  // Unidentified, it is the party's description and heals by nothing they know.
  assert.deepEqual(consumableEffect({ ...bread, identified: false }), { kind: "generic" });
});

test("a workshop weapon, suit or magic item is kept, never used up", () => {
  const blade = { name: "Moonsilver Dagger", qty: 1, gear: { weapon: { name: "Moonsilver Dagger", category: "simple", kind: "melee", damage: "1d4 piercing" } } };
  assert.match(itemUseProblem(blade).error, /weapon/);
  const coat = { name: "Wyrmscale Coat", qty: 1, gear: { armor: { name: "Wyrmscale Coat", category: "medium", baseAc: 14, weightLb: 20 } } };
  assert.match(itemUseProblem(coat).error, /armor/);
  const charm = { name: "Lucky Thimble", qty: 1, gear: { magic: { requiresAttunement: false, effects: [] } } };
  assert.match(itemUseProblem(charm).error, /kept/);
  const ring = { name: "Ring of the Tide", qty: 1, gear: { magic: { requiresAttunement: true, effects: [] } } };
  assert.equal(itemUseProblem(ring).refused, "rules");
  assert.match(itemUseProblem({ ...ring, attuned: true }).error, /kept/);
  // A homebrew potion is still drunk: its tags say it is used up.
  assert.equal(itemUseProblem({ name: "Gloam Draught", qty: 1, gear: { tags: ["consumable", "potion"], magic: { requiresAttunement: false, effects: [] } } }), null);
});

test("a workshop magic item tagged only a potion or a scroll is used up, as a published one is", () => {
  // Every workshop magic item carries a magic block, which alone reads as kept.
  const magic = { requiresAttunement: false, effects: [] };
  assert.equal(itemUseProblem({ name: "Starlight Tonic", qty: 1, gear: { tags: ["potion"], magic } }), null, "a homebrew magic potion was kept rather than drunk");
  assert.equal(itemUseProblem({ name: "Scroll of Embers", qty: 1, gear: { tags: ["scroll"], scrollSpell: "Burning Hands", magic } }), null, "a homebrew magic scroll was kept rather than read");
  assert.equal(itemUseProblem({ name: "Mending Draught", qty: 1, gear: { tags: ["healing_potion"], magic } }), null);
  // A wand is still kept.
  assert.match(itemUseProblem({ name: "Wand of Sparks", qty: 1, gear: { tags: ["durable"], magic } }).error, /kept/);
});

console.log(`test-item-logic: ${passed} tests passed`);
