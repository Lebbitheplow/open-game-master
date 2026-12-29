// A magic item made in the workshop works at the table the way the SRD's
// magic items do (SRD 5.1, Magic Items: Attunement, Charges, Cursed Items,
// Magic Weapons and Armor; Equipment: Armor and Shields). The homebrew item
// used to carry five effect kinds and nothing else: a workshop +2 sword hit
// like a plain one unless "+2" was in its name, its fire dice never rolled,
// a homebrew wand's charges were never on the sheet, its spell was never
// cast from it, and an item that needed no attunement took one of the three
// places. Each rule here is written through the homebrew route, carried on a
// sheet at the table, and read back from the engine that runs it.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { proficiencyBonus, suite } from "./lib/enforce-harness.mjs";
import { gearKit, profs } from "./lib/enforce-equipment.mjs";

const { test, finish } = suite("test-enforce-workshop-items");
const { speedFor } = await import("../src/lib/srd/index.ts");
const { armorOfRow } = await import("../src/lib/srd/armor.ts");
const { attunementRefusal } = await import("../src/lib/dm/usage-rules.ts");
const { attunementProblem } = await import("../src/lib/srd/magic-items.ts");
const { itemCheckRiders } = await import("../src/lib/srd/item-check-riders.ts");
const { describeEffect, normalizeEffects } = await import("../src/lib/homebrew/gear.ts");

const world = await openWorld();
const kit = await gearKit(world);
const LEVEL = 5;
const PB = proficiencyBonus(LEVEL);
const anchor = world.addHero({ class: "fighter", level: LEVEL });
// The owner's own character: at a table the workshop that counts is the one
// of whoever runs it.
const keeper = world.addHero({
  user: world.owner, class: "fighter", level: LEVEL, acOverride: false, maxHp: 60,
  proficiencies: profs({ armor: ["light", "medium", "heavy", "shields"], weapons: ["simple", "martial"] }),
});
const sheet = () => world.sheet(keeper.id);
const scores = (overrides = {}) => ({ str: 16, dex: 10, con: 10, int: 10, wis: 10, cha: 10, ...overrides });
function carry(equipment, abilities = {}) {
  world.patch(keeper.id, { equipment, abilities: scores(abilities), currentHp: 60 });
  // The snapshot is laid on the row when the sheet is read; one more write
  // derives what follows from it, as every DM tool does.
  world.patch(keeper.id, {});
}

const homebrew = await world.route("homebrew");
async function brew(name, data) {
  world.signIn(world.owner);
  const response = await homebrew.POST(
    new Request("http://test/", { method: "POST", body: JSON.stringify({ kind: "item", name, data }) }),
  );
  const body = await response.json();
  assert.equal(response.status, 201, JSON.stringify(body));
  return body.entry;
}

const LONGSWORD = { category: "martial", kind: "melee", damage: "1d8 slashing", properties: ["versatile"] };

await kit.arena({ first: anchor.id });
kit.stand(keeper.id, 1);

await test("A workshop sword's bonus and its fire dice ride every hit while it is attuned, and not before.", async () => {
  await brew("Cinderbrand", {
    itemKind: "magic_item",
    requiresAttunement: true,
    weapon: LONGSWORD,
    weaponRiders: { bonus: 2, extra: [{ dice: "2d6", type: "fire" }] },
  });
  carry([{ name: "Cinderbrand", qty: 1, equipped: true }]);
  const plain = await kit.swing(keeper.id, { weapon: "Cinderbrand" }, 10, 5);
  assert.equal(plain.ok, true, plain.error);
  assert.equal(plain.result.rolled, 10 + 3 + PB, "the unattuned sword added its bonus");
  assert.deepEqual(plain.damageDice, [8], "the unattuned sword rolled its fire");
  world.patch(keeper.id, { equipment: sheet().equipment.map((item) => ({ ...item, attuned: true })) });
  const lit = await kit.swing(keeper.id, { weapon: "Cinderbrand" }, 10, 5, 3, 4);
  assert.equal(lit.ok, true, lit.error);
  assert.equal(lit.result.rolled, 10 + 3 + PB + 2);
  assert.deepEqual(lit.damageDice.sort(), [6, 6, 8], "the fire did not ride the hit");
  assert.equal(lit.result.damage, 5 + 3 + 2 + 3 + 4);
});

