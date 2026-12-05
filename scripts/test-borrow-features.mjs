// What the workshop's "Borrow a feature" box holds (src/app/workshop/
// homebrew/BorrowFeature.tsx). A GM reported that the subclass form's box
// "seems to have a hardcoded list": it did. It held the subclass features of
// the SRD's twelve classes and nothing else, so a class's own feature (Sneak
// Attack), a setting class's (a Netrunner's), a content-pack subclass's (a
// Tome of Heroes Chaplain's) and the table's own workshop features were never
// found there, whatever was typed. Now one box serves both forms: the
// browser's tables for the twelve classes and their subclasses, and the
// server's search for the rest (src/lib/workshop/feature-rows.ts).
//
// A small pack built with the importer's own schema, a real throwaway
// database, and the route the box calls.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3-multiple-ciphers";

const root = path.resolve(import.meta.dirname, "..");
const packDir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-borrow-features-"));
const pack = path.join(packDir, "open5e.sqlite");
{
  const importer = fs.readFileSync(path.join(import.meta.dirname, "import-open5e.mjs"), "utf8");
  const schema = /db\.exec\(`(\s*CREATE TABLE spells[\s\S]*?)`\);/.exec(importer)?.[1];
  assert.ok(schema, "the importer's schema is found");
  const db = new Database(pack);
  db.exec(schema);
  db.prepare(`INSERT INTO documents (slug, name, title, license, author, url, data_json) VALUES ('toh', 'Tome of Heroes', 'Tome of Heroes', '', '', '', '{}')`).run();
  db.prepare(`INSERT INTO classes (slug, name, document_slug, hit_die, data_json) VALUES ('fighter', 'Fighter', 'wotc-srd', 10, '{}')`).run();
  const archetype = db.prepare(`INSERT INTO archetypes (slug, name, document_slug, class_slug, data_json) VALUES (?, ?, ?, 'fighter', ?)`);
  // A subclass only the pack has, printed as the pack prints one.
  archetype.run(
    "chaplain",
    "Chaplain",
    "toh",
    JSON.stringify({
      desc: [
        "Chaplains march with the rank and file.",
        "##### Student of Faith",
        "When you choose this archetype at 3rd level, you gain proficiency in the Insight, Medicine, or Religion skill.",
        "##### Field Medic",
        "Beginning at 3rd level, you can use an action to spend one of your Hit Dice and regain hit points.",
        "##### Rally the Troops",
        "Starting at 7th level, you can use an action to urge your companions to fight on.",
      ].join("\n\n"),
    }),
  );
  // One the bundled tables carry: the browser has it, under the engine's names.
  archetype.run("champion", "Champion", "wotc-srd", JSON.stringify({ desc: "##### Improved Critical\n\nBeginning at 3rd level, your weapon attacks score a critical hit on a roll of 19 or 20." }));
  db.close();
}
process.env.CONTENT_DB_PATH = pack;

