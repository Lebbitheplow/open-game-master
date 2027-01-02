// Homebrew gear: the structured half of a homebrew entry, normalized into
// the SRD shapes the engines already read, and the snapshot a sheet's
// equipment line carries. See docs/workshop-parity-audit.md phase 11.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const {
  describeHomebrew,
  gearFromHomebrewData,
  normalizeArmor,
  normalizeEffects,
  normalizeHomebrewData,
  normalizeSpellMech,
  normalizeWeapon,
} = await import("../src/lib/homebrew/gear.ts");
const { computeArmorClass } = await import("../src/lib/srd/armor.ts");
const { magicItemRiders, effectiveAbilities } = await import("../src/lib/srd/magic-items.ts");
const { resolveAttackWeapon, weaponAttackProfile } = await import("../src/lib/dm/attack-logic.ts");
const { itemMechanicsOf } = await import("../src/lib/workshop/catalog-mechanics.ts");
const { magicWeaponOfRow } = await import("../src/lib/dm/gear-attack.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
}

await test("a weapon needs damage the table can roll", () => {
  assert.ok("error" in normalizeWeapon({}, "Stick"));
  const bad = normalizeWeapon({ damage: "2dx slashing" }, "Stick");
  assert.ok("error" in bad);
  assert.ok(bad.error.includes("2dx"));
  const good = normalizeWeapon(
    { category: "martial", kind: "melee", damage: "1d10 slashing", properties: ["heavy", "reach", "nonsense"], rangeFt: 0 },
    "Glaive of Marr",
  );
  assert.ok("data" in good);
  assert.deepEqual(good.data, {
    name: "Glaive of Marr",
    category: "martial",
    kind: "melee",
    damage: "1d10 slashing",
    properties: ["heavy", "reach"],
  });
});

await test("armour is clamped to what the engine can wear", () => {
  assert.ok("error" in normalizeArmor({ category: "light" }, "Vest"));
  assert.ok("error" in normalizeArmor({ category: "light", baseAc: 30 }, "Vest"));
  assert.ok("error" in normalizeArmor({ category: "shield", baseAc: 9 }, "Wall"));
  const medium = normalizeArmor({ category: "medium", baseAc: 14, dexCap: 2, weightLb: 20 }, "Scale");
  assert.ok("data" in medium);
  assert.equal(medium.data.dexCap, 2);
  const heavy = normalizeArmor({ category: "heavy", baseAc: 17, dexCap: 5, strengthRequirement: 15, stealthDisadvantage: true }, "Plate");
  assert.ok("data" in heavy);
  assert.equal(heavy.data.dexCap, 0, "heavy armour lets no DEX through whatever was typed");
  assert.equal(heavy.data.strengthRequirement, 15);
  const light = normalizeArmor({ category: "light", baseAc: 12, dexCap: 2 }, "Leather");
  assert.ok("data" in light);
  assert.equal(light.data.dexCap, undefined, "light armour lets all DEX through");
});

await test("effects keep the magic-items vocabulary and drop what they cannot read", () => {
  const effects = normalizeEffects([
    { kind: "ac_bonus", amount: 1 },
    { kind: "ac_bonus", amount: 0 },
    { kind: "save_bonus", amount: 99 },
    { kind: "set_ability", ability: "str", score: 19 },
    { kind: "set_ability", ability: "luck", score: 19 },
    { kind: "resistance", types: ["Fire", "fire", "cold"] },
    { kind: "teleport" },
    "nope",
  ]);
  assert.deepEqual(effects, [
    { kind: "ac_bonus", amount: 1 },
    { kind: "save_bonus", amount: 3 },
    { kind: "set_ability", ability: "str", score: 19 },
    { kind: "set_ability", ability: "str", score: 19 },
    { kind: "resistance", types: ["fire", "cold"] },
  ]);
});