await test("A workshop pair of wraps adds its bonus to unarmed strikes while it is attuned, and not before.", async () => {
  await brew("Tested Wraps", {
    itemKind: "magic_item",
    requiresAttunement: true,
    effects: [{ kind: "weapon_rider", weapons: ["unarmed strike"], attack: 3, damage: 3 }],
  });
  carry([{ name: "Tested Wraps", qty: 1, equipped: true }]);
  const plain = await kit.swing(keeper.id, { weapon: "unarmed strike" }, 10);
  assert.equal(plain.ok, true, plain.error);
  assert.equal(plain.result.rolled, 10 + 3 + PB, "the unattuned wraps added their bonus");
  assert.equal(plain.result.damage, 1 + 3);
  world.patch(keeper.id, { equipment: sheet().equipment.map((item) => ({ ...item, attuned: true })) });
  const wrapped = await kit.swing(keeper.id, { weapon: "unarmed strike" }, 10);
  assert.equal(wrapped.ok, true, wrapped.error);
  assert.equal(wrapped.result.rolled, 10 + 3 + PB + 3, "the wraps did not add to the attack roll");
  assert.equal(wrapped.result.damage, 1 + 3 + 3, "the wraps did not add to the damage");
});

await test("Saving a weapon's bonus to hit alone keeps it, and the summary says it.", () => {
  const [effect] = normalizeEffects([{ kind: "weapon_rider", weapons: ["Unarmed Strike"], attack: 9 }]);
  assert.deepEqual(effect, { kind: "weapon_rider", weapons: ["unarmed strike"], attack: 3 });
  assert.match(describeEffect(effect), /\+3 to hit/);
});

await test("Workshop armour's +1 and its mithral-like riders reach the armour class and the Stealth check.", async () => {
  await brew("Wyrmscale Plate", {
    itemKind: "magic_item",
    armor: { category: "heavy", baseAc: 18, strengthRequirement: 15, stealthDisadvantage: true, weightLb: 65 },
    armorRiders: { bonus: 1, noStealthPenalty: true, noStrength: true },
  });
  carry([{ name: "Wyrmscale Plate", qty: 1, equipped: true }], { str: 8 });
  assert.equal(sheet().ac, 18 + 1);
  const worn = armorOfRow(sheet().equipment[0]);
  assert.equal(worn.armor.stealthDisadvantage, false, "the suit's Stealth penalty survived its rider");
  assert.equal(worn.armor.strengthRequirement, undefined);
  // Plate at Strength 8 costs 10 feet of speed; this suit forgives it.
  assert.equal(speedFor(sheet()), 30);
});

await test("A workshop wand holds its charges on the sheet, spends them on its spell at its own DC, and refuses past empty.", async () => {
  await brew("Ember Wand", {
    itemKind: "magic_item",
    charges: { max: 3, regain: "all" },
    spells: [{ spell: "Burning Hands", charges: 1, level: 1, perCharge: true, maxLevel: 3, dc: 14 }],
  });
  carry([{ name: "Ember Wand", qty: 1, equipped: true }]);
  kit.freshTurn();
  const first = await kit.onTurnOf(keeper.id, () => world.invoke("use_item", { characterId: keeper.id, item: "Ember Wand", spell: "Burning Hands", charges: 2 }));
  assert.equal(first.ok, true, first.error);
  assert.equal(first.result.spellLevel, 2);
  assert.equal(first.result.saveDc, 14);
  assert.equal(first.result.chargesLeft, 1);
  const wand = sheet().equipment.find((item) => item.name === "Ember Wand");
  assert.equal(wand.charges, 1);
  const over = await kit.onTurnOf(keeper.id, () => world.invoke("use_item", { characterId: keeper.id, item: "Ember Wand", spell: "Burning Hands", charges: 2 }));
  assert.equal(over.ok, false, "the wand spent charges it did not have");
});

