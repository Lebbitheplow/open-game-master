// The GM reads what an item says (issue 1668). Asked whether Agile Armor lets
// more Dexterity into the Armor Class, the GM answered that the armor changes
// nothing: the sheet's line gave it the first sentence of three, as if that
// were the whole text, and the rule is in the other two. The same cut hid the
// rest of nearly every magic item outside the SRD, a workshop item's text
// never reached the GM at all, and the armor engine wore Agile Armor as
// nothing.
//
// Runs on a pack of its own, built with the importer's tables, so it reads the
// same with and without the real one.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3-multiple-ciphers";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "odm-item-text-"));
process.on("exit", () => removeTempDir(scratch));
const pack = path.join(scratch, "open5e.sqlite");
const AGILE =
  "This magically enhanced armor is less bulky than its nonmagical version. While wearing a suit of medium agile armor, the maximum Dexterity modifier you can add to determine your Armor Class is 3, instead of 2. While wearing a suit of heavy agile armor, the maximum Dexterity modifier you can add to determine your Armor Class is 1, instead of 0.";
const LANTERN = [
  "This lantern burns without oil.",
  ...Array.from({ length: 40 }, (_, index) => `Its brass panel number ${index + 1} is etched with a scene of a long and quiet voyage home.`),
  "If the lantern is lowered into sea water, the drowned within 60 feet answer one question.",
].join(" ");
{
  const importer = fs.readFileSync(path.join(import.meta.dirname, "import-open5e.mjs"), "utf8");
  const schema = /db\.exec\(`(\s*CREATE TABLE spells[\s\S]*?)`\);/.exec(importer)?.[1];
  assert.ok(schema, "the importer's schema is found");
  const db = new Database(pack);
  db.exec(schema);
  const insert = db.prepare("INSERT INTO items (slug, name, document_slug, kind, rarity, cost, category, weight, data_json) VALUES (?, ?, ?, 'magic_item', 'uncommon', '', ?, 0, ?)");
  for (const [slug, name, document, category, desc] of [
    ["agile-armor", "Agile Armor", "vom", "armor", AGILE],
    ["voyagers-lantern", "Voyager's Lantern", "vom", "wondrous item", LANTERN],
    ["ember-thimble", "Ember Thimble", "vom", "wondrous item", "This thimble is warm to the touch."],
    ["flame-tongue", "Flame Tongue", "wotc-srd", "weapon (any sword)", "You can use a bonus action to speak this magic sword's command word, causing flames to erupt from the blade. While the sword is ablaze, it deals an extra 2d6 fire damage to any target it hits."],
  ]) {
    insert.run(slug, name, document, category, JSON.stringify({ name, desc, type: category, rarity: "uncommon", requires_attunement: "" }));
  }
  db.close();
}
process.env.CONTENT_DB_PATH = pack;

const { openWorld } = await import("./lib/enforce-world.mjs");
const { suite } = await import("./lib/enforce-harness.mjs");
const { fakeModel, reply, settleQueue } = await import("./lib/enforce-narrator.mjs");
const { test, finish } = suite("test-gm-reads-item-text");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const { campaignId } = world;
const { createHomebrew } = await import("../src/lib/db/homebrew.ts");
const { setParty, getParty } = await import("../src/lib/db/party.ts");
const { setHouseRules } = await import("../src/lib/db/rules.ts");
const { getCampaignById } = await import("../src/lib/db/campaigns.ts");
const { runAsk } = await import("../src/lib/dm/ask.ts");
const { describeSheet } = await import("../src/lib/dm/prompt.ts");
const { magicItemLine } = await import("../src/lib/dm/item-summary.ts");
const { entriesAt } = await import("../src/lib/dm/item-text.ts");
const { namedRulesBlock } = await import("../src/lib/dm/named-rules.ts");
const { asksSomething, fitText } = await import("../src/lib/dm/named-rules-logic.ts");
const { acBreakdownFor } = await import("../src/lib/srd/index.ts");
const { armorOfRow } = await import("../src/lib/srd/armor.ts");
const { matchWeapon } = await import("../src/lib/srd/weapons.ts");
const { gearDefFor } = await import("../src/lib/srd/magic-gear.ts");
const { buildItemSheet } = await import("../src/lib/help/item-sheet.ts");