await test("an item entry normalizes by kind and the snapshot only exists when it means something", () => {
  const gearOnly = normalizeHomebrewData("item", { desc: "A rope.", itemKind: "gear", weight: 10 }, "Silk rope");
  assert.ok("data" in gearOnly);
  assert.equal(gearOnly.data.weight, 10);
  assert.equal(gearOnly.data.weapon, undefined);
  const snapshot = gearFromHomebrewData("Silk rope", gearOnly.data);
  assert.deepEqual(snapshot, { weight: 10 });
  assert.equal(gearFromHomebrewData("Rope", { desc: "A rope." }), null);

  const weapon = normalizeHomebrewData(
    "item",
    { itemKind: "weapon", weapon: { damage: "1d8 piercing", kind: "ranged", rangeFt: 80 } },
    "Bone bow",
  );
  assert.ok("data" in weapon);
  const bow = gearFromHomebrewData("Bone bow", weapon.data);
  assert.equal(bow.weapon.damage, "1d8 piercing");
  assert.equal(bow.weapon.rangeFt, 80);

  const refused = normalizeHomebrewData("item", { itemKind: "weapon", weapon: { damage: "lots" } }, "Bad");
  assert.ok("error" in refused);
});

await test("a magic weapon's riders, spells, checks and curse ride on the snapshot in the engine's words", () => {
  const blade = normalizeHomebrewData(
    "item",
    {
      itemKind: "magic_item",
      requiresAttunement: true,
      weapon: { category: "martial", kind: "melee", damage: "1d8 slashing", properties: ["versatile"] },
      weaponRiders: { bonus: 2, extra: [{ dice: "2d6", type: "fire" }] },
      charges: { max: 7, regain: "1d6+1", lastChargeD20: true },
      spells: [{ spell: "Fireball", charges: 3, level: 3, dc: 15 }],
      checks: { skillBonus: { intimidation: 2 } },
      attunedBy: { text: "a paladin", classes: ["paladin"] },
      cursed: true,
    },
    "Cinderbrand",
  );
  assert.ok("data" in blade, JSON.stringify(blade));
  const gear = gearFromHomebrewData("Cinderbrand", blade.data);
  assert.deepEqual(gear.def.base, { kind: "weapon", name: "Cinderbrand" });
  assert.equal(gear.def.weapon.bonus, 2);
  assert.deepEqual(gear.def.weapon.extra, [{ dice: "2d6", type: "fire" }]);
  assert.equal(gear.def.charges.regain, "1d6+1");
  assert.equal(gear.def.cursed, true);
  assert.equal(gear.spells[0].spell, "Fireball");
  assert.equal(gear.checks.skillBonus.intimidation, 2);
  assert.deepEqual(gear.magic.attunedBy.classes, ["paladin"]);

  for (const bad of [
    { weaponRiders: { extra: [{ dice: "2d6x", type: "fire" }] } },
    { spells: [{ spell: "", charges: 1, level: 1 }] },
    { checks: { skillBonus: { juggling: 2 } } },
    { attunedBy: { text: "a pirate", classes: ["pirate"] } },
  ]) {
    assert.ok("error" in normalizeHomebrewData("item", { itemKind: "magic_item", ...bad }, "Bad"), JSON.stringify(bad));
  }
  // A bonus past the published legends' +4 is pulled to it, not refused.
  const loud = normalizeHomebrewData("item", { itemKind: "magic_item", weaponRiders: { bonus: 9 } }, "Loud");
  assert.equal(loud.data.weaponRiders.bonus, 4);
});

await test("a magic item carries its effects and attunement into the snapshot", () => {
  const ring = normalizeHomebrewData(
    "item",
    {
      itemKind: "magic_item",
      rarity: "rare",
      requiresAttunement: true,
      effects: [{ kind: "ac_bonus", amount: 1 }, { kind: "save_bonus", amount: 1 }],
      charges: { max: 3, recharge: "dawn" },
    },
    "Ring of the Marsh",
  );
  assert.ok("data" in ring);
  // The old form's "recharge: dawn" is stored as the engine's own rule: every
  // charge back at dawn (src/lib/srd/magic-gear.ts ChargeRule).
  assert.deepEqual(ring.data.charges, { max: 3, regain: "all" });
  const gear = gearFromHomebrewData("Ring of the Marsh", ring.data);
  assert.equal(gear.magic.requiresAttunement, true);
  assert.equal(gear.magic.effects.length, 2);
  // The charges ride on the sheet's line, where use_item counts them; they
  // used to be dropped from the snapshot.
  assert.deepEqual(gear.def.charges, { max: 3, regain: "all" });
  assert.ok(describeHomebrew("item", ring.data).includes("AC +1"));
  assert.ok(describeHomebrew("item", ring.data).includes("attunement"));
});