await test("A workshop item spell given a Save DC of 0 keeps no DC of its own, so its save is its user's and never DC 0 or 1.", async () => {
  // The form's empty DC once read 0; the schema's clamp kept a 0 as DC 1.
  const entry = await brew("Hollow Wand", {
    itemKind: "magic_item",
    charges: { max: 3, regain: "all" },
    spells: [{ spell: "Burning Hands", charges: 1, level: 1, dc: 0 }],
  });
  assert.equal("dc" in entry.data.spells[0], false, `the wand stored DC ${entry.data.spells[0].dc}`);
  carry([{ name: "Hollow Wand", qty: 1, equipped: true }]);
  kit.freshTurn();
  const cast = await kit.onTurnOf(keeper.id, () => world.invoke("use_item", { characterId: keeper.id, item: "Hollow Wand", spell: "Burning Hands" }));
  assert.equal(cast.ok, true, cast.error);
  // SRD 5.1, Spells: one with no spellcasting ability casts at 8 + proficiency.
  assert.equal(cast.result.saveDc, 8 + 3, `the wand's Burning Hands was saved against at DC ${cast.result.saveDc}`);
});

await test("A workshop circlet that casts at will and needs attunement casts nothing for someone not attuned to it.", async () => {
  // No charges, riders or curse: the item's gear has no def, and the
  // attunement gate read only the def.
  await brew("Moonlit Circlet", {
    itemKind: "magic_item",
    requiresAttunement: true,
    spells: [{ spell: "Light", charges: 0, level: 0 }],
  });
  carry([{ name: "Moonlit Circlet", qty: 1, equipped: true }]);
  kit.freshTurn();
  const bare = await kit.onTurnOf(keeper.id, () => world.invoke("use_item", { characterId: keeper.id, item: "Moonlit Circlet", spell: "Light" }));
  assert.equal(bare.ok, false, "the circlet cast for someone not attuned to it");
  assert.match(bare.error, /attuned/);
  world.patch(keeper.id, { equipment: sheet().equipment.map((item) => ({ ...item, attuned: true })) });
  kit.freshTurn();
  const worn = await kit.onTurnOf(keeper.id, () => world.invoke("use_item", { characterId: keeper.id, item: "Moonlit Circlet", spell: "Light" }));
  assert.equal(worn.ok, true, worn.error);
});

// ---- the workshop's item form ----

const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { MoreEffectFields } = await import("../src/app/workshop/homebrew/ItemEffectFields.tsx");
const { ItemFields } = await import("../src/app/workshop/homebrew/ItemFields.tsx");
const { ItemSpellsBlock } = await import("../src/app/workshop/homebrew/ItemMagicFields.tsx");
const { itemSpellsOf } = await import("../src/lib/srd/item-spells.ts");
// The steppers' captions are keyed (R4 retrofit): the pin reads the same
// translate() call the component does, so it matches before and after the
// fragment merge lands the values in the dictionary.
const { translate } = await import("../src/lib/messages-logic.ts");

// A stepper the form shows with its caption beside it and the same words as
// its name for a screen reader.
const captioned = (html, label) => html.includes(`>${label}</span>`) && html.includes(`aria-label="${label}"`);

