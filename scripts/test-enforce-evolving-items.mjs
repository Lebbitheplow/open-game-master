// Equipment that grows, and changes made to items a character already owns
// (the living world build-out, workstream WB), each held to the table:
//
//   - A workshop magic item with a growth counter counts the engine's own
//     events (a kill by its wielder, a long rest while attuned, a level, a
//     charge spent, the GM's award) and, at a stage, takes a new form whose
//     effects, weapon dice and actions every engine reads.
//   - An enhancement laid on a plain longsword or on the body gives what it
//     says while the item works; it fits only what it is for, and an item
//     holds one unless its entry says otherwise.
//   - Downtime makes an enhancement and a magic item from the table's own
//     recipe, paying its coin and its days; a magic item with no recipe is
//     still refused.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-evolving-items");
const world = await openWorld({ campaign: { maxPlayers: 16 } });
const kit = await combatKit(world);
const homebrew = await world.route("homebrew");
const itemMagic = await world.route("campaigns/[campaignId]/sheet/item-magic");
const { forgetTableUses } = await import("../src/lib/db/table-uses.ts");
const { magicItemRiders } = await import("../src/lib/srd/magic-items.ts");
const { heldFeatureActions } = await import("../src/lib/srd/workshop-actions.ts");
const { afterLevelUp } = await import("../src/lib/dm/level-up-followers.ts");
const { writeCharges } = await import("../src/lib/dm/item-charges.ts");
const { feedItemGrowth } = await import("../src/lib/dm/item-growth.ts");
const { tableWorkLine } = await import("../src/lib/dm/recipe-craft.ts");

async function brew(kind, name, data) {
  world.signIn(world.owner);
  const response = await homebrew.POST(new Request("http://test/", { method: "POST", body: JSON.stringify({ kind, name, data }) }));
  const body = await response.json();
  forgetTableUses();
  return { status: response.status, body };
}

async function gm(body, user = world.owner) {
  world.signIn(user);
  const response = await itemMagic.POST(new Request("http://test/", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ campaignId: world.campaignId }) });
  return { status: response.status, body: await response.json() };
}

const rowNamed = (sheetId, name) => world.sheet(sheetId).equipment.find((row) => row.name === name);
const riders = (sheetId) => {
  const sheet = world.sheet(sheetId);
  return magicItemRiders(sheet.equipment, sheet);
};

const SOULREAVER = {
  desc: "A black blade that drinks.",
  itemKind: "magic_item",
  rarity: "uncommon",
  requiresAttunement: true,
  weapon: { category: "martial", kind: "melee", damage: "1d8 slashing", base: "Longsword" },
  effects: [],
  growth: {
    counter: "souls",
    feeds: [{ on: "slay", amount: 1 }, { on: "rest", amount: 1 }, { on: "level", amount: 2 }, { on: "charge", amount: 1 }],
    stages: [
      { at: 6, name: "Soulreaver Unbound", desc: "Its edge burns cold.", rarity: "very rare", effects: [{ kind: "resistance", types: ["cold"] }] },
      { at: 2, name: "Soulreaver Awakened", effects: [{ kind: "resistance", types: ["necrotic"] }], weaponRiders: { extra: [{ dice: "1d6", type: "necrotic" }] } },
    ],
  },
  charges: { max: 3, regain: "all" },
};

// ---- saving what grows ----

