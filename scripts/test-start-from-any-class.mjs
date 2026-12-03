// "Start from the books" on a workshop subclass finds a subclass of any
// class. The picker searched the subclasses of the one class chosen beside
// it, a fighter's unless the author changed it, so a GM who typed "life
// domain" was told "Nothing in the books matched". With anyClass=1 the words
// typed find a subclass of any class a workshop subclass can sit under, each
// row says whose it is, and the copy lands under that class
// (src/lib/workshop/archetype-start.ts).
//
// A small pack built with the importer's own schema, a real throwaway
// database, and the route the picker calls.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3-multiple-ciphers";

const root = path.resolve(import.meta.dirname, "..");
const packDir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-start-any-class-"));
const pack = path.join(packDir, "open5e.sqlite");
{
  const importer = fs.readFileSync(path.join(import.meta.dirname, "import-open5e.mjs"), "utf8");
  const schema = /db\.exec\(`(\s*CREATE TABLE spells[\s\S]*?)`\);/.exec(importer)?.[1];
  assert.ok(schema, "the importer's schema is found");
  const db = new Database(pack);
  db.exec(schema);
  const archetype = db.prepare(`INSERT INTO archetypes (slug, name, document_slug, class_slug, data_json) VALUES (?, ?, ?, ?, ?)`);
  archetype.run("champion", "Champion", "wotc-srd", "fighter", "{}");
  archetype.run("hunter-captain", "Hunter Captain", "toh", "fighter", "{}");
  archetype.run("life-domain", "Life Domain", "wotc-srd", "cleric", "{}");
  archetype.run(
    "hunt-domain",
    "Hunt Domain",
    "toh",
    "cleric",
    JSON.stringify({ desc: "##### Blessing of the Hunter\n\nAt 1st level, you gain proficiency in Survival.\n\n##### Deadly Stalker\n\nAt 6th level, you can track a creature through any terrain." }),
  );
  // A class no workshop subclass can sit under.
  archetype.run("alchemist", "Alchemist", "odm-expanded", "artificer", "{}");
  db.close();
}
process.env.CONTENT_DB_PATH = pack;

