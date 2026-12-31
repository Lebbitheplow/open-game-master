// The ritual book of a character who is no wizard (issue #1769): a Tome
// warlock's Book of Ancient Secrets and the Ritual Caster feat.
//
// SRD 5.1, Book of Ancient Secrets: "Choose two 1st-level spells that have
// the ritual tag from any class's spell list (the two needn't be from the
// same list). The spells appear in the book and don't count against the
// number of spells you know. ... You can't cast the spells except as rituals,
// unless you've learned them by some other means. You can also cast a warlock
// spell you know as a ritual if it has the ritual tag." And: "you can add
// other ritual spells to your Book of Shadows ... if the spell's level is
// equal to or less than half your warlock level (rounded up) ... For each
// level of the spell, the transcription process takes 2 hours and costs 50 gp".
//
// The cast engine always read the rituals from the sheet's book, and no door
// wrote them there: not a level-up, a swapped invocation, the builder, the
// sheet's owed picks or the GM's learn_spell.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { warlock } from "./lib/enforce-spells.mjs";

const { test: check, finish } = suite("test-enforce-ritual-book");
let world = await openWorld();
// Each test seats its own table: a campaign holds only so many players.
const test = (name, fn) =>
  check(name, async () => {
    world = await openWorld();
    await fn();
  });
const sheetRoute = await world.route("campaigns/[campaignId]/sheet");
const owedRoute = await world.route("campaigns/[campaignId]/sheet/owed");
const { featChoice } = await import("../src/lib/schemas/sheet.ts");
const { owedPickLines, owedPickSlots } = await import("../src/lib/srd/owed-picks-logic.ts");
const { foundRituals, ritualBookShown } = await import("../src/lib/srd/ritual-book.ts");
const { spellHeldProblem } = await import("../src/lib/dm/cast-rules.ts");
const { spellFactsFor } = await import("../src/lib/content/index.ts");
const { taughtByGrants } = await import("../src/lib/srd/subclass-training.ts");
const { describeSheet } = await import("../src/lib/dm/prompt.ts");
const { featSpellGrants, withFeatSpells } = await import("../src/lib/srd/feat-spells.ts");

const BOOK = "Book of Ancient Secrets";
const pick = (name) => ({ name, source: "choice" });
const TOME = [pick("Pact Boon: Pact of the Tome"), pick("Invocation: Agonizing Blast"), pick("Invocation: Repelling Blast")];
const RITUALS = ["Find Familiar", "Comprehend Languages"];