await test("A growing item keeps its stages in order, needs a name for what it counts, and checks each stage's actions as the item's.", async () => {
  const made = await brew("item", "Soulreaver", SOULREAVER);
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.deepEqual(made.body.entry.data.growth.stages.map((stage) => stage.at), [2, 6]);
  assert.equal(made.body.entry.data.growth.counter, "souls");
  const unnamed = await brew("item", "Nameless Grower", { ...SOULREAVER, growth: { ...SOULREAVER.growth, counter: "" } });
  assert.equal(unnamed.status, 400);
  assert.match(unnamed.body.error, /names what it counts/);
  const spender = await brew("item", "Hungry Grower", {
    ...SOULREAVER,
    charges: undefined,
    growth: { counter: "embers", feeds: [], stages: [{ at: 3, actions: [{ name: "Ember Gout", activation: "action", cost: { kind: "use" }, range: { kind: "feet", feet: 30 }, target: { kind: "creature", count: 1 }, steps: [{ kind: "save", ability: "dex", dc: { fixed: 13 }, onSuccess: "half" }, { kind: "damage", dice: "2d6", type: "fire" }] }] }] },
  });
  assert.equal(spender.status, 400);
  assert.match(spender.body.error, /spends a charge of the item by its stage at 3, which has none/);
});

// The first hero is the owner's own; the blade's bearer is a seated player.
world.addHero({ class: "fighter", level: 1 });
const reaver = world.addHero({ class: "fighter", level: 3, maxHp: 40, abilities: { str: 16 }, proficiencies: TRAINED, equipment: [{ name: "Soulreaver", qty: 1, equipped: true, attuned: true }] });

await test("Kills by its wielder feed it; at its stage it takes its new form, and the form's resistance and dice reach the engines.", async () => {
  for (let kill = 0; kill < 2; kill += 1) {
    const [enemy] = await kit.fight(1).then(() => world.enemies());
    kit.setEnemy(enemy.id, { maxHp: 1, currentHp: 1, ac: 5 });
    kit.giveTurn(reaver.id);
    kit.place(reaver.id, 5, 5);
    kit.place(enemy.id, 5, 6);
    const swing = await kit.swing(reaver.id, enemy.id, [15, 5, 5], { weapon: "Soulreaver" });
    assert.equal(swing.ok, true, swing.error);
    await kit.endFight();
  }
  const row = rowNamed(reaver.id, "Soulreaver Awakened");
  assert.ok(row, `the blade took its new name: ${world.sheet(reaver.id).equipment.map((entry) => entry.name)}`);
  assert.deepEqual(row.growth, { count: 2, stage: 1 });
  assert.match(row.slug ?? "", /^homebrew:/, "a renamed form keeps its entry by id");
  assert.equal(row.gear?.growth?.stageName, "Soulreaver Awakened");
  assert.equal(row.gear?.growth?.next, 6);
  assert.ok(riders(reaver.id).resistances.includes("necrotic"), JSON.stringify(riders(reaver.id).resistances));
  const [enemy] = await kit.fight(1).then(() => world.enemies());
  kit.setEnemy(enemy.id, { maxHp: 100, currentHp: 100, ac: 5 });
  kit.giveTurn(reaver.id);
  kit.place(reaver.id, 5, 5);
  kit.place(enemy.id, 5, 6);
  const swing = await kit.swing(reaver.id, enemy.id, [15, 5, 4], { weapon: "Soulreaver Awakened" });
  assert.equal(swing.ok, true, swing.error);
  assert.match(swing.damage?.expression ?? "", /1d6/, swing.damage?.expression);
  await kit.endFight();
});

