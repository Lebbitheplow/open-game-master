// The pure half of the workshop's creator tools: Adjust on an item and a
// spell (src/lib/workshop/adjust-item-logic.ts, adjust-spell-logic.ts), a
// change asked for in words (describe-change-logic.ts), variants kept
// together (variants-logic.ts), a fight fitted to a party
// (fit-fight-logic.ts) and the ready-made starters (starters/): every one a
// fight, a shelf and a face the engine knows, in every language the app has.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { adjustEntry, baseOf, recipeOf } = await import("../src/lib/workshop/adjust-entry-logic.ts");
const { propertiesFor, suggestedItemName } = await import("../src/lib/workshop/adjust-item-logic.ts");
const { sizeForShape, spellArea, spellDamageTypes } = await import("../src/lib/workshop/adjust-spell-logic.ts");
const { normalizeHomebrewData } = await import("../src/lib/homebrew/gear.ts");
const { applyToMonster, pickedRecipe, readSuggestions, describeAsk } = await import("../src/lib/workshop/describe-change-logic.ts");
const { checkMonsterDraft } = await import("../src/lib/bestiary/monster-draft.ts");
const { CR_TABLE } = await import("../src/lib/bestiary/derive-cr.ts");
const { groupVariants } = await import("../src/lib/workshop/variants-logic.ts");
const { fitFight, remapExtras, remapSlots, FIT_MAX, FIT_WANTS } = await import("../src/lib/workshop/fit-fight-logic.ts");
const { evaluateEncounter, thresholdsForParty } = await import("../src/lib/srd/encounter-math.ts");
const { inWords, loadStarters } = await import("../src/lib/workshop/starters/index.ts");
const { resolveMonster } = await import("../src/lib/bestiary/index.ts");
const { sceneIds } = await import("../src/lib/ambience/catalog.ts");
const { npcRoleOptions } = await import("../src/lib/placeholders.ts");
const { normalizeNpcDraft, blankDraft } = await import("../src/lib/npcs/forge.ts");
const { matchGear } = await import("../src/lib/srd/adventuring-gear.ts");
const { weaponNamed } = await import("../src/lib/srd/weapons.ts");
const { SRD_ARMOR } = await import("../src/lib/srd/armor.ts");
const { parseRollTable, tableGaps } = await import("../src/lib/dm/roll-table-logic.ts");
const { TEMPLATE_HINT_MAX, TEMPLATE_MAX_ENEMIES, TEMPLATE_NAME_MAX, TEMPLATE_NOTES_MAX } = await import("../src/lib/dm/encounter-template-logic.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}
const t = (key, vars = {}) => key.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? `{${name}}`));
const kept = (kind, data) => {
  const out = normalizeHomebrewData(kind, data, "Longsword");
  assert.ok(out.data, out.error);
  return out.data;
};

const sword = { itemKind: "weapon", cost: "15 gp", weight: "3 lb.", desc: "", weapon: weaponNamed("Longsword") };
const fireball = {
  level: 3, school: "evocation", range: "150 feet", duration: "Instantaneous", casting_time: "1 action", components: "V, S, M",
  desc: "Each creature in a 20-foot-radius sphere must make a Dexterity saving throw. A target takes 8d6 fire damage on a failed save, or half as much damage on a successful one. The fire ignites flammable objects.",
  higher_level: "When you cast this spell using a spell slot of 4th level or higher, the damage increases by 1d6 for each slot level above 3rd.",
  mech: { attack: "save", save: "dex", half: true, area: true, areaShape: "sphere", areaFeet: 20, damageType: "fire", dice: { base: "8d6", baseLevel: 3, perSlotLevel: "1d6" } },
};

await test("A longsword made flaming deals the fire the engine rolls, says so, and is priced by its rarity.", () => {
  const out = adjustEntry("item", sword, { bonus: 1, property: { id: "elemental", type: "fire" } }, t);
  assert.equal(out.weaponRiders.bonus, 1);
  assert.deepEqual(out.weaponRiders.extra, [{ dice: "1d6", type: "fire" }]);
  assert.equal(out.rarity, "very rare");
  assert.equal(out.requiresAttunement, true);
  assert.equal(out.cost, "");
  assert.match(out.desc, /extra 1d6 fire damage/);
  const stored = kept("item", out);
  assert.deepEqual(stored.weaponRiders, out.weaponRiders, "the save dropped what the sword does");
  assert.deepEqual(stored.adjust, out.adjust, "the save dropped the picks");
  assert.equal(suggestedItemName("Longsword", { property: { id: "elemental", type: "fire" } }, t), "Flaming Longsword");
});