async function call(mod, method, body, user = world.owner) {
  world.signIn(user);
  const request = new Request("http://test/", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const response = await mod[method](request, { params: Promise.resolve({ campaignId: world.campaignId }) });
  return { status: response.status, json: await response.json() };
}

function hero(level, overrides = {}) {
  const sheet = world.addHero(warlock(level, { subclass: "The Fiend", features: TOME, ...overrides }));
  world.patch(sheet.id, { xp: 355000 });
  return world.sheet(sheet.id);
}

const swap = { levelUpChanges: [{ from: "Invocation: Repelling Blast", to: `Invocation: ${BOOK}` }] };

await test("the reporter's level-up: a Tome warlock reaching 4th swaps Repelling Blast for the book and names its two rituals", async () => {
  const before = hero(3);
  const out = await call(sheetRoute, "PATCH", { level: 4, levelUpClass: "warlock", ...swap, featChoices: { [BOOK]: { spells: RITUALS } } });
  assert.equal(out.status, 200, JSON.stringify(out.json).slice(0, 300));
  const after = world.sheet(before.id);
  assert.ok(after.features.some((feature) => feature.name === `Invocation: ${BOOK}`));
  assert.deepEqual(after.spellcasting.spellbook, RITUALS, "in the book");
  assert.deepEqual(after.spellcasting.known, before.spellcasting.known, "and not among the spells known");
});

const HELD = [pick("Pact Boon: Pact of the Tome"), pick("Invocation: Agonizing Blast"), pick(`Invocation: ${BOOK}`)];
const chosen = (extra = {}) => ({ features: HELD, featChoices: { "book of ancient secrets": { spells: RITUALS } }, spellcasting: { spellbook: [...RITUALS] }, ...extra });
const learn = (sheet, spell, from) => world.invoke("learn_spell", { characterId: sheet.id, action: "add", spell, ...(from ? { from } : {}) });

await test("a level-up that leaves the two unnamed is taken; the sheet owes them, and takes one, then the other", async () => {
  const hero3 = hero(3);
  const out = await call(sheetRoute, "PATCH", { level: 4, levelUpClass: "warlock", ...swap }, { id: hero3.userId });
  assert.equal(out.status, 200, JSON.stringify(out.json).slice(0, 300));
  const user = { id: hero3.userId };
  assert.ok(owedPickLines(world.sheet(hero3.id)).some((line) => line.includes(BOOK) && /ritual/.test(line)), owedPickLines(world.sheet(hero3.id)).join(" | "));
  const post = (spells) => call(owedRoute, "POST", { characterId: hero3.id, featChoices: { [BOOK]: { spells } } }, user);
  const first = await post(["Find Familiar"]);
  assert.equal(first.status, 200, JSON.stringify(first.json));
  assert.deepEqual(world.sheet(hero3.id).spellcasting.spellbook, ["Find Familiar"]);
  const both = await post(RITUALS);
  assert.equal(both.status, 200, JSON.stringify(both.json));
  assert.deepEqual(world.sheet(hero3.id).spellcasting.spellbook, RITUALS);
  assert.equal(owedPickLines(world.sheet(hero3.id)).some((line) => line.includes(BOOK)), false, "nothing more owed");
  const third = await post([...RITUALS, "Alarm"]);
  assert.equal(world.sheet(hero3.id).spellcasting.spellbook.length, 2, `no third: ${third.status}`);
});

await test("only 1st-level spells with the ritual tag go in, whoever's list they are on", async () => {
  const sheet = hero(4, { features: HELD });
  for (const wrong of ["Magic Missile", "Silence", "Guidance", "Nonsuch"]) {
    const out = await call(owedRoute, "POST", { characterId: sheet.id, featChoices: { [BOOK]: { spells: [wrong] } } }, { id: sheet.userId });
    assert.equal(out.status, 400, `${wrong}: ${JSON.stringify(out.json).slice(0, 200)}`);
  }
  assert.equal(world.sheet(sheet.id).spellcasting.spellbook?.length ?? 0, 0);
  const cleric = await call(owedRoute, "POST", { characterId: sheet.id, featChoices: { [BOOK]: { spells: ["Purify Food and Drink"] } } }, { id: sheet.userId });
  assert.equal(cleric.status, 200, JSON.stringify(cleric.json));
});

await test("a level-up refuses a ritual that is none, and takes nothing", async () => {
  const sheet = hero(3);
  const out = await call(sheetRoute, "PATCH", { level: 4, levelUpClass: "warlock", ...swap, featChoices: { [BOOK]: { spells: ["Find Familiar", "Shield"] } } }, { id: sheet.userId });
  assert.ok(out.status >= 400, JSON.stringify(out.json).slice(0, 200));
  assert.match(out.json.error, /ritual/i);
  assert.equal(world.sheet(sheet.id).level, 3);
});

await test("the book given up at a level takes its two rituals along, and leaves the ones found and paid for", async () => {
  const sheet = hero(5, chosen({ spellcasting: { spellbook: [...RITUALS, "Silence"] } }));
  assert.deepEqual(foundRituals(sheet), ["Silence"]);
  const out = await call(sheetRoute, "PATCH", { level: 6, levelUpClass: "warlock", levelUpChanges: [{ from: `Invocation: ${BOOK}`, to: "Invocation: Repelling Blast" }] }, { id: sheet.userId });
  assert.equal(out.status, 200, JSON.stringify(out.json).slice(0, 300));
  const after = world.sheet(sheet.id);
  assert.equal(featChoice(after.featChoices, BOOK), undefined, "the record goes with the invocation");
  assert.deepEqual(after.spellcasting.spellbook, ["Silence"]);
});

await test("a ritual still written once the invocation is given up is cast no way at all, and the GM is told why", () => {
  const sheet = hero(5, { features: HELD.slice(0, 2), spellcasting: { spellbook: ["Augury"] } });
  assert.match(spellHeldProblem(sheet, "Augury", spellFactsFor("Augury"), { ritual: true }).error, /nothing they have now lets them cast from it/);
  assert.doesNotMatch(describeSheet(sheet), /in ritual book/, "and it is not in the list of what they can cast");
  assert.match(describeSheet(hero(5, { features: HELD, spellcasting: { spellbook: ["Augury"] } })), /in ritual book \(cast ONLY with ritual true.*Augury/);
});

await test("a ritual in the book is cast as one and no other way; a warlock ritual they know may be cast either way", () => {
  const sheet = hero(5, chosen({ spellcasting: { spellbook: [...RITUALS], known: ["Hex", "Unseen Servant"] } }));
  const problem = (spell, ritual) => spellHeldProblem(sheet, spell, spellFactsFor(spell), { ritual });
  assert.equal(problem("Find Familiar", true), null);
  const slot = problem("Find Familiar", false);
  assert.match(slot.error, /ritual book/);
  assert.doesNotMatch(slot.error, /Prepare it/, "a warlock prepares nothing");
  assert.equal(problem("Unseen Servant", false), null);
  assert.equal(problem("Unseen Servant", true), null, "SRD: a warlock spell you know, as a ritual, with the ritual tag");
  const without = hero(5, { features: TOME, spellcasting: { known: ["Hex", "Unseen Servant"] } });
  assert.match(spellHeldProblem(without, "Unseen Servant", spellFactsFor("Unseen Servant"), { ritual: true }).error, /does not cast rituals/);
});

await test("the reporter's chat: the GM's learn_spell writes the two owed rituals, free, and never among the spells known", async () => {
  const sheet = hero(4, { features: HELD, gold: 0 });
  for (const spell of RITUALS) {
    const out = await learn(sheet, spell);
    assert.ok(out.ok, `${spell}: ${out.error}`);
    assert.match(out.result.note, /no cost/);
  }
  const after = world.sheet(sheet.id);
  assert.deepEqual(after.spellcasting.spellbook, RITUALS);
  assert.deepEqual(after.spellcasting.known, sheet.spellcasting.known);
  assert.deepEqual(featChoice(after.featChoices, BOOK).spells, RITUALS);
  assert.match((await learn(sheet, "Find Familiar")).result.note, /already/);
});

await test("the two owed rituals asked for from their \"own\" book are written free; with none owed the GM is told what to name", async () => {
  const sheet = hero(4, { features: HELD, gold: 200 });
  for (const spell of RITUALS) {
    const out = await learn(sheet, spell, "own");
    assert.ok(out.ok, `${spell}: ${out.error}`);
    assert.match(out.result.note, /no cost/);
  }
  const more = await learn(sheet, "Alarm", "own");
  assert.match(more.error, /from "scroll".*from "book"/);
  const after = world.sheet(sheet.id);
  assert.deepEqual(after.spellcasting.spellbook, RITUALS);
  assert.equal(after.gold, 200);
  assert.match((await learn(sheet, "Hex", "own")).error, /Only a wizard/, "no ritual, so no ritual book");
});

await test("one of the two rituals taken out of the book is theirs to choose again, free; one copied in is not", async () => {
  const sheet = hero(5, chosen({ spellcasting: { spellbook: [...RITUALS, "Augury"] }, gold: 0 }));
  const drop = (spell) => world.invoke("learn_spell", { characterId: sheet.id, action: "remove", spell });
  await drop("Augury");
  assert.deepEqual(featChoice(world.sheet(sheet.id).featChoices, BOOK).spells, RITUALS);
  await drop("Comprehend Languages");
  assert.ok(owedPickLines(world.sheet(sheet.id)).some((line) => line.includes(BOOK)), "owed on the sheet again");
  const again = await learn(sheet, "Alarm");
  assert.equal(again.ok, true, JSON.stringify(again));
  assert.deepEqual(world.sheet(sheet.id).spellcasting.spellbook, ["Find Familiar", "Alarm"]);
});

await test("a ritual found is copied for 50 gp and two hours a level, up to half the warlock level rounded up", async () => {
  const sheet = hero(3, chosen({ gold: 160 }));
  const silence = await learn(sheet, "Silence", "book");
  assert.ok(silence.ok, silence.error);
  assert.equal(world.sheet(sheet.id).gold, 60, "100 gp for a 2nd-level ritual");
  assert.deepEqual(world.sheet(sheet.id).spellcasting.spellbook, [...RITUALS, "Silence"]);
  assert.match((await learn(sheet, "Water Breathing", "book")).error, /up to level 2/, "a 3rd-level ritual at 3rd level");
  assert.match((await learn(sheet, "Magic Missile", "book")).error, /not on the warlock spell list/, "no ritual tag");
  await learn(sheet, "Alarm", "book");
  assert.match((await learn(sheet, "Identify", "book")).error, /costs 50 gp/, "10 gp left");
  assert.equal(world.sheet(sheet.id).gold, 10);
});

await test("a ritual copied from a scroll asks the Arcana check, and the scroll is gone either way", async () => {
  const scroll = { name: "Spell Scroll", spell: "Alarm", qty: 1 };
  const table = world;
  const sheet = table.addHero(warlock(5, chosen({ subclass: "The Fiend", gold: 100, equipment: [scroll] })));
  const ask = (from) => table.invoke("learn_spell", { characterId: sheet.id, action: "add", spell: "Alarm", ...(from ? { from } : {}) });
  assert.match((await ask()).error, /from "scroll"/, "the GM says which");
  table.dice(1);
  const out = await ask("scroll");
  assert.ok(out.ok, out.error);
  assert.equal(out.result.copied, false);
  const after = table.sheet(sheet.id);
  assert.equal(after.equipment.some((item) => item.spell === "Alarm"), false);
  assert.equal(after.gold, 50);
  assert.deepEqual(after.spellcasting.spellbook, RITUALS);
});

await test("the Ritual Caster feat's book takes rituals of its own class's list alone, and a wizard's copy still goes in the wizard's spellbook", async () => {
  const table = world;
  const fighter = table.addHero({ class: "fighter", subclass: "Champion", level: 5, gold: 500, feats: ["Ritual Caster"], featChoices: { "ritual caster": { list: "cleric", spells: ["Detect Magic", "Purify Food and Drink"] } }, spellcasting: { ability: "wis", slots: {}, cantrips: [], known: [], prepared: [], spellbook: ["Detect Magic", "Purify Food and Drink"] } });
  const ask = (sheet, spell) => table.invoke("learn_spell", { characterId: sheet.id, action: "add", spell, from: "book" });
  const silence = await ask(fighter, "Silence");
  assert.ok(silence.ok, silence.error);
  assert.match((await ask(fighter, "Find Familiar")).error, /not on the cleric/i);
  assert.deepEqual(ritualBookShown(table.sheet(fighter.id)).rituals, ["Detect Magic", "Purify Food and Drink", "Silence"], "and the sheet shows the book");
  const { wizard } = await import("./lib/enforce-spells.mjs");
  const mage = table.addHero(wizard(5, { gold: 500, feats: ["Ritual Caster"] }));
  const alarm = await ask(mage, "Alarm");
  assert.ok(alarm.ok, alarm.error);
  assert.equal(alarm.result.ritualBook, undefined);
  assert.equal(ritualBookShown(table.sheet(mage.id)), null, "a wizard's spellbook is not a ritual book");
});

await test("on a multiclass sheet the rituals are written in the class's own list, so the next level keeps them", async () => {
  const table = world;
  const slots = { 1: { max: 2, used: 0 } };
  const sheet = table.addHero({
    class: "warlock", subclass: "The Fiend", level: 6, abilities: { cha: 16, str: 14 }, classes: [{ id: "warlock", level: 5, subclass: "The Fiend" }, { id: "bard", subclass: "", level: 1 }],
    features: [...HELD, pick("Invocation: Devil's Sight")],
    spellcasting: { ability: "cha", slots, pact: { max: 2, used: 0, level: 3 }, known: ["Hex", "Healing Word"], prepared: [], cantrips: ["Eldritch Blast", "Light"], casters: [{ classId: "warlock", ability: "cha", known: ["Hex"], prepared: [], cantrips: ["Eldritch Blast"] }, { classId: "bard", ability: "cha", known: ["Healing Word"], prepared: [], cantrips: ["Light"] }] },
  });
  table.patch(sheet.id, { xp: 355000 });
  for (const spell of RITUALS) {
    const out = await table.invoke("learn_spell", { characterId: sheet.id, action: "add", spell });
    assert.ok(out.ok, out.error);
  }
  assert.deepEqual(table.sheet(sheet.id).spellcasting.casters[0].spellbook, RITUALS);
  table.signIn({ id: sheet.userId });
  const response = await sheetRoute.PATCH(new Request("http://test/", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ level: 7, levelUpClass: "bard" }) }), { params: Promise.resolve({ campaignId: table.campaignId }) });
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()).slice(0, 300));
  const after = table.sheet(sheet.id);
  assert.deepEqual(after.spellcasting.spellbook, RITUALS);
  assert.deepEqual(after.spellcasting.casters[0].spellbook, RITUALS);
});