await test("A long rest feeds it only while attuned, a level and a spent charge feed it, and the next stage is announced once.", async () => {
  const before = rowNamed(reaver.id, "Soulreaver Awakened").growth.count;
  const unattuned = world.sheet(reaver.id).equipment.map((row) => ({ ...row, attuned: false }));
  world.patch(reaver.id, { equipment: unattuned });
  await world.invoke("take_rest", { kind: "long" });
  assert.equal(rowNamed(reaver.id, "Soulreaver Awakened").growth.count, before, "an unattuned blade grew in the night");
  world.patch(reaver.id, { equipment: world.sheet(reaver.id).equipment.map((row) => ({ ...row, attuned: true })) });
  // One long rest in 24 hours (SRD 5.1): the day passes first.
  await world.invoke("pass_time", { amount: 20, unit: "hours" });
  const rested = rowNamed(reaver.id, "Soulreaver Awakened").growth.count;
  await world.invoke("take_rest", { kind: "long" });
  assert.equal(rowNamed(reaver.id, "Soulreaver Awakened").growth.count, rested + 1);
  afterLevelUp(world.campaign(), reaver.id);
  assert.equal(rowNamed(reaver.id, "Soulreaver Awakened").growth.count, rested + 3);
  const sheet = world.sheet(reaver.id);
  writeCharges(world.campaignId, sheet, sheet.equipment.map((row) => (row.name === "Soulreaver Awakened" ? { ...row, charges: 2 } : row)), "use_item", "test spend");
  const grown = rowNamed(reaver.id, "Soulreaver Unbound");
  assert.ok(grown, `six souls make the next form: ${world.sheet(reaver.id).equipment.map((entry) => `${entry.name} ${JSON.stringify(entry.growth)}`)}`);
  assert.deepEqual(grown.growth, { count: 6, stage: 2 });
  assert.ok(riders(reaver.id).resistances.includes("cold") && riders(reaver.id).resistances.includes("necrotic"), "a later stage keeps the earlier one's gifts");
});

await test("The GM may award growth to a growing item; a player may not, and an item that does not grow is refused.", async () => {
  const before = world.sheet(reaver.id).equipment[0].growth.count;
  const refused = await gm({ action: "award", characterId: reaver.id, itemIndex: 0, amount: 2 }, { id: world.sheet(reaver.id).userId });
  assert.equal(refused.status, 403);
  const awarded = await gm({ action: "award", characterId: reaver.id, itemIndex: 0, amount: 2 });
  assert.equal(awarded.status, 200, JSON.stringify(awarded.body));
  assert.equal(awarded.body.grown.count, before + 2);
  const plain = world.addHero({ class: "fighter", level: 1, equipment: [{ name: "Longsword", qty: 1, equipped: true }] });
  const nothing = await gm({ action: "award", characterId: plain.id, itemIndex: 0, amount: 1 });
  assert.equal(nothing.status, 400);
  assert.match(nothing.body.error, /does not grow/);
});

// ---- which item a kill feeds ----

const TORC_FLARE = {
  name: "Torc Flare",
  activation: "action",
  cost: { kind: "none" },
  range: { kind: "feet", feet: 30 },
  target: { kind: "creature", count: 1 },
  steps: [{ kind: "save", ability: "dex", dc: { fixed: 13 }, onSuccess: "half" }, { kind: "damage", dice: "2d6", type: "fire" }],
};