await test("Every stepper in a standing effect's row says what it sets, in words on screen and for a screen reader.", () => {
  // AGENTS.md, settings and controls, point 7: a visible label in plain words.
  const effect = (value) => renderToStaticMarkup(createElement(MoreEffectFields, { effect: value, update() {} }));
  const raised = effect({ kind: "increase_ability", ability: "con", amount: 2, max: 20 });
  assert.ok(captioned(raised, translate("en", "Raised by", { context: "workshop.homebrew.itemEffect.raisedBy" })), "the raised score's amount has no caption");
  assert.ok(captioned(raised, translate("en", "To at most")), "the raised score's ceiling has no caption");
  assert.ok(captioned(effect({ kind: "speed", mode: "fly", feet: 30 }), translate("en", "Speed (ft)")), "the speed's feet have no caption");
  const rider = effect({ kind: "weapon_rider", weapons: ["longbow"], damage: 2 });
  assert.ok(captioned(rider, translate("en", "Extra damage")), "the weapon's extra damage has no caption");
  assert.ok(captioned(rider, translate("en", "Bonus to hit")), "the weapon's bonus to hit has no caption");
  assert.ok(rider.includes("Unarmed strike"), "the unarmed strike cannot be picked");
  const form = renderToStaticMarkup(
    createElement(ItemFields, {
      data: { itemKind: "magic_item", effects: [{ kind: "spell_attack_bonus", amount: 1 }, { kind: "set_ability", ability: "str", score: 19 }] },
      onChange() {},
    }),
  );
  assert.ok(captioned(form, "Amount"), "the spell attack bonus has no caption");
  assert.ok(captioned(form, "Score"), "the set score has no caption");
});

await test("A copied Staff of Healing's spells keep no Save DC, and the form shows each one empty, not 0.", () => {
  const spells = itemSpellsOf("Staff of Healing");
  assert.deepEqual(spells.map((row) => row.spell), ["Cure Wounds", "Lesser Restoration", "Mass Cure Wounds"]);
  assert.ok(spells.every((row) => !("dc" in row)), "the staff's spells carry a DC of their own");
  const html = renderToStaticMarkup(createElement(ItemSpellsBlock, { data: { spells }, set() {} }));
  const dcs = [...html.matchAll(/<input[^>]*aria-label="Save DC"[^>]*>/g)].map(([input]) => /value="([^"]*)"/.exec(input)?.[1]);
  assert.deepEqual(dcs, ["", "", ""], `the Save DC fields read ${JSON.stringify(dcs)}`);
});

await test("A workshop trinket that needs no attunement takes none of the three places; one that needs it takes one.", async () => {
  await brew("Lucky Pebble", { itemKind: "magic_item", requiresAttunement: false, checks: { bonus: 1 } });
  await brew("Seer's Circlet", { itemKind: "magic_item", requiresAttunement: true, attunedBy: { text: "a wizard", classes: ["wizard"] }, checks: { advantage: ["perception"] } });
  carry([
    { name: "Lucky Pebble", qty: 1, equipped: true },
    { name: "Seer's Circlet", qty: 1, equipped: true },
  ]);
  const [pebble, circlet] = sheet().equipment;
  assert.match(attunementProblem(pebble, [], { ...sheet(), name: "Keeper" }) ?? "", /needs no attunement/);
  assert.match(attunementProblem(circlet, [], { ...sheet(), name: "Keeper" }) ?? "", /a wizard/, "a fighter attuned to a wizard's circlet");
  assert.equal(itemCheckRiders(sheet().equipment, "athletics").bonus, 1, "the pebble's +1 to checks did not count");
  assert.equal(itemCheckRiders(sheet().equipment, "perception").advantage, false, "an unattuned circlet gave advantage");
});

await test("A cursed workshop item keeps its attunement until the curse is broken.", async () => {
  await brew("Grasping Ring", { itemKind: "magic_item", requiresAttunement: true, cursed: true, effects: [{ kind: "ac_bonus", amount: 1 }] });
  carry([{ name: "Grasping Ring", qty: 1, equipped: true, attuned: true }]);
  assert.equal(sheet().ac, 10 + 1);
  const refusal = attunementRefusal(sheet(), { "Grasping Ring": { attuned: false } });
  assert.match(refusal ?? "", /cursed/, "the cursed ring's attunement could be ended");
});