const { openWorld } = await import("./lib/enforce-world.mjs");
const { removeTempDir } = await import("./lib/remove-temp-dir.mjs");
process.on("exit", () => removeTempDir(packDir));
const { servedFeatures } = await import("../src/lib/workshop/feature-rows.ts");
const { featuresMatching } = await import("../src/lib/workshop/feature-catalog.ts");
const { classFeatureCatalog } = await import("../src/lib/workshop/class-feature-catalog.ts");
const { createHomebrew } = await import("../src/lib/db/homebrew.ts");
const { blankClassData, workshopClassId } = await import("../src/lib/homebrew/class-data.ts");
const { SERVER_FEATURES } = await import("../src/lib/capabilities.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const world = await openWorld();
const route = await world.route("content/[kind]");
world.signIn(world.owner);
const mine = [world.owner.id];
const line = (row) => `${row.name} (${[row.className, row.subclass].filter(Boolean).join(", ")}) ${row.level} ${row.source}`;
// What the box shows for what is typed: its own tables and the server's rows,
// matched together as BorrowFeature matches them.
const box = (q, served) => featuresMatching([...classFeatureCatalog(), ...served], q);
async function ask(q, extra = {}) {
  const params = new URLSearchParams({ q, limit: "200", ...extra });
  const response = await route.GET(new Request(`http://odm.test/api/content/features?${params}`), { params: Promise.resolve({ kind: "features" }) });
  assert.equal(response.status, 200);
  return (await response.json()).results;
}

await test("the box holds a class's own features in the subclass form too, from the browser's tables", () => {
  // The subclass form searched subclass features only.
  assert.equal(box("sneak attack", [])[0].name, "Sneak Attack");
  assert.equal(box("evasion", []).length, 2);
  assert.ok(box("improved critical", []).some((row) => row.subclass === "Champion"));
  const forms = ["ArchetypeFields.tsx", "ClassFields.tsx"].map((file) => fs.readFileSync(path.join(root, "src/app/workshop/homebrew", file), "utf8"));
  assert.match(forms[0], /dynamic\(\(\) => import\("@\/app\/workshop\/homebrew\/BorrowFeature"\)/, "the subclass form loads the shared box when a subclass is opened");
  assert.match(forms[1], /import \{ BorrowFeature \} from "@\/app\/workshop\/homebrew\/BorrowFeature";/);
  for (const form of forms) {
    assert.doesNotMatch(form, /function BorrowFeature/, "neither form keeps a box of its own");
    assert.match(form, /<BorrowFeature taken=\{taken\} full=\{full\}/);
  }
  const shared = fs.readFileSync(path.join(root, "src/app/workshop/homebrew/BorrowFeature.tsx"), "utf8");
  assert.match(shared, /const own = classFeatureCatalog\(\);/);
  assert.match(shared, /featuresMatching\(\[\.\.\.own, \.\.\.served\], query\)/);
});

await test("the server finds a setting class's features and its subclass's, which the browser does not carry", () => {
  const found = servedFeatures({ userIds: mine, q: "netrunner" });
  assert.ok(found.length > 10, `${found.length} rows`);
  assert.ok(found.every((row) => row.className === "Netrunner" && row.source === "bundled" && row.document === "Open Game Master"));
  assert.ok(found.some((row) => row.subclass === ""), "the class's own");
  assert.ok(found.some((row) => row.subclass !== ""), "and its subclass's");
  assert.ok(found.every((row) => row.name && row.level >= 1 && row.level <= 20));
  assert.ok(found.some((row) => row.text.length > 0), "with their words");
  // None of the twelve classes' own: the browser has those.
  assert.deepEqual(servedFeatures({ userIds: mine, q: "sneak attack" }).filter((row) => row.classId === "rogue"), []);
});

await test("the server finds a pack subclass's features by the feature, by the subclass, and by words in any order", () => {
  assert.deepEqual(servedFeatures({ userIds: mine, q: "field medic" }).map(line), ["Field Medic (Fighter, Chaplain) 3 open5e"]);
  assert.deepEqual(
    servedFeatures({ userIds: mine, q: "chaplain" }).map(line),
    ["Student of Faith (Fighter, Chaplain) 3 open5e", "Field Medic (Fighter, Chaplain) 3 open5e", "Rally the Troops (Fighter, Chaplain) 7 open5e"],
  );
  assert.deepEqual(servedFeatures({ userIds: mine, q: "troops rally" }).map((row) => row.name), ["Rally the Troops"]);
  assert.deepEqual(servedFeatures({ userIds: mine, q: "fighter medic" }).map((row) => row.name), ["Field Medic"], "class and feature typed together");
  assert.equal(servedFeatures({ userIds: mine, q: "field medic" })[0].document, "Tome of Heroes");
  // A subclass the bundled tables carry is the browser's, under the names the engines run.
  assert.deepEqual(servedFeatures({ userIds: mine, q: "improved critical" }).filter((row) => row.subclass === "Champion"), []);
});

await test("the server finds the table's own workshop classes' and subclasses' features, and nobody else's", () => {
  const spellblade = createHomebrew(world.owner.id, {
    kind: "class",
    name: "Spellblade",
    data: { ...blankClassData(), levels: { 2: [{ n: "Runed Edge", d: "Your blade carries a rune." }] } },
  });
  createHomebrew(world.owner.id, { kind: "archetype", name: "Oath of Ash", data: { classSlug: "paladin", levels: { 3: [{ n: "Cinder Vow", d: "You swear by the ashes." }] } } });
  createHomebrew(world.owner.id, {
    kind: "archetype",
    name: "Order of the Mirror",
    data: { classSlug: workshopClassId(spellblade.id), levels: { 3: [{ n: "Glass Step", d: "You step through a reflection." }] } },
  });
  assert.deepEqual(servedFeatures({ userIds: mine, q: "runed edge" }).map(line), ["Runed Edge (Spellblade) 2 homebrew"]);
  assert.deepEqual(servedFeatures({ userIds: mine, q: "cinder vow" }).map(line), ["Cinder Vow (Paladin, Oath of Ash) 3 homebrew"]);
  assert.deepEqual(servedFeatures({ userIds: mine, q: "glass step" }).map(line), ["Glass Step (Spellblade, Order of the Mirror) 3 homebrew"], "a subclass of a workshop class names the class");
  assert.deepEqual(servedFeatures({ userIds: mine, q: "oath of ash" }).map((row) => row.name), ["Cinder Vow"]);
  assert.deepEqual(servedFeatures({ userIds: [], q: "cinder vow" }), [], "another shelf's is not offered");
  // Data saved in a shape no form writes is read as nothing, never thrown on.
  createHomebrew(world.owner.id, { kind: "archetype", name: "Oath of Nothing", data: { classSlug: "paladin", levels: "none" } });
  createHomebrew(world.owner.id, { kind: "archetype", name: "Oath of Blanks", data: { classSlug: "paladin", levels: { 3: [{ n: "  ", d: "Unnamed." }, null] } } });
  assert.deepEqual(servedFeatures({ userIds: mine, q: "oath of nothing" }), []);
  assert.deepEqual(servedFeatures({ userIds: mine, q: "oath of blanks" }), []);
});

await test("the box lists the server's rows among its own, the nearest first, and never under words they do not match", () => {
  const served = servedFeatures({ userIds: mine, q: "vow" });
  const shown = box("vow", served);
  assert.ok(shown.some((row) => row.name === "Cinder Vow" && row.source === "homebrew"));
  assert.ok(shown.some((row) => /Vow of Enmity/.test(row.name) && !row.source), "the SRD's own beside it");
  // The answer to what was typed a moment ago, under what is typed now.
  assert.deepEqual(box("field medic", served).map((row) => row.name), []);
  assert.deepEqual(box("field medic", servedFeatures({ userIds: mine, q: "field medic" })).map((row) => row.name), ["Field Medic"]);
  // Each row has a key of its own, so two of a name are two rows.
  const all = servedFeatures({ userIds: mine, q: "ability score improvement" });
  assert.equal(new Set(all.map((row) => row.slug)).size, all.length);
});

await test("the route answers the box, waits for two letters and keeps to its limit", async () => {
  assert.deepEqual((await ask("field medic")).map(line), ["Field Medic (Fighter, Chaplain) 3 open5e"]);
  assert.deepEqual((await ask("cinder vow")).map((row) => row.source), ["homebrew"]);
  assert.deepEqual(await ask("f"), []);
  assert.deepEqual(await ask(""), []);
  assert.equal((await ask("feature", { limit: "3" })).length <= 3, true);
  assert.equal((await ask("the", { limit: "5" })).length, 5);
  assert.ok((await ask("the", { limit: "5000" })).length <= 200);
  assert.equal(SERVER_FEATURES.featureSearch, true, "this server says it has the search");
  const shared = fs.readFileSync(path.join(root, "src/app/workshop/homebrew/BorrowFeature.tsx"), "utf8");
  assert.match(shared, /hostOffers\(useCapabilities\(\), "featureSearch"\)/, "an older host is not asked");
  assert.match(shared, /if \(!offered \|\| textKey\(asked\)\.length < 2\) \{\s+return;/);
});

world.close();
console.log(`\n${passed} borrow feature tests passed`);
