// Ask reads the whole text of a carried item the question names (issue 1668).
//
// The sheet's Equipment line gives the model one sentence of a magic item's
// text, cut for the narrator's prompt, and nothing else gave Ask the rest. A
// player asked whether a carried Agile Armor raised their half plate's
// Dexterity cap; the model had "less bulky than its nonmagical version", and
// answered that the item's description names no cap. Its second and third
// sentences do.
//
// runAsk against a fake model, as test-ask-recent.mjs. The Bag of Holding's
// text comes from the bundled SRD book, so the suite runs with no content
// pack; Agile Armor is a pack row (Vault of Magic) and is asked only with one.
import assert from "node:assert/strict";
import { hasPack, openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-ask-item-text");

const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const hero = world.addHero({
  name: "Brakka",
  class: "fighter",
  level: 10,
  abilities: { str: 16, dex: 16, con: 14, int: 10, wis: 10, cha: 10 },
  equipment: [
    { name: "Half Plate +3", qty: 1, equipped: true },
    { name: "Agile Armor", qty: 1, equipped: false },
    { name: "Bag of Holding", qty: 1, equipped: false },
    { name: "Wand of Magic Missiles", qty: 1, equipped: false },
    { name: "Rope", qty: 1, equipped: false },
    { name: "a humming grey cloak", srdName: "Cloak of Protection", identified: false, qty: 1, equipped: false },
  ],
});
const { runAsk } = await import("../src/lib/dm/ask.ts");
const { itemText } = await import("../src/lib/dm/item-text.ts");
const { describeSheet } = await import("../src/lib/dm/prompt.ts");

async function evidenceFor(question, scope) {
  const model = await fakeModel();
  model.pointAt(world);
  model.script([reply({ text: '{"answer":"Read.","scope":"sheet","citations":[]}' })]);
  const result = await runAsk({ campaignId: world.campaignId, userId: world.owner.id, question, scope });
  assert.equal(result.answer, "Read.");
  const evidence = model.requests[0].messages.at(-1).content;
  model.close();
  return evidence;
}

// Past the bag's first sentence, in the SRD's own words.
const BAG_RULE = /The bag can hold up to 500 pounds, not exceeding a volume of 64 cubic feet\./;
const WHOLE = /The full text of items and feats the question may be about/;

await test("The sheet's Equipment line gives one sentence of a carried magic item's text, and says whether the suit is worn.", () => {
  const sheet = describeSheet(world.sheet(hero.id), "you");
  assert.match(sheet, /\[Bag of Holding: This bag has an interior space [^\]]* \(narrated; its text says more\)\]/);
  assert.doesNotMatch(sheet, BAG_RULE);
  assert.match(sheet, /Worn and in hand: Half Plate \+3 \(everything else is packed away\)/);
});

await test("A question that names a carried item reads that item's whole text, under any scope that reads rules or the sheet.", async () => {
  for (const scope of ["sheet", "rules", "auto"]) {
    const evidence = await evidenceFor("How much weight does my bag of holding take?", scope);
    assert.match(evidence, WHOLE, scope);
    assert.match(evidence, BAG_RULE, scope);
    // Only the item asked about: the wand's text stays one sentence.
    assert.doesNotMatch(evidence, /\[sheet:Wand of Magic Missiles\][^\n]*regains 1d6 ?\+ ?1 expended charges/, scope);
  }
});

await test("A question that names no carried item, and a question about the story, read no item's text.", async () => {
  assert.doesNotMatch(await evidenceFor("What is my initiative?", "sheet"), WHOLE);
  assert.doesNotMatch(await evidenceFor("Who gave me the bag of holding?", "story"), WHOLE);
  // An ordinary item has no text to read.
  assert.doesNotMatch(await evidenceFor("How long is my rope?", "sheet"), WHOLE);
});

await test("An unidentified item's text stays the party's secret, and a workshop entry is not the published item of its name.", async () => {
  const evidence = await evidenceFor("What does a humming grey cloak do? Is it a Cloak of Protection?", "sheet");
  assert.doesNotMatch(evidence, WHOLE);
  assert.doesNotMatch(evidence, /bonus to AC and saving throws/);
  assert.equal(itemText({ name: "Bag of Holding", qty: 1, slug: "homebrew:bag" }), null);
  assert.equal(itemText({ name: "Rope", qty: 1 }), null);
});

await test("A long text keeps its ends, and three items at most are read whole.", async () => {
  const evidence = await evidenceFor("Compare my Bag of Holding, my Wand of Magic Missiles and my Half Plate +3.", "sheet");
  assert.match(evidence, BAG_RULE);
  assert.match(evidence, /\[sheet:Wand of Magic Missiles\][^\n]*regains 1d6 ?\+ ?1 expended charges/);
  const block = evidence.slice(evidence.search(WHOLE)).split("\n\n")[0];
  assert.equal(block.split("\n").length, 3, "the heading and the two items that have a text: half plate +3 is no magic item row");
});

if (hasPack) {
  await test("The report's question reads Agile Armor's Dexterity caps (a Vault of Magic row, so only with a content pack).", async () => {
    const sheet = describeSheet(world.sheet(hero.id), "you");
    assert.match(sheet, /\[Agile Armor: [^\]]*its text says more\]/);
    const evidence = await evidenceFor("Does my Agile Armor and Dexterity +3 raise my AC from 24 to 25?", "auto");
    assert.match(evidence, /\[sheet:Agile Armor\] \(carried, not worn or in hand, so it changes nothing now\) This magically enhanced armor is less bulky[^\n]*medium agile armor, the maximum Dexterity modifier you can add to determine your Armor Class is 3, instead of 2\.[^\n]*heavy agile armor[^\n]*is 1, instead of 0\./);
  });
}

world.close();
finish();
