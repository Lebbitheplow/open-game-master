// What a spell's material takes is said where the spell is picked, and a cast
// refused for want of it says how to come by it (arc run acts I to III,
// finding 24): Bren the ranger learned Goodberry at 2nd level, was told a
// session later "a ranger needs a component pouch ... Add one to the sheet",
// and no player can add a line to a sheet.
//
// SRD 5.1, Adventuring Gear: a component pouch costs 25 gp. The ranger's text
// names no spellcasting focus, so the pouch is the only thing that serves
// (22663a218, kept as it is).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-component-pouch");
const world = await openWorld({ gameSettings: { worldSimulation: false } });
const { missingMaterials, POUCH_GP } = await import("../src/lib/dm/cast-materials.ts");
const { bundledSpellFacts } = await import("../src/lib/srd/spell-facts.ts");

const bren = world.addHero({
  name: "Bren", class: "ranger", level: 2, abilities: { wis: 14 },
  spellcasting: { ability: "wis", slots: { 1: { max: 2, used: 0 } }, prepared: [], known: ["Goodberry", "Cure Wounds"], cantrips: [] },
});
const carry = (equipment) => world.patch(bren.id, { equipment });
const cast = () => world.invoke("use_spell_slot", { characterId: bren.id, spell: "Goodberry", level: 1 });

await test("a ranger with no pouch is refused Goodberry, told its price and where one is sold, and keeps the slot", async () => {
  carry([{ name: "Longbow", qty: 1 }]);
  const refused = await cast();
  assert.equal(refused.refused, "rules", JSON.stringify(refused));
  assert.match(refused.error, /a ranger needs a component pouch/);
  assert.match(refused.error, /A component pouch costs 25 gp, where adventuring gear is sold, in a shop or a town\. Nothing was spent\.$/);
  assert.doesNotMatch(refused.error, /Add one to the sheet/);
  assert.equal(world.sheet(bren.id).spellcasting.slots["1"].used, 0);
});

await test("where nothing is sold, the refusal names the place and says it waits", async () => {
  const moved = await world.invoke("move_party", { name: "Sunken Vault", scene: "dungeon", visionClear: false });
  assert.equal(moved.ok, true, moved.error);
  const refused = await cast();
  assert.match(refused.error, /costs 25 gp, and nobody sells one at Sunken Vault: it waits for the next shop or town\./);
});

await test("with the pouch the berries come, in the vault as anywhere", async () => {
  carry([{ name: "Longbow", qty: 1 }, { name: "Component pouch", qty: 1 }]);
  const made = await cast();
  assert.equal(made.ok, true, made.error);
});

await test("the picking screens are told the same: the pouch for Goodberry, nothing for Cure Wounds", () => {
  const ranger = { name: "Bren", class: "ranger", classes: [{ id: "ranger", subclass: "", level: 2 }], equipment: [{ name: "Longbow", qty: 1 }] };
  assert.equal(POUCH_GP, 25);
  assert.deepEqual(missingMaterials(ranger, bundledSpellFacts("Goodberry")), [{ kind: "focus", other: null, gp: 25 }]);
  assert.deepEqual(missingMaterials(ranger, bundledSpellFacts("Cure Wounds")), []);
  assert.deepEqual(missingMaterials({ ...ranger, equipment: [{ name: "Component pouch", qty: 1 }] }, bundledSpellFacts("Goodberry")), []);
  const wizard = { name: "Muriella", class: "wizard", classes: [{ id: "wizard", subclass: "", level: 5 }], equipment: [] };
  assert.deepEqual(missingMaterials(wizard, bundledSpellFacts("Fireball")), [{ kind: "focus", other: "an arcane focus", gp: 25 }]);
});

await test("a priced material is named with its worth until the hero carries it", () => {
  const cleric = { name: "Jory Quill", class: "cleric", classes: [{ id: "cleric", subclass: "", level: 5 }], equipment: [] };
  const revivify = bundledSpellFacts("Revivify");
  const [missing, ...more] = missingMaterials(cleric, revivify);
  assert.deepEqual(more, []);
  assert.equal(missing.kind, "priced");
  assert.equal(missing.gp, 300);
  assert.equal(missing.consumed, true);
  assert.deepEqual(missingMaterials({ ...cleric, equipment: [{ name: "Diamond", qty: 1, worth: 300 }] }, revivify), []);
  assert.equal(missingMaterials({ ...cleric, equipment: [{ name: "Diamond", qty: 1 }] }, revivify).length, 1, "a name alone proves no worth");
});

world.close();
finish();