const TRAINING = { saves: [], skills: [], languages: ["Common"], tools: [], armor: ["light", "medium", "heavy", "shields"], weapons: ["simple", "martial"] };
// The reporter's hero: Half Plate +3 worn, Dexterity 16, Agile Armor carried.
const KIT = [
  { name: "Half Plate +3", qty: 1, equipped: true },
  { name: "Agile Armor", qty: 1, equipped: false },
];
const hero = world.addHero({
  name: "Sorrel", class: "fighter", level: 7, maxHp: 60, acOverride: false, proficiencies: TRAINING,
  abilities: { str: 16, dex: 16, con: 14, int: 10, wis: 10, cha: 10 }, equipment: KIT,
});
const friend = world.addHero({ name: "Bram", class: "fighter", level: 7, user: world.addUser(), equipment: [{ name: "Voyager's Lantern", qty: 1, equipped: false }] });
const sheet = () => world.sheet(hero.id);
const carry = (equipment) => world.patch(hero.id, { equipment });
const said = (content, authorType = "player") => ({ authorType, content });
const block = (lines, sheets = [sheet()], options = { compact: false }) => namedRulesBlock(getCampaignById(campaignId), sheets, lines, options);

// The evidence an Ask sent, as one text.
async function asked(question, options = {}) {
  const model = await fakeModel();
  try {
    model.pointAt(world);
    model.script(Array.from({ length: 2 }, () => reply({ text: '{"answer":"Yes.","scope":"rules","citations":[]}' })));
    const result = await runAsk({ campaignId, userId: sheet().userId, question, scope: "auto", ...options });
    assert.ok(!("error" in result), JSON.stringify(result));
    const sent = [...model.requests, ...model.readerRequests];
    assert.ok(sent.length > 0, "no call was made");
    return sent[0].messages.map((message) => message.content).join("\n");
  } finally {
    model.close();
  }
}

await test("Ask is handed the whole text of an item the question names, and is told a summary is one.", async () => {
  for (const scope of ["auto", "rules", "sheet"]) {
    const sent = await asked("Does Agile Armor allow a +3 to AC from my Dex bonus?", { scope });
    assert.ok(sent.includes(`[sheet:Agile Armor]`), scope);
    assert.ok(sent.includes(AGILE), `${scope}: the sentences that hold the rule are not there`);
    assert.match(sent, /Never say an item lacks a rule because its summary does not mention it/);
  }
  assert.match(await asked("Does Agile Armor allow a +3 to AC from my Dex bonus?"), /\[sheet:Agile Armor\] \(carried, not worn or in hand, so it changes nothing now\)/);
  assert.match(await asked("Is Agile Armor changing my AC right now?"), /Your Armor Class now, as the server counts it: 20 = Half Plate[^\n]* 18, DEX \+2[^\n]*Nothing else you carry is in it\./);
});

await test("Ask finds the item a question describes without its name, and no other hero's gear.", async () => {
  assert.ok((await asked("Which of my things changes the maximum Dexterity I add to my Armor Class?")).includes(AGILE));
  const other = await asked("What does the Voyager's Lantern do?");
  assert.ok(!other.includes("[sheet:Voyager's Lantern]"), "another hero's item is read to the asker");
});