await test("An item any of the twelve classes may attune saves, and the form says when who may attune or a curse cannot matter.", async () => {
  const { attunedByText, CLASS_WORDS } = await import("../src/lib/homebrew/item-magic-schema.ts");
  const { AttunementBlock } = await import("../src/app/workshop/homebrew/ItemMagicFields.tsx");
  const text = attunedByText({ classes: [...CLASS_WORDS], spellcaster: true, race: "half-elf", alignment: "chaotic good" });
  assert.match(text, /^a barbarian, bard, .* or wizard, or a spellcaster, or a half-elf, or a creature of chaotic good alignment$/);
  // 120 letters could not hold the sentence the form wrote, and the item would not save.
  const entry = await brew("Everyone's Amulet", { itemKind: "magic_item", requiresAttunement: true, attunedBy: { text, classes: [...CLASS_WORDS], spellcaster: true } });
  assert.equal(entry.data.attunedBy.text, text);
  const idle = renderToStaticMarkup(createElement(AttunementBlock, { data: { cursed: true }, set() {} }));
  assert.match(idle, /role="note"/, "a curse on an item nobody attunes said nothing");
  const live = renderToStaticMarkup(createElement(AttunementBlock, { data: { cursed: true, requiresAttunement: true }, set() {} }));
  assert.doesNotMatch(live, /role="note"/);
});

await test("A magic weapon's form has a row for each save a hit forces, with its DC and the condition a failure leaves.", async () => {
  const { WeaponRidersBlock } = await import("../src/app/workshop/homebrew/ItemMagicFields.tsx");
  const html = renderToStaticMarkup(createElement(WeaponRidersBlock, { data: { weaponRiders: { onHit: [{ vs: ["giant"], save: "str", dc: 15, condition: "prone" }] } }, set() {} }));
  assert.match(html, /On a failure/);
  assert.match(html, /aria-label="Remove this save"/);
  assert.match(html, /DC 15 or prone/);
});

await test("A workshop scroll holds the spell its entry names and is read by the scroll's rules; a spell row can use its item up, and the form has both.", async () => {
  const { ItemSpellsBlock, ScrollSpellField } = await import("../src/app/workshop/homebrew/ItemMagicFields.tsx");
  const entry = await brew("Scroll of Sparks", { itemKind: "gear", tags: ["consumable", "scroll"], scrollSpell: "Magic Missile" });
  assert.equal(entry.data.scrollSpell, "Magic Missile");
  // A fighter cannot read a wizard's spell: the scroll stays.
  carry([{ name: "Scroll of Sparks", qty: 1 }]);
  kit.freshTurn();
  const barred = await kit.onTurnOf(keeper.id, () => world.invoke("use_item", { characterId: keeper.id, item: "Scroll of Sparks" }));
  assert.equal(barred.ok, false, "a fighter read a scroll of Magic Missile, or the scroll held no spell");
  assert.equal(sheet().equipment.some((item) => item.name === "Scroll of Sparks"), true);
  // A bead that casts once and bursts.
  await brew("Bead of Embers", { itemKind: "magic_item", spells: [{ spell: "Burning Hands", charges: 0, level: 1, usesUp: true, bonusAction: true, attackBonus: 6 }] });
  carry([{ name: "Bead of Embers", qty: 1, equipped: true }]);
  kit.freshTurn();
  const burst = await kit.onTurnOf(keeper.id, () => world.invoke("use_item", { characterId: keeper.id, item: "Bead of Embers", spell: "Burning Hands" }));
  assert.equal(burst.ok, true, burst.error);
  assert.equal(sheet().equipment.some((item) => item.name === "Bead of Embers"), false, "the bead was not used up");
  const rows = renderToStaticMarkup(createElement(ItemSpellsBlock, { data: { spells: [{ spell: "Burning Hands", charges: 0, level: 1 }] }, set() {} }));
  for (const label of ["Used up when cast", "Cast as a bonus action", "Attack bonus"]) assert.match(rows, new RegExp(label), `the spell row has no "${label}"`);
  const picked = renderToStaticMarkup(createElement(ScrollSpellField, { data: { scrollSpell: "Magic Missile" }, set() {} }));
  assert.match(picked, /Magic Missile/);
  assert.match(picked, /aria-label="Remove Magic Missile"/);
});