await test("the armour engine reads a snapshotted homebrew armour as it reads SRD plate", () => {
  const plate = normalizeArmor({ category: "heavy", baseAc: 19, strengthRequirement: 17, stealthDisadvantage: true, weightLb: 70 }, "Marrow harness");
  assert.ok("data" in plate);
  const worn = computeArmorClass({
    equipment: [{ name: "Marrow harness", equipped: true, gear: { armor: plate.data } }],
    armorProfs: ["heavy"],
    dexMod: 3,
    abilityMods: { con: 2, wis: 1 },
    strength: 18,
    unarmored: null,
  });
  assert.equal(worn.ac, 19, "heavy armour ignores DEX and takes the homebrew base");
  assert.equal(worn.armorName, "Marrow harness");
  assert.equal(worn.stealthDisadvantage, true);
  // A name the SRD would never match still gets its class from the snapshot.
  const bare = computeArmorClass({
    equipment: [{ name: "Marrow harness", equipped: true }],
    armorProfs: ["heavy"],
    dexMod: 3,
    abilityMods: { con: 2, wis: 1 },
    strength: 18,
    unarmored: null,
  });
  assert.equal(bare.armorName, null, "without the snapshot the name means nothing");
});

await test("the magic-item engine reads snapshotted effects, and attunement gates them", () => {
  const magic = { requiresAttunement: true, effects: [{ kind: "ac_bonus", amount: 2 }, { kind: "set_ability", ability: "con", score: 19 }] };
  const unattuned = magicItemRiders([{ name: "Amulet of the Fen", gear: { magic } }]);
  assert.equal(unattuned.acBonus, 0);
  const attuned = magicItemRiders([{ name: "Amulet of the Fen", attuned: true, gear: { magic } }]);
  assert.equal(attuned.acBonus, 2);
  assert.deepEqual(attuned.sources, ["Amulet of the Fen"]);
  const abilities = effectiveAbilities(
    { str: 10, dex: 10, con: 12, int: 10, wis: 10, cha: 10 },
    [{ name: "Amulet of the Fen", attuned: true, gear: { magic } }],
  );
  assert.equal(abilities.con, 19);
});

await test("the attack profile picks a snapshotted homebrew weapon over the SRD table", () => {
  const weapon = normalizeWeapon({ category: "martial", kind: "melee", damage: "2d4 slashing", properties: ["finesse"] }, "Dagger of Thorns");
  assert.ok("data" in weapon);
  const equipment = [{ name: "Dagger of Thorns", qty: 1, gear: { weapon: weapon.data } }];
  // Named: the carried item's own block wins over the SRD dagger its name
  // resembles, and a word of its name is no carried weapon.
  const named = resolveAttackWeapon(equipment, ["martial"], "dagger of thorns");
  assert.equal(named.srd.damage, "2d4 slashing");
  assert.equal(resolveAttackWeapon(equipment, ["martial"], "dagger").carried, false);
  // Unnamed: the best carried weapon is the homebrew one.
  const best = resolveAttackWeapon(equipment, ["martial"], undefined);
  assert.equal(best.displayName, "Dagger of Thorns");
  assert.equal(best.srd.damage, "2d4 slashing");
});

await test("a spell entry keeps its block only when it is one the engine can run", () => {
  assert.equal(normalizeSpellMech({ resolution: "fireworks" }), null);
  const saved = normalizeSpellMech({ resolution: "save", save: "dex", halfOnSave: true, damageType: "Fire" });
  assert.deepEqual(saved, { resolution: "save", save: "dex", halfOnSave: true, damageType: "fire" });
  const refused = normalizeHomebrewData("spell", { desc: "Boom.", mech: { resolution: "save" } }, "Boom");
  assert.ok("error" in refused);
  const fine = normalizeHomebrewData(
    "spell",
    { desc: "Each creature in a 20-foot radius takes 3d6 fire damage.", level: "2", school: "Evocation", classes: ["Wizard"], mech: saved },
    "Marsh fire",
  );
  assert.ok("data" in fine);
  assert.equal(fine.data.level, 2);
  assert.equal(fine.data.school, "evocation");
  assert.deepEqual(fine.data.classes, ["wizard"]);
  assert.equal(fine.data.casting_time, "1 action");
  assert.ok(describeHomebrew("spell", fine.data).includes("level 2"));
});

