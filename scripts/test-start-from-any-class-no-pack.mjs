// The same search (scripts/test-start-from-any-class.mjs) on a server with
// no content pack: the bundled tables' subclasses answer for every class, as
// they do for one, each under its own class and with its features.
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";

process.env.CONTENT_DB_PATH = path.join(os.tmpdir(), `odm-no-such-pack-${process.pid}.sqlite`);

const { openWorld } = await import("./lib/enforce-world.mjs");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const world = await openWorld();
const route = await world.route("content/[kind]");
world.signIn(world.owner);
async function start(q, extra = {}) {
  const params = new URLSearchParams({ class: "fighter", mechanics: "1", limit: "12", q, ...extra });
  const response = await route.GET(new Request(`http://odm.test/api/content/archetypes?${params}`), { params: Promise.resolve({ kind: "archetypes" }) });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.packInstalled, false);
  return body.results;
}
const line = (row) => `${row.name} (${row.className ?? "-"}, ${row.classSlug ?? "-"})`;

await test("with no pack, one class's bundled subclasses answer as they did", async () => {
  assert.deepEqual((await start("champion")).map(line), ["Champion (-, -)"]);
  assert.deepEqual(await start("life domain"), []);
});

await test("with no pack, words typed find a bundled subclass of any class, with its features", async () => {
  const found = await start("life domain", { anyClass: "1" });
  assert.deepEqual(found.map(line), ["Life Domain (Cleric, cleric)"]);
  assert.equal(found[0].source, "bundled");
  assert.equal(found[0].table.classSlug, "cleric");
  assert.ok(Object.values(found[0].table.levels).flat().some((feature) => feature.n === "Disciple of Life"));
  assert.deepEqual((await start("champion", { anyClass: "1" })).map(line), ["Champion (Fighter, fighter)"]);
  const oaths = await start("oath", { anyClass: "1", limit: "30" });
  assert.ok(oaths.length >= 3 && oaths.every((row) => row.classSlug === "paladin"), oaths.map(line).join("; "));
  assert.equal(new Set(oaths.map((row) => row.slug)).size, oaths.length);
});

world.close();
console.log(`\n${passed} start-from-any-class (no pack) tests passed`);