await test("A copy of a published consumable runs as the item it started from: a renamed potion turns its drinker invisible, a copy saved before the field still cures as antitoxin, and a renamed flask is thrown in a fight.", async () => {
  const { RunsAsField } = await import("../src/app/workshop/homebrew/ItemMagicFields.tsx");
  await brew("Gloam Draught", { itemKind: "gear", runsAs: "Potion of Invisibility" });
  // Saved before runsAs: only where it was copied from.
  await brew("Snakeroot Tincture", { itemKind: "gear", copiedFrom: { name: "Antitoxin (vial)", source: "published" } });
  await brew("Ember Flask", { itemKind: "gear", runsAs: "Alchemist's Fire" });
  carry([{ name: "Gloam Draught", qty: 1 }, { name: "Snakeroot Tincture", qty: 1 }, { name: "Ember Flask", qty: 1 }]);
  world.patch(keeper.id, { conditions: [], conditionMeta: {} });
  kit.freshTurn();
  const drunk = await kit.onTurnOf(keeper.id, () => world.invoke("use_item", { characterId: keeper.id, item: "Gloam Draught" }));
  assert.equal(drunk.ok, true, drunk.error);
  assert.ok(sheet().conditions.includes("invisible"), "the renamed potion of invisibility did nothing");
  kit.freshTurn();
  const tincture = await kit.onTurnOf(keeper.id, () => world.invoke("use_item", { characterId: keeper.id, item: "Snakeroot Tincture" }));
  assert.equal(tincture.ok, true, tincture.error);
  assert.ok(sheet().conditions.includes("antitoxin"), "the old antitoxin copy gave no advantage against poison");
  kit.freshTurn();
  const thrown = await kit.onTurnOf(keeper.id, () => world.invoke("use_item", { characterId: keeper.id, item: "Ember Flask" }));
  assert.equal(thrown.ok, false, "the renamed alchemist's fire was used up in a fight instead of thrown");
  assert.match(thrown.error, /pc_attack/);
  // The form shows what it runs as, with a way to clear it.
  const html = renderToStaticMarkup(createElement(RunsAsField, { data: { runsAs: "Alchemist's Fire" }, set() {} }));
  assert.match(html, /Runs as/);
  assert.match(html, /aria-label="Remove Alchemist&#x27;s Fire"/);
});