await test("character options keep the fields the builder reads", () => {
  const background = normalizeHomebrewData(
    "background",
    { desc: "Raised on the salt flats.", skill_proficiencies: "Survival, Athletics", feature: "Salt Lore" },
    "Salter",
  );
  assert.ok("data" in background);
  assert.equal(background.data.skill_proficiencies, "Survival, Athletics");
  const race = normalizeHomebrewData(
    "race",
    { desc: "Marsh folk.", speed: { walk: 35 }, asi: [{ attributes: ["Dexterity"], value: 2 }, { attributes: [], value: 1 }] },
    "Fenborn",
  );
  assert.ok("data" in race);
  assert.deepEqual(race.data.speed, { walk: 35 });
  assert.equal(race.data.asi.length, 1);
  const archetype = normalizeHomebrewData(
    "archetype",
    { desc: "A ranger of the reeds.", classSlug: "Ranger", levels: { 3: [{ n: "Reed Walker", d: "Ignore marsh terrain." }], 99: [{ n: "Nope" }] } },
    "Fen Warden",
  );
  assert.ok("data" in archetype);
  assert.equal(archetype.data.classSlug, "ranger");
  assert.deepEqual(Object.keys(archetype.data.levels), ["3"]);
  assert.ok(describeHomebrew("archetype", archetype.data).includes("ranger"));
});

await test("an item's Heals is a number or dice, checked when saved and carried on the snapshot", () => {
  const bread = normalizeHomebrewData("item", { desc: "Warm bread.", itemKind: "gear", tags: ["food"], heals: "5" }, "Baker's Bread");
  assert.ok("data" in bread);
  assert.equal(bread.data.heals, "5");
  assert.deepEqual(gearFromHomebrewData("Baker's Bread", bread.data), { tags: ["food"], heals: "5" });
  const tonic = normalizeHomebrewData("item", { desc: "A tonic.", itemKind: "magic_item", heals: "2d4+2" }, "Tonic");
  assert.equal(gearFromHomebrewData("Tonic", tonic.data).heals, "2d4+2");
  for (const bad of ["five", "0", "1d4-9", "20d10"]) {
    const result = normalizeHomebrewData("item", { desc: "x", itemKind: "gear", heals: bad }, "Bad");
    assert.ok("error" in result && /^Heals:/.test(result.error), bad);
  }
  // A weapon or a suit is never eaten: its heal is dropped, not refused.
  const sword = normalizeHomebrewData("item", { desc: "x", itemKind: "weapon", weapon: { category: "martial", kind: "melee", damage: "1d8 slashing" }, heals: "5" }, "Sword");
  assert.equal(sword.data.heals, undefined);
  // A row stored before the check with dice nothing rolls heals nothing.
  assert.equal(gearFromHomebrewData("Old", { desc: "x", heals: "lots" }), null);
});

