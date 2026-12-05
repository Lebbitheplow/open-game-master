// A workshop feature's standing effects play at the table: a feat, a class
// or subclass feature, a background's feature or a species trait given "+1
// AC", a resistance, an immunity or a speed adds it to the sheet's numbers
// on the server and in the browser alike, from the level the feature is
// gained (src/lib/srd/workshop-effects.ts). Before, a workshop item could
// carry these and a feature the GM wrote could not, so a feat's "+1 to AC"
// was words the sheet never felt.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-workshop-effects");
const { acBreakdownFor } = await import("../src/lib/srd/index.ts");
const { registerBrowserFeatureEffects } = await import("../src/lib/srd/workshop-effects.ts");
const { workshopClassId } = await import("../src/lib/homebrew/class-data.ts");

const world = await openWorld();
const homebrew = await world.route("homebrew");

async function brew(kind, name, data) {
  world.signIn(world.owner);
  const response = await homebrew.POST(new Request("http://test/", { method: "POST", body: JSON.stringify({ kind, name, data }) }));
  const body = await response.json();
  assert.equal(response.status, 201, JSON.stringify(body));
  return body.entry;
}

// Every hero the owner's, so the table never fills; the AC derived, not pinned.
const PLAIN = { user: world.owner, abilities: { str: 10, dex: 14, con: 12, int: 10, wis: 10, cha: 10 }, equipment: [], acOverride: false };

const ironSkin = await brew("feat", "Iron Skin", { desc: "Your skin hardens like iron.", prerequisite: "", effects: [{ kind: "ac_bonus", amount: 1 }, { kind: "set_ability", ability: "str", score: 30 }] });
const bare = world.addHero({ name: "Bare", class: "fighter", level: 4, ...PLAIN });
const skinned = world.addHero({ name: "Skinned", class: "fighter", level: 4, ...PLAIN });
world.patch(skinned.id, { feats: ["Iron Skin"] });

await test("The workshop keeps a feat's standing effects, held to the kinds a feature may carry.", () => {
  assert.deepEqual(ironSkin.data.effects, [{ kind: "ac_bonus", amount: 1 }], "a feat kept an effect a feature may not carry, or lost the AC bonus");
});

await test("A workshop feat with +1 AC raises the AC the server stores for the sheet.", () => {
  assert.equal(world.sheet(skinned.id).ac, world.sheet(bare.id).ac + 1, `stored ${world.sheet(skinned.id).ac} against ${world.sheet(bare.id).ac}`);
});

await test("At another table the same feat name gives nothing.", () => {
  const elsewhere = { ...world.sheet(skinned.id), campaignId: "another-table" };
  assert.equal(acBreakdownFor(elsewhere).ac, world.sheet(bare.id).ac);
});

await test("A workshop subclass feature granting fire resistance halves fire damage through the damage engine.", async () => {
  await brew("archetype", "Path of Cinders", { desc: "", classSlug: "barbarian", levels: { 3: [{ n: "Cinder Hide", d: "Flame slides off you.", effects: [{ kind: "resistance", types: ["fire"] }] }] } });
  const ash = world.addHero({ name: "Ash", class: "barbarian", subclass: "Path of Cinders", level: 3, maxHp: 40, ...PLAIN });
  const plain = world.addHero({ name: "Plain", class: "barbarian", subclass: "Path of the Berserker", level: 3, maxHp: 40, ...PLAIN });
  assert.ok(world.sheet(ash.id).features.some((feature) => feature.name === "Cinder Hide"), "the subclass feature was not granted");
  world.patch(ash.id, { currentHp: 40 });
  world.patch(plain.id, { currentHp: 40 });
  for (const hero of [ash, plain]) {
    const out = await world.invoke("apply_damage", { characterId: hero.id, amount: 10, type: "fire" });
    assert.equal(out.ok, true, out.error);
  }
  assert.equal(world.sheet(ash.id).currentHp, 35, `the subclass's fire resistance took ${40 - world.sheet(ash.id).currentHp}`);
  assert.equal(world.sheet(plain.id).currentHp, 30, "a published barbarian at the same table resisted the workshop subclass's fire");
});