await test("A workshop draught does what its \"When used\" says, as the potions do, and is used up; the form offers the effects with their numbers.", async () => {
  const { WhenUsedField } = await import("../src/app/workshop/homebrew/WhenUsedField.tsx");
  const { computeSheetDerived } = await import("../src/lib/srd/index.ts");
  const entry = await brew("Shadowmilk", { itemKind: "gear", tags: ["consumable", "potion"], whenUsed: { kind: "condition", condition: "invisible", minutes: 10 } });
  assert.deepEqual(entry.data.whenUsed, { kind: "condition", condition: "invisible", minutes: 10 });
  await brew("Ogre Broth", { itemKind: "gear", whenUsed: { kind: "giant", score: 23 } });
  await brew("Emberward Tonic", { itemKind: "magic_item", whenUsed: { kind: "resistance", type: "fire", minutes: 60 } });
  carry([{ name: "Shadowmilk", qty: 1 }, { name: "Ogre Broth", qty: 1 }, { name: "Emberward Tonic", qty: 1 }], { str: 10 });
  world.patch(keeper.id, { conditions: [], conditionMeta: {}, tempHp: 0, currentHp: 60 });
  for (const name of ["Shadowmilk", "Ogre Broth", "Emberward Tonic"]) {
    kit.freshTurn();
    const out = await kit.onTurnOf(keeper.id, () => world.invoke("use_item", { characterId: keeper.id, item: name }));
    assert.equal(out.ok, true, `${name}: ${out.error}`);
  }
  assert.ok(sheet().conditions.includes("invisible"), "the draught did not turn its drinker invisible");
  assert.equal(computeSheetDerived(sheet()).abilityMods.str, 6, "the broth did not set Strength 23");
  assert.deepEqual(sheet().equipment, [], "a draught was not used up");
  await world.invoke("apply_damage", { characterId: keeper.id, amount: 10, type: "fire", reason: "a fire bolt" });
  assert.equal(sheet().currentHp, 55, "the tonic gave no fire resistance");
  // A weapon is never drunk: its "When used" is dropped.
  const sword = await brew("Thirsty Sword", { itemKind: "weapon", weapon: LONGSWORD, whenUsed: { kind: "heroism" } });
  assert.equal(sword.data.whenUsed, undefined);
  const html = renderToStaticMarkup(createElement(WhenUsedField, { data: { whenUsed: { kind: "condition", condition: "hasted", minutes: 1 } }, set() {} }));
  for (const label of ["When used", "Condition", "Lasts \\(minutes\\)"]) assert.match(html, new RegExp(label), `the form has no "${label}"`);
});

await test("A workshop magic item tagged only a potion is drunk, and one tagged only a scroll is read by the scroll's rules, not kept.", async () => {
  await brew("Starlight Tonic", { itemKind: "magic_item", tags: ["potion"] });
  await brew("Scroll of Embers", { itemKind: "magic_item", tags: ["scroll"], scrollSpell: "Burning Hands" });
  carry([{ name: "Starlight Tonic", qty: 1 }, { name: "Scroll of Embers", qty: 1 }]);
  kit.freshTurn();
  const drunk = await kit.onTurnOf(keeper.id, () => world.invoke("use_item", { characterId: keeper.id, item: "Starlight Tonic" }));
  assert.equal(drunk.ok, true, drunk.error);
  assert.equal(sheet().equipment.some((item) => item.name === "Starlight Tonic"), false, "the homebrew magic potion was not drunk");
  // A fighter cannot read a wizard's spell; what refuses it is the scroll's rule, not that it is kept.
  kit.freshTurn();
  const read = await kit.onTurnOf(keeper.id, () => world.invoke("use_item", { characterId: keeper.id, item: "Scroll of Embers" }));
  assert.equal(read.ok, false);
  assert.doesNotMatch(read.error, /kept, not consumed/, "the homebrew magic scroll was refused as an item that is kept");
});

await test("A weapon's SRD base can be cleared in its form: \"None\" is offered once one is set, and the saved weapon keeps its numbers with no base.", async () => {
  const { WeaponBaseField, pickWeaponBase } = await import("../src/app/workshop/homebrew/WeaponBaseField.tsx");
  const built = pickWeaponBase({}, "Dagger");
  assert.equal(built.base, "Dagger");
  const cleared = pickWeaponBase({ ...built, damage: "1d6 piercing" }, "");
  assert.equal("base" in cleared, false, "None left the base in place");
  assert.equal(cleared.damage, "1d6 piercing", "clearing the base dropped the weapon's own numbers");
  const saved = await brew("Letter Opener Blade", { itemKind: "weapon", weapon: cleared });
  assert.equal(saved.data.weapon.base, undefined);
  const html = renderToStaticMarkup(createElement(WeaponBaseField, { weapon: built, onChange() {} }));
  assert.match(html, /Start from an SRD weapon/);
});

finish();