await test("Ask reads the party's shared pack, and never an item nobody has identified.", async () => {
  const before = getParty(campaignId);
  setParty(campaignId, { ...before, inventory: [{ name: "Ember Thimble", qty: 1 }] });
  assert.match(await asked("What is the Ember Thimble?"), /\[sheet:Ember Thimble\] \(in the party's shared pack\) This thimble is warm/);
  setParty(campaignId, before);
  carry([{ name: "Ember Thimble", qty: 1, identified: false }]);
  assert.ok(!(await asked("What is the Ember Thimble?")).includes("warm to the touch"));
  carry(KIT);
});

await test("Ask reads a house rule to its end.", async () => {
  const rule = `# Flanking\n${"Flanking gives a plus two bonus and is judged by the squares. ".repeat(12)}It never works against oozes.`;
  await setHouseRules(campaignId, rule);
  assert.match(await asked("Does flanking work against oozes?", { scope: "rules" }), /It never works against oozes\./);
  await setHouseRules(campaignId, "");
});

await test("A turn is handed the whole text of what the players' newest lines name, and nothing when they name nothing.", () => {
  const named = block([said("Does my agile armor let me add 3 from Dex?")]);
  assert.ok(named.includes(AGILE));
  assert.equal(block([said("I open the door.")]), "");
  assert.equal(block([said("Agile Armor glints on the rack.", "dm")]), "", "the GM's own line asks for nothing");
  // Ordinary gear has no text to add: the model knows a half plate.
  assert.equal(block([said("Is my Half Plate +3 heavy?")]), "");
});

await test("What the server runs whole is read out only for a question, so no blow is told twice.", () => {
  const held = { ...sheet(), equipment: [{ name: "Flame Tongue Scimitar", qty: 1, equipped: true, attuned: true }] };
  assert.equal(block([said("I swing the Flame Tongue Scimitar at the ogre.")], [held]), "");
  assert.match(block([said("What does the Flame Tongue Scimitar do?")], [held]), /- Flame Tongue Scimitar: You can use a bonus action/);
  assert.equal(asksSomething("この剣は何をするの？"), true);
  assert.equal(asksSomething("(ooc) the flame tongue"), true);
  assert.equal(asksSomething("I draw it."), false);
});

await test("A long text keeps its opening and the passage that was asked about, and says the rest is left out.", () => {
  const text = block([said("What happens when the Voyager's Lantern is lowered into sea water?")], [world.sheet(friend.id)]);
  assert.match(text, /This lantern burns without oil\./);
  assert.match(text, /the drowned within 60 feet answer one question/);
  assert.match(text, /more of its text is left out here/);
  assert.ok(text.length < 2_200, `${text.length} characters`);
  const small = block([said("What happens when the Voyager's Lantern is lowered into sea water?")], [world.sheet(friend.id)], { compact: true });
  assert.ok(small.length < 1_100, `${small.length} characters in a small window`);
  assert.equal(fitText("Short. Whole.", 100, () => 0), "Short. Whole.");
});

await test("The turn's prompt carries it to the narrator.", async () => {
  const model = await fakeModel();
  try {
    model.pointAt(world);
    model.script([reply({ text: "The suit would let three of it through." })]);
    world.signIn({ id: sheet().userId });
    const actions = await world.route("campaigns/[campaignId]/actions");
    const sent = await actions.POST(
      new Request("http://test/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ characterId: hero.id, kind: "say", content: "What would the Agile Armor do for my Dexterity?" }) }),
      { params: Promise.resolve({ campaignId }) },
    );
    assert.equal(sent.status, 202, await sent.text());
    await settleQueue(campaignId);
    assert.ok(model.requests.some((request) => request.messages.some((message) => typeof message.content === "string" && message.content.includes("is 3, instead of 2."))));
  } finally {
    model.close();
  }
});

await test("The sheet's line says when an item's text says more, and says nothing of it when it is whole.", () => {
  assert.match(magicItemLine({ name: "Voyager's Lantern", qty: 1 }), /^Voyager's Lantern: This lantern burns without oil\. \(narrated; its text says more\)$/);
  assert.equal(magicItemLine({ name: "Ember Thimble", qty: 1 }), "Ember Thimble: This thimble is warm to the touch. (narrated)");
  assert.match(describeSheet(sheet(), "you"), /\[Agile Armor: chain mail \(heavy armor; its name says no suit, so it is run as this one until it does\), up to \+3 DEX to AC as medium armor, up to \+1 DEX to AC as heavy armor; its text says more\]/);
});

await test("A workshop item's text reaches the GM, whether or not its author gave it mechanics.", async () => {
  const owner = world.owner.id;
  const mat = createHomebrew(owner, { kind: "item", name: "Tidecaller's Mat", data: { itemKind: "magic_item", desc: "A woven mat of kelp. Whoever sleeps on it hears the tide a day ahead." } });
  const row = { name: "Tidecaller's Mat", qty: 1, slug: `homebrew:${mat.id}` };
  assert.equal(magicItemLine(row, [row], entriesAt(campaignId)), "Tidecaller's Mat: A woven mat of kelp. (narrated; its text says more)");
  carry([...KIT, row]);
  assert.match(describeSheet(sheet(), "you"), /\[Tidecaller's Mat: A woven mat of kelp\./);
  assert.match(await asked("What does the Tidecaller's Mat do?"), /hears the tide a day ahead/);
  assert.equal(magicItemLine({ ...row, identified: false }, [row], entriesAt(campaignId)), null, "an unidentified one keeps its secret");
  carry(KIT);
});

// ---- the armor engine ----

const wearing = (equipment, more = {}) => ({ ...sheet(), equipment, ...more });
const ac = (equipment, more) => acBreakdownFor(wearing(equipment, more)).ac;
const on = (name) => [{ name, qty: 1, equipped: true }];

await test("Agile Armor carried changes no Armor Class; worn, it lets through what its text says.", () => {
  assert.equal(ac(KIT), 15 + 3 + 2);
  assert.equal(ac(on("Half Plate")), 15 + 2);
  assert.equal(ac(on("Agile Half Plate")), 15 + 3, "medium: 3, instead of 2");
  assert.equal(ac(on("Agile Half Plate +3")), 15 + 3 + 3);
  assert.equal(ac([{ name: "Agile Half Plate", slug: "agile-armor", qty: 1, equipped: true }]), 15 + 3, "a row that carries its entry's slug too");
  assert.equal(ac(on("Agile Plate")), 18 + 1, "heavy: 1, instead of 0");
  const clumsy = { abilities: { ...sheet().abilities, dex: 6 } };
  assert.equal(ac(on("Agile Plate"), clumsy), 18, "a clumsy wearer of heavy armor is still not penalized");
  assert.equal(ac(on("Agile Half Plate"), clumsy), 15 - 2);
  assert.equal(ac(on("Mail of the Sword Master"), { abilities: { ...sheet().abilities, dex: 18 } }), 15 + 4);
});

await test("A pack's magic suits and weapons are the ones they are built on.", () => {
  assert.equal(armorOfRow({ name: "Fountmail" })?.armor.name, "Plate");
  assert.equal(armorOfRow({ name: "Muffled Splint" })?.armor.stealthDisadvantage, false);
  assert.equal(armorOfRow({ name: "Grim Escutcheon", attuned: true })?.armor.category, "shield");
  assert.equal(armorOfRow({ name: "Armored Corset" })?.armor.category, "light");
  assert.equal(armorOfRow({ name: "Celestial Aegis", attuned: true })?.bonus, 2);
  assert.equal(armorOfRow({ name: "Celestial Aegis" })?.bonus, 0, "nothing for one not attuned");
  // Its Armor Class counts only against the undead, which no suit's does.
  assert.equal(armorOfRow({ name: "Ghost Barding" }), null);
  assert.equal(matchWeapon({ name: "Blade of Petals" })?.name, "Shortsword");
  assert.equal(matchWeapon({ name: "Buzzing Greatsword" })?.name, "Greatsword");
  assert.equal(gearDefFor({ name: "Mjölnir" })?.weapon?.bonus, 4);
  // "+1 ... to the attack and damage rolls of that attack" is not the blade's.
  assert.equal(gearDefFor({ name: "Blade of the Dervish" })?.weapon?.bonus, undefined);
});

await test("The card of an item named with its base has the entry's text and the engine's numbers.", async () => {
  const route = await world.route("content/[kind]/[slug]");
  world.signIn(world.owner);
  const read = async (slug) => (await (await route.GET(new Request("http://test/"), { params: Promise.resolve({ kind: "items", slug }) })).json()).entry;
  const entry = await read("agile-half-plate");
  assert.equal(entry?.name, "Agile Armor");
  const card = buildItemSheet("Agile Half Plate", [{ ...entry.data, slug: entry.slug }]);
  assert.match(card.description, /instead of 2/);
  assert.equal(card.armor.ac, "15 + Dex (max 3)");
  assert.equal((await read("flame-tongue-scimitar"))?.name, "Flame Tongue");
});

finish();
