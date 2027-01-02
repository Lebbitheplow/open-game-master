// A choice a level earned and left open is made on the character sheet, at
// any time (arc run acts I to III, finding 23): a rogue finished 3rd level
// with no archetype and the next level-up, an act later, was the only door to
// one. GET /sheet/owed says what can be picked, POST `picks` makes it
// (src/lib/characters/owed-on-sheet.ts), by the level-up's own rules, and
// nothing else on the sheet moves.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-owed-on-sheet");
const world = await openWorld();
const { owedChoiceGroups } = await import("../src/lib/srd/owed-choices.ts");
const { applySheetPicks, sheetOwed } = await import("../src/lib/characters/owed-on-sheet.ts");
const { spellFactsFor } = await import("../src/lib/characters/catalog.ts");
const { seatPicksContextFor } = await import("../src/lib/characters/seat-preview.ts");
const { withAsiLedger } = await import("../src/lib/srd/asi-ledger.ts");
const route = await world.route("campaigns/[campaignId]/sheet/owed");

const PROF = { saves: [], skills: [], expertise: [], languages: ["Common"], tools: [], armor: [], weapons: [] };
const context = { ...seatPicksContextFor({ id: world.campaignId }), freeCantrips: 0 };

// Every hero sits at a table of their own; the hit points they have left and
// the slots they have spent are set once they are seated.
async function seat(overrides) {
  const table = await openWorld();
  const hero = table.addHero(overrides);
  return overrides.currentHp === undefined ? hero : table.patch(hero.id, { currentHp: overrides.currentHp });
}
async function call(method, sheet, body, user = { id: sheet.userId }) {
  world.signIn(user);
  const request = method === "GET"
    ? new Request(`http://test/?characterId=${sheet.id}`)
    : new Request("http://test/", { method, headers: { "content-type": "application/json" }, body: JSON.stringify({ characterId: sheet.id, ...body }) });
  const response = await route[method](request, { params: Promise.resolve({ campaignId: sheet.campaignId }) });
  return { status: response.status, json: await response.json() };
}
const owed = (sheet) => call("GET", sheet);
const take = (sheet, picks, user) => call("POST", sheet, { picks }, user);
const has = (sheet, feature) => sheet.features.some((entry) => entry.name.toLowerCase().includes(feature));

await test("Fen Oakapple, a rogue of 4th level with no archetype, is offered one on the sheet and takes the Thief.", async () => {
  const fen = await seat({
    name: "Fen Oakapple", class: "rogue", level: 4, maxHp: 27, currentHp: 11,
    features: withAsiLedger([], 1),
    proficiencies: { ...PROF, skills: ["stealth", "acrobatics", "perception", "deception"], expertise: ["stealth", "perception"] },
  });
  const offer = await owed(fen);
  assert.equal(offer.status, 200);
  assert.deepEqual(offer.json.picks.subclasses.map((entry) => entry.classId), ["rogue"]);
  assert.ok(offer.json.picks.subclasses[0].options.includes("Thief"), offer.json.picks.subclasses[0].options.join(", "));

  const made = await take(fen, { subclasses: { rogue: "thief" } });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  assert.deepEqual(made.json.made, ["Thief"]);
  const after = world.sheet(fen.id);
  assert.equal(after.subclass, "Thief");
  assert.ok(has(after, "fast hands"), "the Thief's feature was not granted");
  assert.equal(after.level, 4);
  assert.equal(after.currentHp, 11, "a subclass is no healing");
  assert.equal(after.maxHp, 27);
  assert.equal(owedChoiceGroups(after).levelUp.length, 0, owedChoiceGroups(after).levelUp.join("; "));
  assert.equal((await owed(after)).json.picks, null);
  // Chosen once.
  const again = await take(after, { subclasses: { rogue: "Assassin" } });
  assert.equal(again.status, 400);
  assert.match(again.json.error, /chosen once/);
});

await test("A subclass not due yet, one of another class and another player's hero are refused.", async () => {
  const young = await seat({ name: "Peen", class: "rogue", level: 2 });
  assert.match((await take(young, { subclasses: { rogue: "Thief" } })).json.error, /level 3/);
  const fighter = await seat({ name: "Hedda Karrow", class: "fighter", level: 3 });
  assert.match((await take(fighter, { subclasses: { fighter: "Thief" } })).json.error, /not a subclass of the Fighter/);
  assert.equal((await take(fighter, { subclasses: { fighter: "Champion" } }, { id: young.userId })).status, 404);
  assert.match((await take(fighter, {})).json.error, /which owed choice/);
});

await test("An improvement left open is taken late: the scores, its ledger and the hit points Constitution gives back.", async () => {
  const hedda = await seat({
    name: "Hedda Karrow", class: "fighter", subclass: "Champion", level: 4, maxHp: 36, currentHp: 20,
    abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 12, cha: 8 },
    features: withAsiLedger([], 0),
  });
  assert.equal((await owed(hedda)).json.picks.asi, 1);
  const made = await take(hedda, { asiChoices: [{ mode: "plus2", ability: "con" }] });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const after = world.sheet(hedda.id);
  assert.equal(after.abilities.con, 16);
  assert.equal(after.maxHp, 40);
  assert.equal(after.currentHp, 24);
  assert.equal((await owed(after)).json.picks?.asi ?? 0, 0);
  assert.match((await take(after, { asiChoices: [{ mode: "plus2", ability: "str" }] })).json.error, /owed no Ability Score Improvement/);
});

