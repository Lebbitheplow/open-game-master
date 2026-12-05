// Potions and scrolls do what the SRD says when they are used up, through
// use_item, applied by the engine.
//
// SRD 5.1, Potions: Vitality removes all exhaustion and cures poison and
// disease (it restores no hit points of its own); Elixir of Health cures
// disease and removes the blinded, deafened, paralyzed and poisoned
// conditions, and leaves exhaustion alone; Heroism grants 10
// temporary hit points and the bless spell for an hour; Giant Strength sets
// Strength to the giant's score for an hour; Invisibility makes the drinker
// invisible for an hour; Resistance grants resistance to one damage type
// for an hour. Spell Scroll: a spell on the reader's class list can be read
// and cast without a slot; one above the level they can cast needs a check
// with their spellcasting ability, DC 10 + its level, or the scroll is lost;
// a spell off their class list is unintelligible, and the scroll stays.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { abilityMod, suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-consumables");
const world = await openWorld();
const { computeSheetDerived } = await import("../src/lib/srd/index.ts");

const drinker = world.addHero({ class: "fighter", level: 5, maxHp: 44, abilities: { str: 10 } });
const sheet = () => world.sheet(drinker.id);
const drink = async (name, extra = {}) => {
  world.patch(drinker.id, { equipment: [{ name, qty: 1 }] });
  const out = await world.invoke("use_item", { characterId: drinker.id, item: name, ...extra });
  assert.equal(out.ok, true, out.error);
  assert.equal(sheet().equipment.some((item) => item.name === name), false, `${name} was not used up`);
  return out;
};

await test("A Potion of Vitality removes every level of exhaustion and cures poison, and heals nothing by itself.", async () => {
  world.patch(drinker.id, { currentHp: 30, exhaustion: 2, conditions: ["poisoned"], conditionMeta: {} });
  world.clearDice();
  world.dice(4, 4);
  await drink("Potion of Vitality");
  assert.equal(world.clearDice(), 2, "the potion rolled healing dice");
  assert.equal(sheet().exhaustion, 0);
  assert.equal(sheet().conditions.includes("poisoned"), false);
  assert.equal(sheet().currentHp, 30);
});

await test("An Elixir of Health removes blinded, deafened, paralyzed and poisoned, and leaves exhaustion and other conditions alone.", async () => {
  // Paralyzed, the drinker cannot take an action: an ally pours it.
  const ally = world.addHero({ class: "cleric", level: 5 });
  world.patch(drinker.id, { currentHp: 30, exhaustion: 2, conditions: ["blinded", "deafened", "paralyzed", "poisoned", "frightened"], conditionMeta: {} });
  world.patch(ally.id, { equipment: [{ name: "Elixir of Health", qty: 1 }] });
  const out = await world.invoke("use_item", { characterId: ally.id, item: "Elixir of Health", targetCharacterId: drinker.id });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(sheet().conditions, ["frightened"]);
  assert.equal(sheet().exhaustion, 2);
  assert.equal(sheet().currentHp, 30);
});

await test("Heroism, Giant Strength, Invisibility and Fire Resistance potions apply their SRD effects for an hour: 10 temporary hit points and bless, Strength 21, invisible, fire resistance.", async () => {
  world.patch(drinker.id, { conditions: [], conditionMeta: {}, tempHp: 0, currentHp: 44 });
  await drink("Potion of Heroism");
  assert.equal(sheet().tempHp, 10);
  assert.ok(sheet().conditions.includes("blessed"));
  await drink("Potion of Hill Giant Strength");
  assert.equal(computeSheetDerived(sheet()).abilityMods.str, abilityMod(21));
  await drink("Potion of Invisibility");
  assert.ok(sheet().conditions.includes("invisible"));
  await drink("Potion of Fire Resistance");
  world.patch(drinker.id, { tempHp: 0, currentHp: 44 });
  await world.invoke("apply_damage", { characterId: drinker.id, amount: 10, type: "fire", reason: "a fire bolt" });
  assert.equal(sheet().currentHp, 39);
});