await test("a feat's spells join a multiclass sheet's own list too, not only the union that is written afresh", () => {
  const lists = { ability: "cha", slots: {}, cantrips: [], known: ["Hex"], prepared: [], casters: [{ classId: "warlock", ability: "cha", cantrips: [], known: ["Hex"], prepared: [] }, { classId: "bard", ability: "cha", cantrips: [], known: [], prepared: [] }] };
  const next = withFeatSpells(lists, [{ feat: "Fey Touched", cantrips: [], spells: ["Misty Step"], rituals: [], freeCasts: [], list: null, ability: "cha" }]);
  assert.deepEqual(next.casters[0].known, ["Hex", "Misty Step"]);
});

await test("a subclass feature that trains and also teaches a cantrip gives the cantrip", async () => {
  const { trainingFromText } = await import("../src/lib/srd/subclass-training.ts");
  const spec = trainingFromText("Wind's Chosen", "At 1st level, you learn the mage hand cantrip and gain proficiency in the Nature skill.");
  assert.ok(spec, "read as training");
  const taught = taughtByGrants([{ name: "Wind's Chosen", classId: "cleric", subclass: "Wind Domain", level: 1, spec }]);
  assert.deepEqual(featSpellGrants({ feats: taught, choices: {}, raisedAbility: () => null, strict: false }).grants[0].cantrips, ["Mage Hand"]);
});