await test("Other picks are laid over the plain sword, never over the last result, and none put it back.", () => {
  const once = adjustEntry("item", sword, { bonus: 3 }, t);
  const twice = adjustEntry("item", kept("item", once), { bonus: 1 }, t);
  assert.equal(twice.weaponRiders.bonus, 1);
  assert.equal(twice.rarity, "uncommon");
  assert.equal(twice.desc.match(/bonus to attack/g).length, 1);
  const off = adjustEntry("item", twice, {}, t);
  assert.ok(!off.adjust && !off.adjustBase);
  assert.equal(off.cost, "15 gp");
  assert.equal(off.weaponRiders?.bonus, undefined);
});

await test("What the author changed by hand after adjusting stays through another adjustment.", () => {
  const once = adjustEntry("item", sword, { bonus: 1 }, t);
  const edited = { ...once, weight: "9 lb." };
  const again = adjustEntry("item", edited, { bonus: 2 }, t);
  assert.equal(again.weight, "9 lb.");
  assert.equal(again.weaponRiders.bonus, 2);
  assert.deepEqual(recipeOf("item", again), { bonus: 2 });
  assert.equal(baseOf(again).weight, "3 lb.");
});

await test("Only what means something is offered: no extra damage on a ring, no adamantine leather.", () => {
  assert.deepEqual(propertiesFor(sword), ["elemental", "bane"]);
  assert.deepEqual(propertiesFor({ wornOn: "ring" }), ["resistance"]);
  assert.deepEqual(propertiesFor({ armor: { category: "light" } }), ["resistance"]);
  assert.ok(propertiesFor({ armor: { category: "heavy" } }).includes("adamantine"));
});

await test("A potion or an arrow worn nowhere takes no bonus to AC and saves, and armour is a step rarer than a sword (SRD Armor, +1: rare).", () => {
  const potion = { itemKind: "gear", desc: "A red draught." };
  assert.deepEqual(propertiesFor(potion), []);
  assert.deepEqual(adjustEntry("item", potion, { bonus: 1 }, t).effects, undefined);
  assert.equal(adjustEntry("item", { armor: { category: "heavy", ac: 18 } }, { bonus: 1 }, t).rarity, "rare");
  assert.equal(adjustEntry("item", { armor: { category: "heavy", ac: 18 } }, { bonus: 3 }, t).rarity, "legendary");
  assert.equal(adjustEntry("item", { armor: { category: "shield", ac: 2 } }, { bonus: 1 }, t).rarity, "uncommon");
});

await test("A fireball turned to cold, a level up and into a cone says what it does, and the engine casts that.", () => {
  assert.deepEqual(spellDamageTypes(fireball), ["fire"]);
  assert.deepEqual(spellArea(fireball), { shape: "sphere", feet: 20 });
  const feet = sizeForShape({ shape: "sphere", feet: 20 }, "cone");
  const out = adjustEntry("spell", fireball, { damage: { from: "fire", to: "cold" }, level: 5, area: { shape: "cone", feet } }, t);
  assert.equal(out.mech.damageType, "cold");
  assert.equal(out.mech.dice.base, "10d6");
  assert.equal(out.mech.dice.baseLevel, 5);
  assert.equal(out.mech.areaShape, "cone");
  assert.match(out.desc, new RegExp(`${feet}-foot cone`));
  assert.match(out.desc, /10d6 cold damage/);
  assert.match(out.desc, /fire ignites/, "words that are not the damage are the author's");
  assert.match(out.higher_level, /6th level or higher.*above 5th/);
  assert.equal(out.range, `Self (${feet}-foot cone)`);
  const off = adjustEntry("spell", out, {}, t);
  assert.deepEqual(off.mech, fireball.mech);
  assert.equal(off.desc, fireball.desc);
});

const wolf = checkMonsterDraft({ name: "Frost Wolf", ac: 13, maxHp: 26, dexMod: 2, cr: 1, size: "Medium", type: "beast", speed: "40", attacks: [{ name: "Bite", toHit: 4, damage: "2d4+2", type: "piercing", mode: "melee", reach: 5 }], traits: ["Frostbite: Its Bite leaves frostbite."] }).draft;
const help = { rungs: CR_TABLE.map((row) => row.cr), sizeOf: () => null };