const mage = world.addHero({ class: "wizard", level: 1, maxHp: 10, abilities: { int: 16 }, spellcasting: { ability: "int", slots: { 1: { max: 2, used: 0 } }, prepared: [], known: [], cantrips: [] } });
const fighter = world.addHero({ class: "fighter", level: 5 });
const carries = (id, name) => world.sheet(id).equipment.some((item) => item.name === name);

await test("A spell scroll off the reader's class list is unintelligible: the use is refused and the scroll stays.", async () => {
  world.patch(fighter.id, { equipment: [{ name: "Spell Scroll (Magic Missile)", qty: 1, tags: ["consumable", "scroll", "carried"], spell: "Magic Missile" }] });
  const read = await world.invoke("use_item", { characterId: fighter.id, item: "Spell Scroll (Magic Missile)" });
  assert.equal(read.ok, false);
  assert.equal(carries(fighter.id, "Spell Scroll (Magic Missile)"), true);
});

await test("A scroll of a spell above what the reader can cast needs a check, DC 10 + the spell's level, and a failure wastes it; one they can cast is cast without a slot.", async () => {
  world.patch(mage.id, { equipment: [{ name: "Spell Scroll (Fireball)", qty: 1, tags: ["consumable", "scroll", "carried"], spell: "Fireball" }, { name: "Spell Scroll (Magic Missile)", qty: 1, tags: ["consumable", "scroll", "carried"], spell: "Magic Missile" }] });
  world.dice(2);
  const failed = await world.invoke("use_item", { characterId: mage.id, item: "Spell Scroll (Fireball)" });
  assert.equal(world.clearDice(), 0, "no check was rolled for a 3rd-level scroll");
  assert.equal(failed.ok, true, failed.error);
  assert.equal(failed.result.spellCast, false);
  assert.equal(carries(mage.id, "Spell Scroll (Fireball)"), false);
  const cast = await world.invoke("use_item", { characterId: mage.id, item: "Spell Scroll (Magic Missile)" });
  assert.equal(cast.result.spellCast, "Magic Missile");
  assert.equal(world.sheet(mage.id).spellcasting.slots["1"].used, 0);
});

// The same scroll at five tables: what it holds is a field, whatever it is
// called.
const SCROLL = ["consumable", "scroll", "carried"];
for (const name of ["Scroll of Magic Missile", "Pergamena di Dardo incantato", "Parchemin de projectile magique", "Pergamino de proyectil mágico", "Schriftrolle Magisches Geschoss"]) {
  await test(`A scroll given its spell is read as that spell: "${name}" casts Magic Missile.`, async () => {
    world.patch(mage.id, { equipment: [] });
    const granted = await world.invoke("grant_item", { characterId: mage.id, item: name, tags: SCROLL, spell: "magic missile", reason: "found" });
    assert.equal(granted.ok, true, granted.error);
    assert.deepEqual(world.sheet(mage.id).equipment, [{ name, qty: 1, tags: SCROLL, spell: "Magic Missile" }]);
    const cast = await world.invoke("use_item", { characterId: mage.id, item: name });
    assert.equal(cast.result.spellCast, "Magic Missile", JSON.stringify(cast));
  });
}

await test("A scroll's name is never read for its spell: a Scroll of Magic Missile given no spell casts nothing.", async () => {
  world.patch(mage.id, { equipment: [{ name: "Scroll of Magic Missile", qty: 1, tags: SCROLL }] });
  const used = await world.invoke("use_item", { characterId: mage.id, item: "Scroll of Magic Missile" });
  assert.equal(used.result?.spellCast, undefined, JSON.stringify(used));
});