await test("A kill feeds the weapon or item that dealt it: another weapon, a fist or a different item feeds nothing, and only a path that cannot say feeds every growing item worn.", async () => {
  const torc = await brew("item", "Hungering Torc", {
    desc: "A torc of dull bronze that warms when blood is spilled.",
    itemKind: "magic_item",
    rarity: "uncommon",
    requiresAttunement: false,
    effects: [],
    actions: [TORC_FLARE],
    growth: { counter: "embers", feeds: [{ on: "slay", amount: 1 }], stages: [{ at: 5, name: "Hungering Torc, Fed" }] },
  });
  assert.equal(torc.status, 201, JSON.stringify(torc.body));
  const bearer = world.addHero({
    class: "fighter",
    level: 5,
    maxHp: 44,
    abilities: { str: 16, dex: 14 },
    proficiencies: TRAINED,
    equipment: [
      { name: "Soulreaver", qty: 1, equipped: true, attuned: true },
      { name: "Hungering Torc", qty: 1, equipped: true },
      { name: "Dagger", qty: 1, equipped: true },
    ],
  });
  // By the row's place: the blade takes a new name at its stage.
  const count = (name) => world.sheet(bearer.id).equipment[name === "Soulreaver" ? 0 : 1]?.growth?.count ?? 0;
  const killWith = async (play) => {
    const [enemy] = await kit.fight(1).then(() => world.enemies());
    kit.setEnemy(enemy.id, { maxHp: 1, currentHp: 1, ac: 5 });
    kit.giveTurn(bearer.id);
    kit.place(bearer.id, 5, 5);
    kit.place(enemy.id, 5, 6);
    const out = await play(enemy);
    assert.equal(kit.enemy(enemy.id).status, "dead", `the creature lived: ${JSON.stringify(out)}`);
    await kit.endFight();
  };
  await killWith((enemy) => kit.swing(bearer.id, enemy.id, [15, 3], { weapon: "Dagger" }));
  assert.deepEqual([count("Soulreaver"), count("Hungering Torc")], [0, 0], "a dagger's kill fed the blade or the torc");
  await killWith((enemy) => kit.swing(bearer.id, enemy.id, [15, 3], { weapon: "Unarmed strike" }));
  assert.deepEqual([count("Soulreaver"), count("Hungering Torc")], [0, 0], "a fist's kill fed an item");
  await killWith((enemy) => kit.swing(bearer.id, enemy.id, [15, 5], { weapon: "Soulreaver", maneuver: "none" }));
  assert.deepEqual([count("Soulreaver"), count("Hungering Torc")], [1, 0], "the blade's kill fed the torc too, or not the blade");
  await killWith(async (enemy) => {
    world.dice(2, 4, 4);
    const out = await world.invoke("cast_at_enemy", { characterId: bearer.id, targetEnemyId: enemy.id, spell: "Torc Flare" });
    world.clearDice();
    assert.equal(out.ok, true, out.error);
    return out;
  });
  assert.deepEqual([count("Soulreaver"), count("Hungering Torc")], [1, 1], "the torc's own action fed the blade, or not the torc");
  // A path that cannot say what struck (a spell from the character's own
  // slots, an area): every growing item worn counts it.
  feedItemGrowth(world.campaign(), bearer.id, { on: "slay", creatureType: "humanoid", size: "Medium" });
  assert.deepEqual([count("Soulreaver"), count("Hungering Torc")], [2, 2]);
});

// ---- enhancements ----

const EMBER_RUNE = {
  desc: "A rune of banked coals.",
  noun: "rune",
  appliesTo: ["melee"],
  craft: { gp: 50, days: 2, tool: "Smith's Tools", minLevel: 2 },
  effects: [{ kind: "resistance", types: ["fire"] }],
  weaponRiders: { extra: [{ dice: "1d4", type: "fire" }] },
};

await test("An enhancement says what it goes on; a body one stands alone, and an action that spends a use is refused.", async () => {
  const made = await brew("enhancement", "Ember Rune", EMBER_RUNE);
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.entry.data.noun, "rune");
  const nowhere = await brew("enhancement", "Lost Rune", { ...EMBER_RUNE, appliesTo: [] });
  assert.equal(nowhere.status, 400);
  assert.match(nowhere.body.error, /Pick what it can be laid on/);
  const body = await brew("enhancement", "Tidewalker Tattoo", { desc: "Waves inked along the spine.", noun: "tattoo", appliesTo: ["body", "melee"], effects: [{ kind: "speed", mode: "swim", feet: 30 }], actions: [{ name: "Undertow", activation: "bonus", cost: { kind: "none" }, range: { kind: "feet", feet: 30 }, target: { kind: "creature", count: 1 }, steps: [{ kind: "save", ability: "str", dc: { from: "con" }, onSuccess: "none" }, { kind: "move", direction: "pull", feet: 10 }] }] });
  assert.equal(body.status, 201, JSON.stringify(body.body));
  assert.deepEqual(body.body.entry.data.appliesTo, ["body"]);
  const spends = await brew("enhancement", "Spent Rune", { ...EMBER_RUNE, actions: [{ name: "Spend It", activation: "action", cost: { kind: "use" }, range: { kind: "self" }, target: { kind: "self" }, steps: [{ kind: "temp_hp", dice: "1d4" }] }] });
  assert.equal(spends.status, 400);
  assert.match(spends.body.error, /an enhancement has none/);
});

