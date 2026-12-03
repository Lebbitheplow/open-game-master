// The fight roster's monster search lists a name once. A GM reported that
// the dropdowns for things in the books "have duplicates": the roster adds a
// creature by its name, a name deploys one block, and the search still listed
// the name once for every book that prints it (two Goblins, two Owlbears,
// every dragon twice), each chip doing what the other did. The forge's
// search, which copies a block by its slug, keeps every book's.
//
// A small pack built with the importer's own schema, a real throwaway
// database, and the route the roster calls.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3-multiple-ciphers";

const packDir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-roster-one-name-"));
const pack = path.join(packDir, "open5e.sqlite");
{
  const importer = fs.readFileSync(path.join(import.meta.dirname, "import-open5e.mjs"), "utf8");
  const schema = /db\.exec\(`(\s*CREATE TABLE spells[\s\S]*?)`\);/.exec(importer)?.[1];
  assert.ok(schema, "the importer's schema is found");
  const db = new Database(pack);
  db.exec(schema);
  const block = (name, hp) => JSON.stringify({ name, armor_class: 12, hit_points: hp, hit_dice: "2d6", strength: 8, dexterity: 14, constitution: 10, intelligence: 10, wisdom: 8, charisma: 8, challenge_rating: "1/4", cr: 0.25, type: "humanoid", actions: [{ name: "Scimitar", desc: "Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage." }] });
  const monster = db.prepare(`INSERT INTO monsters (slug, name, document_slug, cr, type, data_json) VALUES (?, ?, ?, 0.25, 'humanoid', ?)`);
  monster.run("goblin", "Goblin", "wotc-srd", block("Goblin", 7));
  monster.run("goblin-blackflag", "Goblin", "blackflag", block("Goblin", 10));
  monster.run("goblin-boss", "Goblin Boss", "wotc-srd", block("Goblin Boss", 21));
  monster.run("dust-goblin", "Dust Goblin", "tob", block("Dust Goblin", 5));
  monster.run("dust-goblin-2023", "Dust Goblin", "tob-2023", block("Dust Goblin", 6));
  db.close();
}
process.env.CONTENT_DB_PATH = pack;

const { openWorld } = await import("./lib/enforce-world.mjs");
const { removeTempDir } = await import("./lib/remove-temp-dir.mjs");
process.on("exit", () => removeTempDir(packDir));
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { resolveMonster } = await import("../src/lib/bestiary/index.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const world = await openWorld();
// A workshop is the table its author runs: the bestiary's own door.
const tableId = createWorkshop(world.owner.id, { title: "Roster" }).id;
const route = await world.route("campaigns/[campaignId]/dm/bestiary");
world.signIn(world.owner);
async function found(query) {
  const response = await route.GET(new Request(`http://odm.test/api/campaigns/${tableId}/dm/bestiary?${query}`), { params: Promise.resolve({ campaignId: tableId }) });
  assert.equal(response.status, 200);
  return (await response.json()).found;
}

await test("the roster's search lists each name once, as the creature that name deploys", async () => {
  const rows = await found("q=goblin&play=1");
  assert.deepEqual(rows.map((row) => row.name).sort(), ["Dust Goblin", "Goblin", "Goblin Boss"]);
  for (const row of rows) {
    assert.equal(resolveMonster(row.name, {})?.slug, row.slug, `${row.name}: the chip shows the creature its name puts in the fight`);
  }
});

await test("the forge's search, which copies by slug, keeps every book's creature", async () => {
  const rows = await found("q=goblin");
  assert.deepEqual(rows.map((row) => row.slug).sort(), ["dust-goblin", "dust-goblin-2023", "goblin", "goblin-blackflag", "goblin-boss"]);
});

world.close();
console.log(`\n${passed} roster name tests passed`);