await test("Someone at 0 hit points stays there when their Constitution rises.", async () => {
  const down = await seat({ name: "Jory Quill", class: "fighter", subclass: "Champion", level: 4, maxHp: 36, currentHp: 0, features: withAsiLedger([], 0) });
  assert.equal((await take(down, { asiChoices: [{ mode: "plus2", ability: "con" }] })).status, 200);
  assert.equal(world.sheet(down.id).currentHp, 0);
  assert.equal(world.sheet(down.id).maxHp, 40);
});

await test("A soldier's Athletics and Intimidation are the background's: the two fighter skills still owed are offered, as the sheet lists them.", async () => {
  const soldier = await seat({
    name: "Bren", class: "fighter", subclass: "Champion", level: 3, background: "Soldier",
    proficiencies: { ...PROF, skills: ["athletics", "intimidation"] },
  });
  assert.ok(owedChoiceGroups(soldier).levelUp.some((line) => /2 Fighter skills/.test(line)), owedChoiceGroups(soldier).levelUp.join("; "));
  const offer = (await owed(soldier)).json.picks;
  assert.equal(offer.skills.count, 2);
  assert.equal((await take(soldier, { skills: ["perception", "survival"] })).status, 200);
  assert.deepEqual(world.sheet(soldier.id).proficiencies.skills, ["athletics", "intimidation", "perception", "survival"]);
});

await test("A fighter who becomes an Eldritch Knight late gets the slots, then learns the cantrips and spells it teaches.", async () => {
  const knight = await seat({ name: "Vesper Ilmarin", class: "fighter", level: 3, abilities: { str: 16, dex: 12, con: 14, int: 14, wis: 10, cha: 8 } });
  const made = await take(knight, { subclasses: { fighter: "Eldritch Knight" } });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const after = world.sheet(knight.id);
  assert.equal(after.spellcasting?.slots?.["1"]?.max, 2, JSON.stringify(after.spellcasting));
  const [row] = (await owed(after)).json.spells;
  assert.deepEqual([row.classId, row.cantrips, row.spells, row.maxLevel, row.list], ["fighter", 2, 3, 1, "wizard"]);
});

await test("A wizard who left a level's two spells open writes them in the book later, and no more than the levels give.", async () => {
  const book = ["Magic Missile", "Shield", "Mage Armor", "Detect Magic", "Identify", "Sleep"];
  const wizard = await seat({
    name: "Muriella", class: "wizard", level: 2, subclass: "School of Evocation",
    abilities: { str: 8, dex: 14, con: 12, int: 16, wis: 12, cha: 10 },
    spellcasting: { ability: "int", slots: { 1: { max: 3, used: 2 } }, prepared: ["Shield"], known: [], cantrips: ["Light", "Mage Hand", "Fire Bolt"], spellbook: book },
  });
  const [row] = (await owed(wizard)).json.spells;
  assert.deepEqual([row.classId, row.spells, row.cantrips, row.style], ["wizard", 2, 0, "spellbook"]);
  const many = await take(wizard, { spells: { wizard: ["Burning Hands", "Thunderwave", "Grease"] } });
  assert.match(many.json.error, /leave 2 more spells/);
  const high = await take(wizard, { spells: { wizard: ["Fireball"] } });
  assert.match(high.json.error, /Fireball is a level 3 spell/);
  const made = await take(wizard, { spells: { wizard: ["Burning Hands", "Thunderwave"] } });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const after = world.sheet(wizard.id);
  assert.ok(["Burning Hands", "Thunderwave"].every((name) => after.spellcasting.spellbook.includes(name)), after.spellcasting.spellbook.join(", "));
  assert.equal(after.spellcasting.slots["1"].used, 2, "a spent slot stays spent");
  assert.deepEqual((await owed(after)).json.spells, []);
});

await test("A class feature's pick is still made as it was, and a full hero owes nothing.", async () => {
  const sorcerer = await seat({ name: "Cass", class: "sorcerer", subclass: "Draconic Bloodline", level: 1, spellcasting: { ability: "cha", slots: { 1: { max: 2, used: 0 } }, prepared: [], known: ["Shield", "Sleep"], cantrips: ["Light", "Mage Hand", "Fire Bolt", "Message"] } });
  const made = await call("POST", sorcerer, { features: ["Dragon Ancestor: Red"] });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  assert.deepEqual((await owed(sorcerer)).json.spells, []);
});

await test("A multiclass hero's second class takes its subclass and each class keeps its own spell lists.", async () => {
  const mixed = await seat({
    name: "Candle", class: "bard", level: 6, abilities: { str: 8, dex: 14, con: 12, int: 14, wis: 12, cha: 16 },
    classes: [{ id: "bard", subclass: "College of Lore", level: 3 }, { id: "rogue", subclass: "", level: 3 }],
    spellcasting: { ability: "cha", slots: { 1: { max: 4, used: 1 }, 2: { max: 2, used: 0 } }, prepared: [], known: ["Sleep"], cantrips: ["Light"], casters: [{ classId: "bard", ability: "cha", known: ["Sleep"], prepared: [], cantrips: ["Light"] }] },
  });
  const made = applySheetPicks(mixed, { subclasses: { rogue: "Arcane Trickster" } }, context);
  assert.equal(made.ok, true, made.error);
  assert.deepEqual(made.patch.classes.map((entry) => entry.subclass), ["College of Lore", "Arcane Trickster"]);
  const casters = made.patch.spellcasting.casters;
  assert.deepEqual(casters.map((entry) => entry.classId), ["bard", "rogue"]);
  assert.deepEqual(casters[0].known, ["Sleep"]);
  assert.equal(made.patch.spellcasting.slots["1"].used, 1);
  const rows = sheetOwed(mixed, context).spells;
  assert.equal(rows.find((row) => row.classId === "bard").spells, 5);
  assert.ok(spellFactsFor("Sleep"));
});

world.close();
finish();
