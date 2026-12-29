// What a picker's search box finds among the books' entries, and in what
// order. A GM reported that the dropdowns "sometimes can't find things": the
// search looked for the typed phrase whole inside the name, listed the finds
// by name and cut the list to the picker's twelve rows, so "variant human"
// missed "Human (Variant)", "chainmail" missed "Chain Mail", and "Shield"
// never showed the Shield, which sat behind a page of Animated and
// Arrow-Catching Shields. Every query here failed before the search read
// names word by word and listed the nearest find first
// (src/lib/language/text-logic.ts nameSearch).
//
// A small pack built with the importer's own schema, a real throwaway
// database, and the route the pickers call.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3-multiple-ciphers";

const packDir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-content-search-"));
const pack = path.join(packDir, "open5e.sqlite");
{
  const importer = fs.readFileSync(path.join(import.meta.dirname, "import-open5e.mjs"), "utf8");
  const schema = /db\.exec\(`(\s*CREATE TABLE spells[\s\S]*?)`\);/.exec(importer)?.[1];
  assert.ok(schema, "the importer's schema is found");
  const db = new Database(pack);
  db.exec(schema);
  const item = db.prepare(`INSERT INTO items (slug, name, document_slug, kind, rarity, cost, category, weight, data_json) VALUES (?, ?, ?, ?, '', '', '', 0, '{}')`);
  // Twelve names that hold "shield" and sort before the Shield itself: the
  // page a search for it used to end on.
  const SHIELDS = ["Animated Shield", "Arrow-Catching Shield", "Brooch of Shielding", "Club Shield", "Crusader's Shield", "Goblin Shield", "Grasping Shield", "Green Scale Shield", "Kite Shield", "Mirror Shield", "Recondite Shield", "Ring of Mind Shielding"];
  for (const name of [...SHIELDS, "Shield", "Shield +1", "Spellguard Shield"]) {
    item.run(name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name, "wotc-srd", name === "Shield" ? "armor" : "magic_item");
  }
  for (const name of ["Potion of Healing", "Potion of Greater Healing", "Chain Mail", "Longsword", "Earrings of the Agent", "Ring of Protection", "Alliance Rings"]) {
    item.run(name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name, "wotc-srd", "gear");
  }
  // What the pack files as armor that is none.
  const filed = db.prepare(`INSERT INTO items (slug, name, document_slug, kind, rarity, cost, category, weight, data_json) VALUES (?, ?, 'wotc-srd', 'armor', '', '', ?, 0, '{}')`);
  filed.run("mage-armor", "Mage Armor", "spell");
  filed.run("unarmored", "Unarmored", "no armor");
  filed.run("unarmored-defense-monk", "Unarmored Defense (Monk)", "class feature");
  // A Helm, a dozen magic helms that start with the word, and a plain one
  // that only holds it: what the builder's gear search has to reach past.
  item.run("helm", "Helm", "wotc-srd", "armor");
  item.run("open-helm", "Open Helm", "toh", "armor");
  for (const of of ["Awe", "Brilliance", "Comprehension", "Devils", "Embers", "Fangs", "Gales", "Hours", "Iron", "Jests", "Keys", "Lies"]) {
    item.run(`helm-of-${of.toLowerCase()}`, `Helm of ${of}`, "vom", "magic_item");
  }
  const monster = db.prepare(`INSERT INTO monsters (slug, name, document_slug, cr, type, data_json) VALUES (?, ?, ?, 1, 'beast', '{}')`);
  monster.run("goblin", "Goblin", "wotc-srd");
  monster.run("goblin-bf", "Goblin", "blackflag");
  monster.run("goblin-boss", "Goblin Boss", "wotc-srd");
  monster.run("dust-goblin", "Dust Goblin", "tob");
  monster.run("owlbear", "Owlbear", "wotc-srd");
  monster.run("giant-bat", "Giant Bat", "wotc-srd");
  monster.run("bat-giant", "Bat, Giant", "blackflag");
  monster.run("the-barbed", "The Barbed", "cc");
  const race = db.prepare(`INSERT INTO races (slug, name, document_slug, is_subrace, parent_slug, data_json) VALUES (?, ?, 'wotc-srd', 0, '', '{}')`);
  race.run("human", "Human");
  race.run("human-variant", "Human (Variant)");
  race.run("half-orc", "Half-Orc");
  const feat = db.prepare(`INSERT INTO feats (slug, name, document_slug, data_json) VALUES (?, ?, 'toh', '{}')`);
  feat.run("destinys-call", "Destiny’s Call");
  const spell = db.prepare(`INSERT INTO spells (slug, name, document_slug, level, school, classes_csv, ritual, concentration, aliases_csv, data_json) VALUES (?, ?, 'wotc-srd', ?, 'evocation', 'wizard', 0, 0, ?, '{}')`);
  spell.run("dancing-lights", "Dancing Lights", 0, "");
  spell.run("light", "Light", 0, "");
  spell.run("acid-arrow", "Acid Arrow", 2, "melf's acid arrow");
  spell.run("fireball", "Fireball", 3, "");
  spell.run("delayed-blast-fireball", "Delayed Blast Fireball", 7, "");
  db.close();
}
process.env.CONTENT_DB_PATH = pack;