const smith = world.addHero({
  class: "fighter",
  level: 3,
  maxHp: 40,
  abilities: { str: 16 },
  gold: 200,
  proficiencies: { ...TRAINED, tools: ["Smith's Tools", "Jeweler's Tools"] },
  equipment: [
    { name: "Longsword", qty: 1, equipped: true },
    { name: "Shield", qty: 1, equipped: true },
  ],
});

await test("Laid by the GM on a plain longsword, a rune's dice ride its hits and its resistance counts while it is in hand; it fits only a melee weapon, once.", async () => {
  const rune = (await brew("enhancement", "Frost Sigil", { ...EMBER_RUNE, effects: [{ kind: "resistance", types: ["cold"] }], weaponRiders: { extra: [{ dice: "1d6", type: "cold" }] } })).body.entry;
  const onShield = await gm({ action: "lay", characterId: smith.id, enhancementId: rune.id, itemIndex: 1 });
  assert.equal(onShield.status, 400);
  assert.match(onShield.body.error, /goes on a melee weapon, and Shield is not one/);
  const laid = await gm({ action: "lay", characterId: smith.id, enhancementId: rune.id, itemIndex: 0 });
  assert.equal(laid.status, 200, JSON.stringify(laid.body));
  const sword = rowNamed(smith.id, "Longsword");
  assert.deepEqual(sword.enhancements.map((entry) => entry.name), ["Frost Sigil"]);
  assert.equal(sword.name, "Longsword", "the item keeps its name");
  assert.ok(riders(smith.id).resistances.includes("cold"));
  const [enemy] = await kit.fight(1).then(() => world.enemies());
  kit.setEnemy(enemy.id, { maxHp: 100, currentHp: 100, ac: 5 });
  kit.giveTurn(smith.id);
  kit.place(smith.id, 5, 5);
  kit.place(enemy.id, 5, 6);
  const swing = await kit.swing(smith.id, enemy.id, [15, 5, 4], { weapon: "Longsword" });
  assert.equal(swing.ok, true, swing.error);
  assert.match(swing.damage?.expression ?? "", /1d8\+3.*1d6|1d6.*1d8\+3/, swing.damage?.expression);
  await kit.endFight();
  const second = await gm({ action: "lay", characterId: smith.id, enhancementId: (await brew("enhancement", "Spark Sigil", EMBER_RUNE)).body.entry.id, itemIndex: 0 });
  assert.equal(second.status, 400);
  assert.match(second.body.error, /holds one at most/);
  // Sheathed, the sword's rune gives nothing.
  world.patch(smith.id, { equipment: world.sheet(smith.id).equipment.map((row) => (row.name === "Longsword" ? { ...row, equipped: false } : row)) });
  assert.ok(!riders(smith.id).resistances.includes("cold"), "a rune on a sheathed sword still counted");
  world.patch(smith.id, { equipment: world.sheet(smith.id).equipment.map((row) => (row.name === "Longsword" ? { ...row, equipped: true } : row)) });
  const lifted = await gm({ action: "lift", characterId: smith.id, enhancement: "Frost Sigil", itemIndex: 0 });
  assert.equal(lifted.status, 200, JSON.stringify(lifted.body));
  assert.equal(rowNamed(smith.id, "Longsword").enhancements, undefined);
});