await test("A spell is refused on a thing that is no scroll, and a spell nobody knows is refused.", async () => {
  world.patch(mage.id, { equipment: [] });
  const ring = await world.invoke("grant_item", { characterId: mage.id, item: "Ring of Protection", spell: "Fireball", reason: "found" });
  assert.equal(ring.retry, true, "a ring was given a spell");
  const unknown = await world.invoke("grant_item", { characterId: mage.id, item: "Scroll", tags: SCROLL, spell: "Gloomwhistle", reason: "found" });
  assert.equal(unknown.retry, true, "a scroll was given a spell nobody knows");
  assert.deepEqual(world.sheet(mage.id).equipment, []);
});

await test("An unidentified scroll keeps its spell off the sheet until it is revealed, and two scrolls of different spells never merge.", async () => {
  world.patch(mage.id, { equipment: [] });
  await world.invoke("grant_item", { characterId: mage.id, item: "a sealed parchment", unidentified: true, tags: SCROLL, spell: "Fireball", reason: "found" });
  assert.deepEqual(world.sheet(mage.id).equipment, [{ name: "a sealed parchment", qty: 1, identified: false }]);
  const revealed = await world.invoke("reveal_item", { characterId: mage.id, item: "a sealed parchment", revealedName: "Pergamena", tags: SCROLL, spell: "Fireball", reason: "read" });
  assert.equal(revealed.ok, true, revealed.error);
  await world.invoke("grant_item", { characterId: mage.id, item: "Pergamena", tags: SCROLL, spell: "Magic Missile", reason: "found" });
  assert.deepEqual(world.sheet(mage.id).equipment.map((item) => [item.name, item.qty, item.spell]), [["Pergamena", 1, "Fireball"], ["Pergamena", 1, "Magic Missile"]]);
});

await test("A potion taken from a chest and drunk in one breath is refused until it is given, and the refusal says to give it first, by an SRD name or the table's own.", async () => {
  world.patch(drinker.id, { equipment: [] });
  for (const name of ["Potion of Healing", "Pozione di guarigione"]) {
    const out = await world.invoke("use_item", { characterId: drinker.id, item: name });
    assert.ok(out.error, `${name} was drunk without being carried`);
    assert.match(out.error, /given with grant_item first, then used/);
  }
});

await test("A workshop loaf heals what its entry says, on whoever eats it, and one is used up; the narrator may hand one out tagged a healing potion.", async () => {
  const { createHomebrew } = await import("../src/lib/db/homebrew.ts");
  createHomebrew(world.owner.id, { kind: "item", name: "Baker's Bread", data: { desc: "Warm bread that mends.", itemKind: "gear", tags: ["food"], heals: "5" } });
  const ally = world.addHero({ class: "rogue", level: 3, maxHp: 24 });
  world.patch(drinker.id, { currentHp: 20, equipment: [{ name: "Baker's Bread", qty: 2 }] });
  world.patch(ally.id, { currentHp: 10 });
  const out = await world.invoke("use_item", { characterId: drinker.id, item: "Baker's Bread", targetCharacterId: ally.id });
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.healingRolled, 5);
  assert.equal(world.sheet(ally.id).currentHp, 15);
  assert.equal(sheet().currentHp, 20, "the one who fed it was healed");
  assert.deepEqual(sheet().equipment.map((item) => [item.name, item.qty]), [["Baker's Bread", 1]]);
  const given = await world.invoke("grant_item", { characterId: ally.id, item: "Baker's Bread", tags: ["consumable", "healing_potion"], reason: "a gift from the baker" });
  assert.equal(given.ok, true, given.error);
});