const { openWorld } = await import("./lib/enforce-world.mjs");
const { removeTempDir } = await import("./lib/remove-temp-dir.mjs");
process.on("exit", () => removeTempDir(packDir));
const { nameSearch, nearestFirst, searchNamed } = await import("../src/lib/language/text-logic.ts");
const content = await import("../src/lib/content/index.ts");
const { createHomebrew } = await import("../src/lib/db/homebrew.ts");
const { bundledSpellRows } = await import("../src/lib/rulebook/catalog-rows.ts");
const { bundledGearRows } = await import("../src/lib/workshop/bundled-gear-rows.ts");
const { bundledRaceRows } = await import("../src/lib/workshop/catalog-mechanics.ts");
const { hazardCatalog } = await import("../src/lib/workshop/hazard-catalog.ts");
const { checklistSpellsMatching } = await import("../src/lib/srd/spell-lists.ts");
const { featuresMatching, subclassFeatureCatalog } = await import("../src/lib/workshop/feature-catalog.ts");
const { classFeatureCatalog } = await import("../src/lib/workshop/class-feature-catalog.ts");
const { subclassNamesFor } = await import("../src/lib/srd/features.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}
const names = (rows) => rows.map((row) => row.name);

const world = await openWorld();
const route = await world.route("content/[kind]");
world.signIn(world.owner);
// The picker's own request: twelve rows while typing.
async function picker(kind, q, extra = {}) {
  const params = new URLSearchParams({ q, limit: "12", ...extra });
  const response = await route.GET(new Request(`http://odm.test/api/content/${kind}?${params}`), { params: Promise.resolve({ kind }) });
  assert.equal(response.status, 200);
  return (await response.json()).results;
}

await test("a name is ranked by how near it is to what was typed", () => {
  const rank = (query, ...spellings) => nameSearch(query)(...spellings);
  // 0: the name itself, whatever its case, accents, apostrophes or hyphens.
  assert.equal(rank("shield", "Shield"), 0);
  assert.equal(rank("destinys call", "Destiny’s Call"), 0);
  assert.equal(rank("half orc", "Half-Orc"), 0);
  assert.equal(rank("epee", "Épée"), 0);
  // 1: the name starts with it, word by word.
  assert.equal(rank("shield", "Shield of Faith"), 1);
  assert.equal(rank("rat", "Ratfolk"), 1);
  assert.equal(rank("fire b", "Fire Bolt"), 1);
  // 2: every word typed starts a word of the name, in any order.
  assert.equal(rank("variant human", "Human (Variant)"), 2);
  assert.equal(rank("healing potion", "Potion of Healing"), 2);
  assert.equal(rank("shield", "Animated Shield"), 2);
  // 3 and 4: a word typed longer than the name's, or words written together
  // or apart, at the name's start and after it.
  assert.equal(rank("goblins", "Goblin"), 3);
  assert.equal(rank("longswords", "Longsword"), 3);
  assert.equal(rank("witches", "Witch"), 3);
  assert.equal(rank("chainmail", "Chain Mail"), 3);
  assert.equal(rank("halforc", "Half-Orc"), 3);
  assert.equal(rank("owl bear", "Owlbear"), 3);
  assert.equal(rank("fire ball", "Fireball"), 3);
  assert.equal(rank("goblins", "Dust Goblin"), 4);
  assert.equal(rank("chainmail", "Animated Chain Mail"), 4);
  assert.equal(rank("fire ball", "Delayed Blast Fireball"), 4);
  // 5: inside a word, which the search always found and still does, last.
  assert.equal(rank("ring", "Earrings of the Agent"), 5);
  assert.equal(rank("shield", "Brooch of Shielding"), 1 + 1, "a word that starts with it is not inside it");
  assert.equal(rank("shield", "Mindshield"), 5);
  // None: a word the name has no part of, an ending on a word too short to
  // carry one, three letters more than the name's word.
  assert.equal(rank("shield wall", "Shield"), null);
  assert.equal(rank("ofs", "Potion of Healing"), null);
  assert.equal(rank("goblinoid", "Goblin"), null);
  assert.equal(rank("magic missle", "Magic Missile"), null, "a misspelling is not found");
  // Several spellings take the nearest; an empty box finds every name alike.
  assert.equal(rank("melfs acid arrow", "Acid Arrow", "melf's acid arrow"), 0);
  assert.equal(rank("melf", "Acid Arrow", "melf's acid arrow"), 1);
  assert.equal(rank("", "Anything"), 0);
  assert.equal(rank(" & ", "Anything"), 0, "symbols alone are an empty box");
  // A bonus is searched as written.
  assert.equal(rank("+1", "Longsword +1"), 2);
  assert.equal(rank("+1", "Mason's Tools (10 GP)"), null);
});

await test("the finds keep the order they came in within a rank, and an ordering alone drops nothing", () => {
  const rows = ["Animated Shield", "Brooch of Shielding", "Mindshield", "Shield", "Shield of Faith", "Wand"];
  assert.deepEqual(searchNamed(rows, "shield", (row) => [row]), ["Shield", "Shield of Faith", "Animated Shield", "Brooch of Shielding", "Mindshield"]);
  assert.deepEqual(nearestFirst(rows, "shield", (row) => [row]).at(-1), "Wand");
  assert.deepEqual(searchNamed(rows, "", (row) => [row]), rows);
});

await test("the picker finds an entry by its words in any order, run together, apart, or with an ending", async () => {
  assert.deepEqual(names(await picker("races", "variant human")), ["Human (Variant)"]);
  assert.deepEqual(names(await picker("items", "healing potion")), ["Potion of Greater Healing", "Potion of Healing"]);
  assert.ok(names(await picker("feats", "destinys call")).includes("Destiny’s Call"));
  assert.deepEqual(names(await picker("items", "longswords")), ["Longsword"]);
  assert.deepEqual(names(await picker("items", "chainmail")), ["Chain Mail"]);
  assert.deepEqual(names(await picker("monsters", "owl bear")), ["Owlbear"]);
  assert.deepEqual(names(await picker("races", "halforc")), ["Half-Orc"]);
  assert.deepEqual(names(await picker("spells", "fire ball")), ["Fireball", "Delayed Blast Fireball"]);
  assert.deepEqual(names(await picker("spells", "melfs acid arrow")), ["Acid Arrow"], "a spell by another name it is printed under");
  // Both books' goblins, the SRD's and Black Flag's, then the names that
  // start with it, then the rest.
  assert.deepEqual(
    (await picker("monsters", "goblins")).map((row) => `${row.name} (${row.documentSlug})`),
    ["Goblin (wotc-srd)", "Goblin (blackflag)", "Goblin Boss (wotc-srd)", "Dust Goblin (tob)"],
  );
  assert.deepEqual(names(await picker("monsters", "giant bat")), ["Giant Bat", "Bat, Giant"], "the same creature under either book's name");
});

await test("the entry typed leads the picker's twelve rows instead of falling off them", async () => {
  const shields = names(await picker("items", "Shield"));
  assert.equal(shields.length, 12);
  assert.deepEqual(shields.slice(0, 3), ["Shield", "Shield +1", "Animated Shield"]);
  assert.equal(shields.at(-1), "Mirror Shield", "then the names with a word that starts with it, in name order, and those are the ones cut");
  // (The spells ODM wrote itself are served beside the pack's.)
  const lights = names(await picker("spells", "Light"));
  assert.equal(lights[0], "Light");
  assert.ok(lights.indexOf("Dancing Lights") > lights.indexOf("Lightning Lure"), "a name that starts with it before one that holds it later");
  assert.deepEqual(names(await picker("items", "ring")), ["Ring of Mind Shielding", "Ring of Protection", "Alliance Rings", "Earrings of the Agent"]);
  assert.deepEqual(names(await picker("items", "rings")), ["Alliance Rings", "Ring of Mind Shielding", "Ring of Protection", "Earrings of the Agent"]);
  // A looser reading never outranks a name that holds what was typed.
  assert.deepEqual(names(await picker("monsters", "then")), ["The Barbed"]);
});

await test("pages follow on from one another in the same order", async () => {
  const whole = names(content.searchItems({ q: "shield", limit: 15 }));
  assert.equal(new Set(whole).size, 15);
  const paged = [0, 5, 10].flatMap((offset) => names(content.searchItems({ q: "shield", limit: 5, offset })));
  assert.deepEqual(paged, whole);
  assert.deepEqual(names(content.searchItems({ limit: 3 })), ["Alliance Rings", "Animated Shield", "Arrow-Catching Shield"], "an empty search is still the table in name order");
});

await test("a lookup that searches and then takes the exact name still gets it, on the first page", () => {
  // The engine's callers ask for a handful of rows and look for the whole
  // name among them (src/lib/dm/item-summary.ts, trade-value.ts,
  // src/lib/characters/catalog.ts): the row was cut off before.
  const wanted = content.searchItems({ q: "Shield", limit: 5 });
  assert.equal(wanted[0].name, "Shield");
  assert.equal(content.findSpellByName("Melf's Acid Arrow")?.name, "Acid Arrow");
  assert.equal(content.findSpellByName("Light")?.name, "Light");
  assert.equal(content.findSpellByName("Lights"), null, "a near name is not the spell");
  assert.equal(content.searchMonsters({ q: "goblin", limit: 1 })[0].slug, "goblin");
});

await test("the table's own entries lead where they are as near, and never push the entry typed down", async () => {
  createHomebrew(world.owner.id, { kind: "item", name: "Shield of Thorns", data: { itemKind: "armor" } });
  createHomebrew(world.owner.id, { kind: "item", name: "Bone Shield", data: { itemKind: "armor" } });
  const found = await picker("items", "shield");
  assert.deepEqual(
    found.slice(0, 5).map((row) => `${row.name} (${row.source})`),
    ["Shield (open5e)", "Shield of Thorns (homebrew)", "Shield +1 (open5e)", "Bone Shield (homebrew)", "Animated Shield (open5e)"],
  );
  assert.deepEqual(names(await picker("items", "thorn shields")), ["Shield of Thorns"]);
});

await test("a picker that leaves rows out asks for more than twelve, so the rows it does show are found", async () => {
  // The builder's gear search hides magic items (EquipmentSection's
  // isMagicRow) after the server has cut the answer to its limit.
  const shown = (rows) => rows.filter((row) => row.kind !== "magic_item").map((row) => row.name);
  assert.deepEqual(shown(await picker("items", "helm")), ["Helm"], "twelve rows are the Helm and eleven magic helms");
  assert.deepEqual(shown(await picker("items", "helm", { limit: "30" })), ["Helm", "Open Helm"]);
  const gearSearch = fs.readFileSync(path.join(import.meta.dirname, "..", "src/app/characters/builder/EquipmentSection.tsx"), "utf8");
  assert.match(gearSearch, /const GEAR_SEARCH = \{ limit: "30" \};/);
  assert.match(gearSearch, /extraParams=\{GEAR_SEARCH\}\s+placeholder=\{t\("Search items/, "the gear search asks for thirty");
});

await test("the armor shelf holds armor: not the spell, the class feature or the bare skin the pack files beside it", async () => {
  const shelf = names(await picker("items", "", { kind: "armor", limit: "30" }));
  assert.ok(shelf.includes("Helm"), "a suit is on the shelf");
  for (const name of ["Mage Armor", "Unarmored", "Unarmored Defense (Monk)"]) {
    assert.ok(!shelf.includes(name), `${name} is nothing anyone carries`);
    assert.deepEqual(names(await picker("items", name)), [], `nor does the search offer ${name}`);
  }
});

await test("the bundled book and the checklist answer the same way with no pack", () => {
  assert.equal(bundledSpellRows("fire ball")[0]?.name, "Fireball");
  assert.equal(bundledSpellRows("shield")[0]?.name, "Shield");
  assert.equal(bundledGearRows("chainmail")[0]?.name, "Chain Mail");
  assert.equal(bundledGearRows("longswords")[0]?.name, "Longsword");
  assert.ok(names(bundledRaceRows("hill dwarf", [])).includes("Dwarf (Hill)"));
  assert.ok(names(bundledRaceRows("halforc", [])).includes("Half-Orc"));
  assert.ok(hazardCatalog("poisons").length > 0);
  assert.equal(hazardCatalog("no such hazard").length, 0);
  assert.equal(checklistSpellsMatching("fire ball")[0]?.name, "Fireball");
  assert.equal(checklistSpellsMatching("shield")[0]?.name, "Shield");
});

await test("the workshop's borrow boxes find a feature the same way, and list every find", () => {
  // The subclass form's box and the class form's (BorrowFeature): each
  // matched one whole phrase and showed its first twenty-four finds in
  // table order.
  const subclassBox = (q) => featuresMatching(subclassFeatureCatalog(), q);
  const classBox = (q) => featuresMatching(classFeatureCatalog(), q);
  const oaths = new Set(subclassBox("oath").map((row) => row.subclass));
  assert.deepEqual(subclassNamesFor("paladin").filter((name) => !oaths.has(name)), [], "every oath's features, not the first three oaths'");
  const domains = new Set(classBox("domain").map((row) => row.subclass).filter(Boolean));
  assert.deepEqual(subclassNamesFor("cleric").filter((name) => !domains.has(name)), []);
  assert.equal(subclassBox("domain life").length, subclassBox("life domain").length);
  assert.ok(subclassBox("life domain").length > 0);
  assert.deepEqual(subclassBox("hunters prey").map((row) => row.name), ["Hunter's Prey"]);
  assert.deepEqual(subclassBox("wildshape").map((row) => row.name), ["Combat Wild Shape", "Elemental Wild Shape"]);
  assert.deepEqual(classBox("sneak attacks").map((row) => row.name), ["Sneak Attack"]);
  assert.ok(subclassBox("paladin aura").some((row) => row.name === "Aura of Devotion"), "class, subclass and feature typed together");
  // The nearest first: the feature named as typed ahead of the longer names.
  assert.match(subclassBox("spellcasting")[0].name, /^Spellcasting/);
  assert.equal(classBox("rage")[0].name, "Rage");
  assert.equal(classBox("extra attack").slice(0, 4).every((row) => row.name === "Extra Attack"), true);
  assert.deepEqual(subclassBox("o"), [], "one letter is not yet a search");
  assert.deepEqual(subclassBox("no such feature anywhere"), []);
  const source = fs.readFileSync(path.join(import.meta.dirname, "..", "src/app/workshop/homebrew/BorrowFeature.tsx"), "utf8");
  assert.match(source, /useMemo\(\(\) => featuresMatching\(/, "the box both forms share searches through featuresMatching");
});

world.close();
console.log(`\n${passed} content search tests passed`);