await test("A change asked for in words comes back as picks this creature can take; anything else is left out.", () => {
  const ask = describeAsk({ kind: "monster", draft: wolf }, "make it a swamp version", "high fantasy");
  assert.match(ask, /Frost Wolf/);
  assert.match(ask, /make it a swamp version$/);
  const reply = JSON.stringify({ asked: "a swamp version", strength: "tougher", damage_to: "moonlight", theme: "none", name: "Bog Wolf", look: "Moss hangs from it.", renames: [{ from: "bite", to: "Gnaw" }, { from: "Claw", to: "Rake" }], trait: { name: "Mire Step", text: "Mud does not slow it." } });
  const found = readSuggestions({ kind: "monster", draft: wolf }, `Sure! ${reply}`, help);
  assert.deepEqual(found.map((entry) => entry.id), ["name", "cr", "rename:bite", "trait:mire step", "desc"]);
  assert.deepEqual(pickedRecipe({}, found), { cr: 2 });
  const out = applyToMonster(wolf, found);
  assert.equal(out.name, "Bog Wolf");
  assert.equal(out.stats.attacks[0].name, "Gnaw");
  assert.deepEqual(out.stats.traits, ["Frostbite: Its Gnaw leaves frostbite.", "Mire Step: Mud does not slow it."]);
  const ids = (subject, answer) => (readSuggestions(subject, JSON.stringify(answer), { ...help, sizeOf: () => 40 }) ?? []).map((entry) => entry.id);
  const monster = { kind: "monster", draft: wolf };
  assert.deepEqual(pickedRecipe({}, readSuggestions(monster, '{"strength":"boss (the leader)"}', help)), { role: "boss" }, "an option comes back with its explanation");
  assert.deepEqual(ids(monster, { strength: "the same", damage_to: "none", theme: "none", trait: { name: "Frostbite", text: "Again." } }), [], "nothing asked for, or had already, is no change");
  assert.deepEqual(ids(monster, { trait: { name: "Chill", text: "It deals 99 damage." } }), [], "a number nobody balanced");
  assert.deepEqual(ids({ kind: "item", name: "Longsword", data: sword }, { property: "bane", elemental_type: "none", bane_type: "dragon", bonus: "none" }), ["property"]);
  assert.deepEqual(ids({ kind: "item", name: "Longsword", data: sword }, { property: "silent", bonus: 2 }), ["bonus"], "a sword is not quiet to wear");
  assert.deepEqual(ids({ kind: "spell", name: "Fireball", data: fireball }, { damage_to: "cold", level: "3", shape: "cone" }), ["damage", "area"], "the level it has already is no change");
  assert.equal(readSuggestions({ kind: "monster", draft: wolf }, "I cannot do that.", help), null);
  assert.equal(readSuggestions({ kind: "monster", draft: wolf }, "{}", help), null);
});

await test("Variants sit under what they were made from; one copy of a book's creature is no family, and a ring does not hang.", () => {
  const row = (slug, base) => ({ slug, base });
  const read = (entry) => entry;
  const groups = groupVariants([row("archer", { slug: "goblin", name: "Goblin" }), row("goblin", null), row("owl", { name: "Owlbear" }), row("w1", { name: "Wolf" }), row("w2", { name: "wolf" }), row("boss", { slug: "archer", name: "Goblin Archer" })], read);
  assert.deepEqual(groups.map((group) => [group.title, group.rows.map((entry) => entry.row.slug)]), [[null, ["goblin", "archer", "boss"]], [null, ["owl"]], ["Wolf", ["w1", "w2"]]]);
  const ring = groupVariants([row("a", { slug: "b", name: "B" }), row("b", { slug: "a", name: "A" })], read);
  assert.equal(ring.flatMap((group) => group.rows).length, 2);
});

await test("A fight fitted to another party lands in the band asked for, by numbers first and by tougher creatures only when numbers cannot.", () => {
  const goblins = [{ cr: 0.25, count: 4, scales: true, fixed: false }, { cr: 0.5, count: 1, scales: true, fixed: false }];
  for (const want of FIT_WANTS) {
    for (const level of [1, 3, 5, 9]) {
      const levels = [level, level, level, level];
      const plan = fitFight(goblins, levels, want);
      assert.ok(plan.fits, `${want} at level ${level}`);
      const crs = plan.lines.flatMap((line) => Array.from({ length: line.count }, () => line.cr));
      assert.ok(crs.length <= FIT_MAX);
      const found = evaluateEncounter(levels, crs);
      assert.equal(found.adjustedXp, plan.adjustedXp);
      assert.ok(found.adjustedXp >= thresholdsForParty(levels)[want] || want === "easy");
    }
  }
  const same = fitFight(goblins, [2, 2, 2, 2], "hard");
  assert.deepEqual(same.lines.map((line) => line.cr), [0.25, 0.5], "a creature was made over where one more or less would do");
  const person = fitFight([{ cr: 3, count: 1, scales: false, fixed: true }], [12, 12, 12, 12], "hard");
  assert.deepEqual([person.lines[0], person.fits], [{ count: 1, cr: 3 }, false]);
});

await test("A fight's plan follows its creatures: the third goblin keeps its name, one that is gone takes its own with it.", () => {
  const more = remapSlots([2, 1], [4, 1]);
  assert.deepEqual([0, 1, 2].map(more), [0, 1, 4]);
  const fewer = remapSlots([3, 1], [1, 1]);
  assert.deepEqual([0, 1, 2, 3, 9].map(fewer), [0, -1, -1, 1, -1]);
  assert.deepEqual(remapExtras({ overrides: [{ slot: 3, name: "Grix" }], hidden: [0, 2] }, fewer), { overrides: [{ slot: 1, name: "Grix" }], hidden: [0] });
});