await test("A scroll of a table's workshop spell is read as that spell: off its class list it is unintelligible, and above what the reader can cast it needs its own level's check.", async () => {
  const { createHomebrew } = await import("../src/lib/db/homebrew.ts");
  const { itemCastRows } = await import("../src/lib/battlemap/hand-items.ts");
  createHomebrew(world.owner.id, { kind: "spell", name: "Starfall Lance", data: { desc: "A lance of starlight.", level: 5, classes: ["wizard"], school: "evocation" } });
  const scroll = { name: "Scroll of Starfall", qty: 1, tags: ["consumable", "scroll", "carried"], spell: "Starfall Lance" };
  world.patch(fighter.id, { equipment: [scroll] });
  const barred = await world.invoke("use_item", { characterId: fighter.id, item: "Scroll of Starfall" });
  assert.equal(barred.ok, false, "a fighter read a wizard's workshop spell");
  assert.equal(carries(fighter.id, "Scroll of Starfall"), true);
  world.patch(mage.id, { equipment: [scroll] });
  world.clearDice();
  world.dice(2);
  const failed = await world.invoke("use_item", { characterId: mage.id, item: "Scroll of Starfall" });
  assert.equal(failed.ok, true, failed.error);
  assert.equal(world.clearDice(), 0, "no check was rolled for a 5th-level scroll");
  assert.equal(failed.result.spellCast, false, "a 1st-level wizard read a 5th-level scroll with no check");
  // The Hand deals it at its own level, from the facts it fetched.
  const [row] = itemCastRows({ equipment: [scroll] }, { spells: { "starfall lance": { level: 5, school: "evocation", castingTime: "1 action", range: "", desc: "", higherLevel: "", concentration: false } } });
  assert.equal(row.entry.level, 5);
  assert.equal(row.entry.dc, 17);
});

await test("The Hand judges a workshop scroll by the facts it fetched as use_item does: off its class list it greys, and a table's own spell under a published name is read at the table's level.", async () => {
  const { createHomebrew } = await import("../src/lib/db/homebrew.ts");
  const { handScrollFacts } = await import("../src/lib/battlemap/hand-items.ts");
  const { scrollSpellFacts } = await import("../src/lib/dm/consumables.ts");
  const { sheetSpellAuthors } = await import("../src/lib/dm/spell-authors.ts");
  const { scrollCheckDc, scrollUnreadable } = await import("../src/lib/srd/scrolls.ts");
  const { findSpellByName } = await import("../src/lib/content/index.ts");
  const fact = (level, classes) => ({ level, school: "evocation", castingTime: "1 action", range: "", desc: "", higherLevel: "", concentration: false, facts: { name: "", level, classes } });
  const lance = { name: "Scroll of Starfall", qty: 1, tags: ["consumable", "scroll", "carried"], spell: "Starfall Lance" };
  const browser = handScrollFacts({ spells: { "starfall lance": fact(5, ["wizard"]) } });
  assert.match(scrollUnreadable(world.sheet(fighter.id), lance, browser) ?? "", /unintelligible/, "the Hand dealt a fighter a wizard's workshop scroll the server refuses");
  // A table's own Fireball: the Hand fetches the row the server finds, and reads it as the server does.
  createHomebrew(world.owner.id, { kind: "spell", name: "Fireball", data: { desc: "A hotter fireball.", level: 4, classes: ["wizard"], school: "evocation" } });
  const fireball = { name: "Scroll of Fire", qty: 1, tags: ["consumable", "scroll", "carried"], spell: "Fireball" };
  const reader = world.sheet(mage.id);
  const authors = sheetSpellAuthors(reader);
  // Without the pack the content search has no row for a published name (the
  // table's own is not offered under it), so the Hand fetches nothing and
  // reads the checklist, as the server does.
  const found = findSpellByName("Fireball", authors);
  const server = scrollCheckDc(reader, fireball, scrollSpellFacts(authors));
  assert.equal(scrollCheckDc(reader, fireball, handScrollFacts(found ? { spells: { fireball: fact(found.level, found.classes) } } : {})), server);
  // A fetched 4th-level row is read at 4th level, never as the checklist's 3rd-level Fireball.
  assert.equal(scrollCheckDc(reader, fireball, handScrollFacts({ spells: { fireball: fact(4, ["wizard"]) } })), 14, "the Hand read the checklist's Fireball over the one it fetched");
});

world.close();
finish();