await test("Laid on one of a stack, an enhancement goes on one: the rest stay plain.", async () => {
  const thrower = world.addHero({ class: "fighter", level: 3, equipment: [{ name: "Dagger", qty: 3, equipped: true }] });
  const sigil = (await brew("enhancement", "Whisper Sigil", { ...EMBER_RUNE, effects: [] })).body.entry;
  const laid = await gm({ action: "lay", characterId: thrower.id, enhancementId: sigil.id, itemIndex: 0 });
  assert.equal(laid.status, 200, JSON.stringify(laid.body));
  const daggers = world.sheet(thrower.id).equipment.filter((row) => row.name === "Dagger");
  assert.deepEqual(daggers.map((row) => [row.qty, (row.enhancements ?? []).map((entry) => entry.name)]), [[2, []], [1, ["Whisper Sigil"]]]);
});

await test("A body enhancement is held as a feature: its speed and its action reach the sheet, and lifting it takes both away.", async () => {
  const tattoo = (await brew("enhancement", "Reef Tattoo", { desc: "Coral inked on the arms.", noun: "tattoo", appliesTo: ["body"], effects: [{ kind: "speed", mode: "swim", feet: 30 }], actions: [{ name: "Reef Pull", activation: "bonus", cost: { kind: "none" }, range: { kind: "feet", feet: 30 }, target: { kind: "creature", count: 1 }, steps: [{ kind: "save", ability: "str", dc: { from: "con" }, onSuccess: "none" }, { kind: "move", direction: "pull", feet: 10 }] }] })).body.entry;
  const laid = await gm({ action: "lay", characterId: smith.id, enhancementId: tattoo.id });
  assert.equal(laid.status, 200, JSON.stringify(laid.body));
  const sheet = world.sheet(smith.id);
  assert.ok(sheet.features.some((feature) => feature.name === "Reef Tattoo"));
  assert.ok(riders(smith.id).speeds.some((speed) => speed.mode === "swim" && speed.feet === 30));
  assert.ok(heldFeatureActions({ ...sheet, campaignId: world.campaignId }).some((held) => held.action.name === "Reef Pull"));
  const again = await gm({ action: "lay", characterId: smith.id, enhancementId: tattoo.id });
  assert.equal(again.status, 400);
  assert.match(again.body.error, /already bears Reef Tattoo/);
  await gm({ action: "lift", characterId: smith.id, enhancement: "Reef Tattoo" });
  assert.ok(!riders(smith.id).speeds.some((speed) => speed.mode === "swim"));
});

// ---- downtime ----

await kit.endFight();