const starters = await loadStarters("en");

await test("Every ready-made fight is fought by creatures this server has, on ground it can draw, and is fair at its level.", () => {
  for (const fight of starters.fight) {
    const crs = fight.enemies.flatMap(({ monster, count }) => {
      const found = resolveMonster(monster, { genre: "high_fantasy" });
      assert.ok(found, `${fight.id}: ${monster}`);
      return Array.from({ length: count }, () => found.stats.cr);
    });
    assert.ok(crs.length <= TEMPLATE_MAX_ENEMIES, fight.id);
    assert.ok(["medium", "hard"].includes(evaluateEncounter(Array(4).fill(fight.level), crs).verdict), `${fight.id} is not fair at level ${fight.level}`);
    assert.ok(sceneIds().includes(fight.scene), `${fight.id}: ${fight.scene}`);
  }
});

await test("Every ready-made person is one the Cast keeps as written, and fights with a stat block that exists.", () => {
  const roles = npcRoleOptions("high_fantasy").map((role) => role.id);
  for (const person of starters.person) {
    assert.ok(roles.includes(person.role), `${person.id}: ${person.role}`);
    if (person.statBlock) assert.ok(resolveMonster(person.statBlock, { genre: "high_fantasy" }), `${person.id}: ${person.statBlock}`);
    const goals = { scene: person.scene, session: { text: person.session, progress: 0, target: 3 }, ambition: person.ambition };
    const { draft } = normalizeNpcDraft({ ...blankDraft(), name: "Someone", role: person.role, attitude: person.attitude, trait: person.trait, personality: person.personality, goals });
    assert.deepEqual([draft.trait, draft.goals, draft.personality, draft.attitude], [person.trait, goals, person.personality, person.attitude]);
  }
});

await test("Every ready-made shop sells things the rules know, and every ready-made table rolls with no gaps.", () => {
  for (const shop of starters.shop) {
    for (const line of shop.stock) assert.ok(matchGear(line.itemName) || weaponNamed(line.itemName) || SRD_ARMOR.some((row) => row.name === line.itemName), `${shop.id}: ${line.itemName}`);
  }
  for (const table of starters.table) {
    const entries = parseRollTable(table.rows.join("\n"));
    assert.equal(entries.length, table.rows.length, table.id);
    const gaps = tableGaps(entries);
    assert.deepEqual([gaps.uncovered, gaps.overlapping], [[], []], table.id);
  }
});

// Every string a reader sees, as the languages key it.
function shown(all) {
  const found = new Set();
  inWords(all, new Proxy({}, { get: (_, key) => (typeof key === "string" && found.add(key), undefined) }));
  return found;
}

await test("The starters are whole in every language, keep the names the engine reads, and fit the fields they fill.", async () => {
  const english = shown(starters);
  for (const locale of ["fr", "de", "es", "tr", "ru", "zh"]) {
    const words = JSON.parse(fs.readFileSync(new URL(`../src/lib/workshop/starters/${locale}.json`, import.meta.url), "utf8"));
    assert.deepEqual([...english].filter((key) => !words[key]), [], `${locale} lacks these`);
    assert.deepEqual(Object.keys(words).filter((key) => !english.has(key)), [], `${locale} has words nothing shows`);
  }
  for (const locale of ["en", "fr", "de", "es", "tr", "ru", "zh"]) {
    const all = await loadStarters(locale);
    all.fight.forEach((fight, index) => {
      assert.deepEqual([fight.enemies, fight.scene], [starters.fight[index].enemies, starters.fight[index].scene], `${locale} ${fight.id}`);
      assert.ok(fight.name.length <= TEMPLATE_NAME_MAX && fight.notes.length <= TEMPLATE_NOTES_MAX && fight.battlefield.length <= TEMPLATE_HINT_MAX, `${locale} ${fight.id} is too long`);
    });
    all.person.forEach((person, index) => {
      assert.equal(person.role, starters.person[index].role);
      assert.ok(person.trait.length <= 200 && person.scene.length <= 200 && person.session.length <= 200 && person.ambition.length <= 300, `${locale} ${person.id} is too long`);
      if (locale !== "en") assert.notEqual(person.scene, starters.person[index].scene, `${locale} ${person.id} wants in English`);
    });
    all.shop.forEach((shop, index) => assert.deepEqual([shop.kind, shop.size, shop.stock], [starters.shop[index].kind, starters.shop[index].size, starters.shop[index].stock]));
    for (const table of all.table) assert.equal(parseRollTable(table.rows.join("\n")).length, table.rows.length, `${locale} ${table.id}`);
  }
});

console.log(`${passed} passed`);