await test("an Aspect of the Beast (Tiger) with no skills named owes them, and the sheet takes them", async () => {
  const table = world;
  const sheet = table.addHero({ class: "barbarian", subclass: "Path of the Totem Warrior", level: 6, features: [pick("Aspect of the Beast (Tiger)")] });
  const grant = owedPickSlots(sheet).training.find((entry) => /Aspect|Tiger/.test(entry.name));
  assert.ok(grant, `owed: ${JSON.stringify(owedPickSlots(sheet).training.map((entry) => entry.name))}`);
  table.signIn({ id: sheet.userId });
  const skills = grant.spec.skillsFrom.slice(0, grant.spec.skills);
  const response = await owedRoute.POST(new Request("http://test/", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ characterId: sheet.id, featChoices: { [grant.name]: { skills } } }) }), { params: Promise.resolve({ campaignId: table.campaignId }) });
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  assert.deepEqual(table.sheet(sheet.id).proficiencies.skills.filter((skill) => skills.includes(skill)), skills);
});

await test("the GM reads the book as a ritual book, not as a spellbook to prepare from", async () => {
  assert.match(describeSheet(hero(4, chosen()), "a player"), /in ritual book \(cast ONLY with ritual true/);
});

await test("a ritual in the book and the same spell among those known are two things: the known one is counted, and nothing is lost", async () => {
  const known = ["Hex"];
  const sheet = hero(3, { features: TOME, spellcasting: { known: [...known, "Comprehend Languages"] } });
  const out = await call(sheetRoute, "PATCH", { level: 4, levelUpClass: "warlock", ...swap, featChoices: { [BOOK]: { spells: RITUALS } } }, { id: sheet.userId });
  assert.equal(out.status, 200, JSON.stringify(out.json).slice(0, 300));
  const after = world.sheet(sheet.id).spellcasting;
  assert.ok(after.known.includes("Comprehend Languages"));
  assert.deepEqual(after.spellbook, RITUALS);
});

await test("no copying in a fight", async () => {
  const sheet = hero(5, chosen({ gold: 500 }));
  await world.beginFight([{ monster: "goblin", count: 1 }]);
  const out = await learn(sheet, "Alarm", "book");
  assert.match(out.error, /fight/i);
  assert.equal(world.sheet(sheet.id).gold, 500);
});

await finish();