await test("a workshop weapon keeps the SRD weapon it was built on, and training and worn riders read it", () => {
  // Started from the table's dagger in the form, renamed.
  const blade = normalizeHomebrewData("item", { desc: "x", itemKind: "weapon", weapon: { base: "Dagger", category: "simple", kind: "melee", damage: "1d4 piercing", properties: ["finesse", "light", "thrown"], rangeFt: 20 } }, "Moonsilver Dagger");
  assert.equal(blade.data.weapon.base, "Dagger");
  assert.equal(blade.data.weapon.name, "Moonsilver Dagger");
  // A name no table holds is no base.
  const odd = normalizeWeapon({ base: "Moonblade", damage: "1d6 slashing" }, "Moon");
  assert.equal(odd.data.base, undefined);
  const gear = gearFromHomebrewData("Moonsilver Dagger", blade.data);
  const equipment = [{ name: "Moonsilver Dagger", qty: 1, gear }];
  const derived = { abilityMods: { str: 0, dex: 3, con: 0, int: 2, wis: 0, cha: 0 }, proficiencyBonus: 2 };
  // A wizard trained with daggers only, not simple weapons.
  const resolved = resolveAttackWeapon(equipment, ["daggers", "darts", "slings", "quarterstaffs", "light crossbows"], "Moonsilver Dagger");
  const profile = weaponAttackProfile(derived, ["daggers", "darts", "slings", "quarterstaffs", "light crossbows"], resolved);
  assert.equal(profile.toHit, 5);
  assert.equal(profile.base, "Dagger");
  // Bracers of Archery's +2 rides a homebrew longbow.
  const bow = normalizeHomebrewData("item", { desc: "x", itemKind: "weapon", weapon: { base: "Longbow", category: "martial", kind: "ranged", damage: "1d8 piercing", properties: ["ammunition", "heavy", "two-handed"], rangeFt: 150, longRangeFt: 600 } }, "Elmwood Bow");
  const bowLine = [{ name: "Elmwood Bow", qty: 1, gear: gearFromHomebrewData("Elmwood Bow", bow.data) }];
  const shot = weaponAttackProfile(derived, [], resolveAttackWeapon(bowLine, [], "Elmwood Bow"), { worn: [{ weapons: ["longbow", "shortbow"], ranged: true, damage: 2, proficient: true }] });
  assert.equal(shot.toHit, 5);
  assert.match(shot.damageExpression, /\+5$/);
  // A copy of a published weapon keeps its row as its base.
  const copied = itemMechanicsOf({ name: "Longsword", source: "srd", data: {} });
  const copy = normalizeHomebrewData("item", { desc: "x", ...copied }, "Dawnsteel Blade");
  assert.equal(copy.data.weapon.base, "Longsword");
});

await test("a magic weapon's long range alone reaches the attack", () => {
  const data = normalizeHomebrewData("item", { desc: "x", itemKind: "magic_item", weapon: { base: "Longbow", category: "martial", kind: "ranged", damage: "1d8 piercing", properties: ["ammunition"], rangeFt: 150, longRangeFt: 600 }, weaponRiders: { longRangeFt: 900 } }, "Farshot Bow");
  assert.ok("data" in data);
  const gear = gearFromHomebrewData("Farshot Bow", data.data);
  const { srd } = magicWeaponOfRow({ name: "Farshot Bow", qty: 1, gear });
  assert.equal(srd.longRangeFt, 900);
  assert.equal(srd.rangeFt, 150);
});

await test("a workshop magic item is magic to what senses it and to found loot, and its curse shows on the sheet", async () => {
  const { isMagicItem } = await import("../src/lib/srd/magic-items.ts");
  const { itemStatus } = await import("../src/components/sheet/sheet-state.ts");
  const data = normalizeHomebrewData("item", { desc: "x", itemKind: "magic_item", requiresAttunement: true, cursed: true, effects: [{ kind: "ac_bonus", amount: 1 }] }, "Grasping Ring");
  const ring = { name: "Grasping Ring", qty: 1, attuned: true, gear: gearFromHomebrewData("Grasping Ring", data.data) };
  assert.equal(isMagicItem(ring), true);
  assert.equal(isMagicItem({ name: "Rope", qty: 1 }), false);
  assert.equal(isMagicItem({ name: "Cloak of Protection", qty: 1 }), true);
  const sheet = { id: "s", name: "Keeper", class: "fighter", level: 5, equipment: [ring], conditions: [], abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } };
  assert.equal(itemStatus((text) => text, sheet, ring).cursed, true, "the cursed workshop ring had no badge");
});