await test("Downtime lays an enhancement from its own cost: the coin at the start, the days, the tools and the level, and only on what it fits.", async () => {
  const goldBefore = world.sheet(smith.id).gold;
  const onShield = await world.invoke("downtime", { days: 1, characterId: smith.id, activity: "crafting", item: "Ember Rune", subject: "Shield" });
  assert.equal(onShield.ok, false);
  assert.match(onShield.error, /goes on a melee weapon, and Shield is not one/);
  const clumsy = world.addHero({ class: "fighter", level: 3, gold: 200, equipment: [{ name: "Longsword", qty: 1 }] });
  const untrained = await world.invoke("downtime", { days: 1, characterId: clumsy.id, activity: "crafting", item: "Ember Rune", subject: "Longsword" });
  assert.equal(untrained.ok, false);
  assert.match(untrained.error, /made with Smith's Tools, and .* is not proficient/);
  const first = await world.invoke("downtime", { days: 1, characterId: smith.id, activity: "crafting", item: "Ember Rune", subject: "Longsword" });
  assert.equal(first.ok, true, first.error);
  assert.equal(world.sheet(smith.id).gold, goldBefore - 50);
  assert.equal(rowNamed(smith.id, "Longsword").enhancements, undefined, "laid before its days were done");
  const second = await world.invoke("downtime", { days: 1, characterId: smith.id, activity: "crafting", item: "Ember Rune", subject: "Longsword" });
  assert.equal(second.ok, true, second.error);
  assert.deepEqual(rowNamed(smith.id, "Longsword").enhancements.map((entry) => entry.name), ["Ember Rune"]);
  assert.equal(world.sheet(smith.id).gold, goldBefore - 50, "the coin was paid twice");
});

await test("Downtime reads an srdName that is the enhancement's own name as nothing more, and lays it on the one carried item it fits when no item is named.", async () => {
  const runesmith = world.addHero({ class: "fighter", level: 3, gold: 200, proficiencies: { ...TRAINED, tools: ["Smith's Tools"] }, equipment: [{ name: "Longsword", qty: 1, equipped: true }, { name: "Shield", qty: 1, equipped: true }] });
  const started = await world.invoke("downtime", { days: 2, characterId: runesmith.id, activity: "crafting", item: "Ember Rune", srdName: "Ember Rune", tool: "Smith's Tools" });
  assert.equal(started.ok, true, started.error);
  assert.deepEqual(rowNamed(runesmith.id, "Longsword").enhancements?.map((entry) => entry.name), ["Ember Rune"]);
  assert.equal(rowNamed(runesmith.id, "Shield").enhancements, undefined);
  const twoBlades = world.addHero({ class: "fighter", level: 3, gold: 200, proficiencies: { ...TRAINED, tools: ["Smith's Tools"] }, equipment: [{ name: "Longsword", qty: 1 }, { name: "Dagger", qty: 1 }, { name: "Shield", qty: 1 }] });
  const which = await world.invoke("downtime", { days: 2, characterId: twoBlades.id, activity: "crafting", item: "Ember Rune", srdName: "Rune" });
  assert.equal(which.ok, false);
  assert.match(which.error, /name it in subject \(it fits Longsword, Dagger\)/);
});

await test("A magic item is made by downtime only from the table's recipe for it.", async () => {
  const noRecipe = await brew("item", "Glimmer Charm", { desc: "A charm.", itemKind: "magic_item", effects: [{ kind: "save_bonus", amount: 1 }] });
  assert.equal(noRecipe.status, 201);
  const refused = await world.invoke("downtime", { days: 3, characterId: smith.id, activity: "crafting", item: "Ring of Protection", tool: "Jeweler's Tools" });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /magic item; downtime crafting makes nonmagical objects only/);
  const recipe = await brew("item", "Ember Charm", { desc: "A warm charm.", itemKind: "magic_item", effects: [{ kind: "resistance", types: ["fire"] }], recipe: { gp: 40, days: 2, tool: "Jeweler's Tools", materials: "a coal from a forge that never cooled" } });
  assert.equal(recipe.status, 201, JSON.stringify(recipe.body));
  assert.equal(recipe.body.entry.data.recipe.gp, 40);
  const goldBefore = world.sheet(smith.id).gold;
  const made = await world.invoke("downtime", { days: 2, characterId: smith.id, activity: "crafting", item: "Ember Charm" });
  assert.equal(made.ok, true, made.error);
  assert.ok(rowNamed(smith.id, "Ember Charm"), "the charm is not in the pack");
  assert.equal(world.sheet(smith.id).gold, goldBefore - 40);
  const young = world.addHero({ class: "fighter", level: 1, gold: 500, proficiencies: { ...TRAINED, tools: ["Smith's Tools"] }, equipment: [{ name: "Longsword", qty: 1 }] });
  const tooYoung = await world.invoke("downtime", { days: 2, characterId: young.id, activity: "crafting", item: "Ember Rune", subject: "Longsword" });
  assert.equal(tooYoung.ok, false);
  assert.match(tooYoung.error, /asks a crafter of level 2/);
});

await test("GAME STATE names the table's recipes and enhancements, and says nothing where the workshop has none.", async () => {
  const line = tableWorkLine(world.campaignId);
  assert.match(line, /Recipes: Ember Charm \(40 gp, 2 days with Jeweler's Tools/);
  assert.match(line, /Ember Rune \(rune, on a melee weapon; 50 gp/);
  const empty = await openWorld();
  assert.equal(tableWorkLine(empty.campaignId), "");
});

finish();