const { openWorld } = await import("./lib/enforce-world.mjs");
const { removeTempDir } = await import("./lib/remove-temp-dir.mjs");
process.on("exit", () => removeTempDir(packDir));
const { createHomebrew } = await import("../src/lib/db/homebrew.ts");
const { blankClassData, workshopClassId } = await import("../src/lib/homebrew/class-data.ts");
const { draftFromCatalog } = await import("../src/app/workshop/homebrew/draft.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const world = await openWorld();
const route = await world.route("content/[kind]");
world.signIn(world.owner);
// The picker's own request: twelve rows while typing, thirty while browsing.
async function start(q, extra = {}) {
  const params = new URLSearchParams({ class: "fighter", mechanics: "1", limit: q ? "12" : "30", ...(q ? { q } : {}), ...extra });
  const response = await route.GET(new Request(`http://odm.test/api/content/archetypes?${params}`), { params: Promise.resolve({ kind: "archetypes" }) });
  assert.equal(response.status, 200);
  return (await response.json()).results;
}
const any = { anyClass: "1" };
const line = (row) => `${row.name} (${row.className ?? "-"}, ${row.classSlug ?? "-"})`;

await test("a search that does not ask for every class is the chosen class's, as it was", async () => {
  assert.deepEqual(await start("life domain"), []);
  assert.deepEqual((await start("life", { class: "cleric" })).map(line), ["Life Domain (-, -)"]);
  assert.deepEqual((await start("champion")).map((row) => row.name), ["Champion"]);
});

await test("words typed find a subclass of another class, and its row says whose it is", async () => {
  const found = await start("life domain", any);
  assert.deepEqual(found.map(line), ["Life Domain (Cleric, cleric)"]);
  // The copy is read as that class's subclass: the bundled table's names.
  assert.equal(found[0].table.classSlug, "cleric");
  assert.ok(Object.values(found[0].table.levels).flat().some((feature) => feature.n === "Disciple of Life"), JSON.stringify(found[0].table.levels).slice(0, 200));
  const domains = await start("domain", any);
  assert.deepEqual(domains.map(line), ["Hunt Domain (Cleric, cleric)", "Life Domain (Cleric, cleric)"]);
  // A pack subclass's prose is read at its own class's subclass level (a cleric's is 1st).
  const hunt = domains[0].table;
  assert.equal(hunt.classSlug, "cleric");
  assert.deepEqual(hunt.levels["1"].map((feature) => feature.n), ["Blessing of the Hunter"]);
  assert.deepEqual(hunt.levels["6"].map((feature) => feature.n), ["Deadly Stalker"]);
  const draft = draftFromCatalog("archetype", domains[0], { classSlug: domains[0].classSlug });
  assert.equal(draft.data.classSlug, "cleric", "the copy lands under the class the row names");
  assert.deepEqual(Object.keys(draft.data.levels), ["1", "6"]);
});

await test("the chosen class's subclasses lead where they are as near, and browsing is still that class's list", async () => {
  assert.deepEqual((await start("hunt", any)).map(line), ["Hunter Captain (Fighter, fighter)", "Hunt Domain (Cleric, cleric)"]);
  assert.deepEqual((await start("hunt", { ...any, class: "cleric" })).map(line), ["Hunt Domain (Cleric, cleric)", "Hunter Captain (Fighter, fighter)"]);
  assert.deepEqual((await start("", any)).map(line), ["Champion (-, -)", "Hunter Captain (-, -)"]);
  assert.deepEqual((await start("  ", any)).map((row) => row.name), ["Champion", "Hunter Captain"]);
  assert.equal((await start("a", { ...any, limit: "2" })).length, 2);
});

await test("a class no workshop subclass can sit under is not searched", async () => {
  assert.deepEqual(await start("alchemist", any), []);
  assert.deepEqual((await start("alchemist", { class: "artificer" })).map((row) => row.name), ["Alchemist"], "asked for by its own class, as before");
});

await test("the table's own subclasses are found under their classes, a workshop class's by its name", async () => {
  const spellblade = createHomebrew(world.owner.id, { kind: "class", name: "Spellblade", data: blankClassData() });
  createHomebrew(world.owner.id, { kind: "archetype", name: "Oath of Ash", data: { classSlug: "paladin", levels: {} } });
  createHomebrew(world.owner.id, { kind: "archetype", name: "Order of the Mirror", data: { classSlug: workshopClassId(spellblade.id), levels: {} } });
  createHomebrew(world.owner.id, { kind: "archetype", name: "Ash Walker", data: { levels: {} } });
  assert.deepEqual((await start("oath of ash", any)).map(line), ["Oath of Ash (Paladin, paladin)"]);
  assert.deepEqual((await start("mirror", any)).map(line), [`Order of the Mirror (Spellblade, ${workshopClassId(spellblade.id)})`]);
  // One that names no class is offered under every class: one row, not twelve.
  assert.deepEqual((await start("ash walker", any)).map((row) => row.name), ["Ash Walker"]);
  const ash = await start("ash", any);
  assert.equal(new Set(ash.map((row) => row.slug)).size, ash.length);
});

await test("the picker asks for every class and copies under the class its row names", () => {
  const picker = fs.readFileSync(path.join(root, "src/app/workshop/homebrew/CatalogStart.tsx"), "utf8");
  assert.match(picker, /kind === "archetype" \? \{ class: classSlug, mechanics: "1", anyClass: "1" \}/);
  assert.match(picker, /const picked = entry\.classSlug \?\? classSlug;\s+onPick\(entry, \{ classSlug: picked \}\);/);
  assert.match(picker, /\{entry\.className \? <span data-row-class/, "and shows the class on the row");
});

world.close();
console.log(`\n${passed} start-from-any-class tests passed`);