await test("A workshop class feature gained at level 6 does nothing at level 5.", async () => {
  const made = await brew("class", "Warden", {
    desc: "",
    hitDie: 10,
    saves: ["str", "con"],
    skillChoices: { count: 2, from: ["athletics", "nature", "perception"] },
    armor: ["light"],
    weapons: ["simple"],
    tools: [],
    casterType: "none",
    subclassLevel: 3,
    levels: { 6: [{ n: "Stone Ward", d: "Your skin takes on the hardness of stone.", effects: [{ kind: "ac_bonus", amount: 2 }] }] },
  });
  const classId = workshopClassId(made.id);
  const five = world.addHero({ name: "Five", class: classId, level: 5, ...PLAIN });
  const six = world.addHero({ name: "Six", class: classId, level: 6, ...PLAIN });
  assert.ok(!world.sheet(five.id).features.some((feature) => feature.name === "Stone Ward"));
  assert.ok(world.sheet(six.id).features.some((feature) => feature.name === "Stone Ward"));
  assert.equal(world.sheet(six.id).ac, world.sheet(five.id).ac + 2, `level 6 ${world.sheet(six.id).ac}, level 5 ${world.sheet(five.id).ac}`);
  // A sheet that names the feature by hand without holding the class gets nothing.
  const fighter = world.addHero({ name: "Borrower", class: "fighter", level: 6, ...PLAIN });
  const before = world.sheet(fighter.id).ac;
  world.patch(fighter.id, { features: [...world.sheet(fighter.id).features, { name: "Stone Ward", source: "story" }] });
  assert.equal(world.sheet(fighter.id).ac, before);
});

await test("A workshop species trait's speed and a background feature's immunity reach the sheet.", async () => {
  const { itemSpeeds } = await import("../src/lib/srd/magic-items.ts");
  const { pcImmunities } = await import("../src/lib/dm/pc-defenses.ts");
  const kin = await brew("race", "Reefkin", {
    asi: [{ attributes: ["Constitution"], value: 2 }],
    speed: { walk: 30 },
    size: "Medium",
    languages: ["Common"],
    traits: "**_Reef Born._** You swim as well as you walk.",
    traitEffects: [{ trait: "Reef Born", effects: [{ kind: "speed", mode: "swim", feet: "walk" }] }],
  });
  const raised = await brew("background", "Plague Ward", { desc: "", feature: "Ward of Ash", feature_desc: "Disease and poison pass you by.", featureEffects: [{ kind: "immunity", types: ["poison"] }] });
  const hero = world.addHero({ name: "Coral", class: "fighter", level: 2, ...PLAIN });
  world.patch(hero.id, { race: `homebrew:${kin.id}`, background: `homebrew:${raised.id}`, features: [...world.sheet(hero.id).features, { name: "Reef Born", source: "race" }, { name: "Ward of Ash (Plague Ward)", source: "background" }] });
  const sheet = world.sheet(hero.id);
  assert.equal(itemSpeeds(sheet.equipment, sheet, 30).swim, 30);
  assert.match(pcImmunities(sheet), /poison/);
  // Another species holding a trait of the same name swims no better.
  const other = { ...sheet, race: "human" };
  assert.equal(itemSpeeds(other.equipment, other, 30).swim, undefined);
});

await test("The campaign snapshot carries the effects, and the browser's sheet reads the same AC as the server's.", async () => {
  world.signIn(world.owner);
  const campaignRoute = await world.route("campaigns/[campaignId]");
  const response = await campaignRoute.GET(new Request("http://test/"), { params: Promise.resolve({ campaignId: world.campaignId }) });
  const snapshot = await response.json();
  assert.equal(response.status, 200, JSON.stringify(snapshot).slice(0, 300));
  assert.deepEqual(snapshot.featureEffects?.["iron skin"], [{ owner: { kind: "feat" }, effects: [{ kind: "ac_bonus", amount: 1 }] }]);
  // The browser has the snapshot only: the sheet as sent and the table's effects.
  registerBrowserFeatureEffects(JSON.parse(JSON.stringify(snapshot.featureEffects)), world.campaignId);
  const sent = JSON.parse(JSON.stringify(world.sheet(skinned.id)));
  assert.equal(acBreakdownFor(sent).ac, world.sheet(skinned.id).ac);
  assert.equal(acBreakdownFor(sent).ac, world.sheet(bare.id).ac + 1);
});

world.close();
finish();