await test("a weapon's save on a hit, wound and oath survive the save and reach the attack", async () => {
  const { gearProfileParts } = await import("../src/lib/dm/gear-attack.ts");
  // A copy of Giant Slayer carries its prone save.
  const copied = itemMechanicsOf({ name: "Giant Slayer", source: "srd", data: {} });
  assert.deepEqual(copied.weaponRiders.onHit, [{ vs: ["giant"], save: "str", dc: 15, condition: "prone" }]);
  const copy = normalizeHomebrewData("item", { desc: "x", ...copied }, "Titan's Bane");
  assert.ok("data" in copy, copy.error);
  assert.deepEqual(copy.data.weaponRiders.onHit, copied.weaponRiders.onHit, "the copy lost its save on a hit");
  const gear = gearFromHomebrewData("Titan's Bane", copy.data);
  const row = { name: "Titan's Bane", qty: 1, attuned: true, gear };
  const { gear: weaponGear } = magicWeaponOfRow(row);
  assert.deepEqual(gearProfileParts(weaponGear, "Titan's Bane", "slashing").fields.gearOnHit, copied.weaponRiders.onHit);
  // A Sword of Wounding's wound and an Oathbow's oath, carried by a copy.
  const wounding = normalizeHomebrewData("item", { desc: "x", ...itemMechanicsOf({ name: "Sword of Wounding", source: "srd", data: {} }) }, "Bleeding Edge");
  assert.equal(wounding.data.weaponRiders.wounds, true);
  const oath = normalizeHomebrewData("item", { desc: "x", ...itemMechanicsOf({ name: "Oathbow", source: "srd", data: {} }) }, "Vowstring");
  assert.equal(oath.data.weaponRiders.oath, true);
  // A condition no rule names is refused, not kept.
  const bad = normalizeHomebrewData("item", { desc: "x", itemKind: "magic_item", weapon: { category: "martial", kind: "melee", damage: "1d8 slashing" }, weaponRiders: { onHit: [{ save: "str", dc: 15, condition: "sleepy" }] } }, "Odd");
  assert.ok("error" in bad);
});

await test("a copy whose author took the published item's spells, checks, heal or weapon off keeps them off, saved with its Runs as or before it", async () => {
  const { itemSpellsOfRow } = await import("../src/lib/srd/item-spells.ts");
  const { checkRidersOf, itemCheckRiders } = await import("../src/lib/srd/item-check-riders.ts");
  const { healsOf, itemTags } = await import("../src/lib/srd/item-tags.ts");
  const { matchWeapon } = await import("../src/lib/srd/weapons.ts");
  const { consumableEffect, itemUseProblem } = await import("../src/lib/dm/item-logic.ts");
  for (const legacy of [false, true]) {
    const copy = (name, from, data) => ({
      name, qty: 1, slug: `homebrew:${name}`, equipped: true, attuned: true,
      gear: gearFromHomebrewData(name, { ...data, copiedFrom: { name: from, source: "published" }, ...(legacy ? {} : { runsAs: from }) }),
    });
    const wand = copy("Wand of Sparks", "Wand of Magic Missiles", { itemKind: "magic_item" });
    assert.deepEqual(itemSpellsOfRow(wand), [], "a wand copy with its spells removed still cast the published wand's");
    const gloves = copy("Quiet Gloves", "Gloves of Thievery", { itemKind: "magic_item", wornOn: "hands" });
    assert.equal(checkRidersOf(gloves), null);
    assert.equal(itemCheckRiders([gloves], "sleight_of_hand").bonus, 0, "gloves with their checks cleared still gave +5");
    const opener = copy("Letter Opener", "Dagger", { itemKind: "gear" });
    assert.equal(matchWeapon(opener), null, "a dagger copy made plain gear is still a dagger");
    assert.doesNotMatch(itemUseProblem(opener)?.error ?? "", /weapon/);
    if (!legacy) {
      // Saved with the Heals field, its heal is what that field says.
      const tonic = copy("Plain Tonic", "Potion of Healing", { itemKind: "magic_item" });
      assert.equal(itemTags(tonic).includes("healing_potion"), false, "a potion copy with Heals cleared is still a healing potion");
      assert.equal(healsOf(tonic), null);
      assert.deepEqual(consumableEffect(tonic), { kind: "generic" });
      assert.equal(itemUseProblem(tonic), null, "the cleared potion copy is no longer drunk as a potion");
    }
  }
});

console.log(`test-homebrew-gear: ${passed} passed`);
