// A GM's own starters: what the forms build, what the route keeps, and that
// each person reaches only their own (src/lib/workshop/starters/saved-logic.ts,
// src/lib/db/user-starters.ts, /api/starters).
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-saved-starters-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.chdir(dir);
register("./lib/register-routes.mjs", import.meta.url);

const { getDatabase } = await import("../src/lib/db/core.ts");
const { createUser } = await import("../src/lib/db/users.ts");
const { mintSession } = await import("../src/lib/auth.ts");
const logic = await import("../src/lib/workshop/starters/saved-logic.ts");
const { loadStarters } = await import("../src/lib/workshop/starters/index.ts");
const listRoute = await import("../src/app/api/starters/route.ts");
const oneRoute = await import("../src/app/api/starters/[starterId]/route.ts");

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

const as = (user) => {
  globalThis.__odmTestToken = mintSession(user.id).token;
};
const call = async (handler, url, init = {}, params = {}) => {
  const response = await handler(new Request(`http://local${url}`, init), { params: Promise.resolve(params) });
  return { status: response.status, data: await response.json() };
};
const post = (body) => call(listRoute.POST, "/api/starters", { method: "POST", body: JSON.stringify(body) });

try {
  await test("each form builds its starter, and says when there is nothing to keep", () => {
    assert.deepEqual(logic.tableStarterRows("1. A\n\n  2. B \n"), ["1. A", "2. B"]);
    assert.equal(logic.fightStarterOf({ enemies: "", battlefield: "", scene: "", notes: "" }), null);
    const fight = logic.fightStarterOf({ enemies: "goblin x4\nhobgoblin", battlefield: "a ford", scene: "river", notes: "They flee at half." });
    assert.deepEqual(fight.enemies, [{ monster: "goblin", count: 4 }, { monster: "hobgoblin", count: 1 }]);
    assert.equal(logic.personStarterOf({ role: "", attitude: "friendly", trait: "", personality: null, goals: {}, statBlock: "" }), null);
    const person = logic.personStarterOf({ role: "innkeeper", attitude: "sly", trait: "Polishes one glass.", personality: { drive: 1, diligence: 0, boldness: 0, warmth: 2, empathy: 1, composure: 1 }, goals: { session: { text: "Learn who asked" } }, statBlock: " commoner " });
    assert.equal(person.attitude, "indifferent", "an attitude the engine does not know is not kept");
    assert.equal(person.session, "Learn who asked");
    assert.equal(person.statBlock, "commoner");
    const shop = logic.shopStarterOf({ kind: "smith", size: "town" }, [{ itemName: "Spear", qty: 8, priceCp: 100, note: "x" }, { itemName: " ", qty: 1, priceCp: 1 }]);
    assert.deepEqual(shop.stock, [{ itemName: "Spear", qty: 8, priceCp: 100 }]);
  });

  await test("a saved starter reads like a ready-made one of its kind", async () => {
    const saved = { id: "abc", kind: "person", name: "My barkeep", starter: { role: "innkeeper" }, createdAt: "", updatedAt: "" };
    assert.deepEqual(logic.asReadyMade(saved), { role: "innkeeper", id: "yours:abc", label: "My barkeep" });
    assert.equal(logic.asReadyMade({ ...saved, kind: "shop" }).name, "My barkeep");
    // And places have ready-made ones too.
    const all = await loadStarters("en");
    assert.ok(all.place.length >= 6 && all.place.every((place) => place.name && place.blurb));
  });

  await test("the kind's own fields are checked, and a bad one is named", () => {
    assert.equal(logic.readStarterBody("table", { rows: ["1. Coins"] }).ok, true);
    const bad = logic.readStarterBody("fight", { enemies: [] });
    assert.equal(bad.ok, false);
    assert.match(bad.error, /fight cannot be saved as a starter: enemies/);
    assert.equal(logic.readStarterBody("shop", { kind: "bakery" }).ok, false);
  });

  const gm = createUser("starter-gm", "x");
  const other = createUser("starter-other", "x");

  await test("save, list by kind, rename and delete through the routes", async () => {
    as(gm);
    const made = await post({ kind: "table", name: "My rumours", starter: { rows: ["1. The well is sour", "2. Boats are missing"] } });
    assert.equal(made.status, 201, JSON.stringify(made.data));
    await post({ kind: "place", name: "My inn", starter: { blurb: "Warm and loud." } });
    const tables = await call(listRoute.GET, "/api/starters?kind=table");
    assert.deepEqual(tables.data.starters.map((row) => row.name), ["My rumours"]);
    const renamed = await call(oneRoute.PATCH, `/api/starters/${made.data.starter.id}`, { method: "PATCH", body: JSON.stringify({ name: "Harbour rumours" }) }, { starterId: made.data.starter.id });
    assert.equal(renamed.data.starter.name, "Harbour rumours");
    // Someone else can neither see, rename nor delete it.
    as(other);
    assert.deepEqual((await call(listRoute.GET, "/api/starters")).data.starters, []);
    assert.equal((await call(oneRoute.PATCH, `/api/starters/${made.data.starter.id}`, { method: "PATCH", body: JSON.stringify({ name: "Mine now" }) }, { starterId: made.data.starter.id })).status, 404);
    assert.equal((await call(oneRoute.DELETE, `/api/starters/${made.data.starter.id}`, { method: "DELETE" }, { starterId: made.data.starter.id })).status, 404);
    as(gm);
    assert.equal((await call(oneRoute.DELETE, `/api/starters/${made.data.starter.id}`, { method: "DELETE" }, { starterId: made.data.starter.id })).status, 200);
    assert.deepEqual((await call(listRoute.GET, "/api/starters?kind=table")).data.starters, []);
  });

  await test("a bad starter is refused in words, and nobody signed out gets in", async () => {
    as(gm);
    const refused = await post({ kind: "fight", name: "Empty", starter: { enemies: [] } });
    assert.equal(refused.status, 400);
    assert.match(refused.data.error, /enemies/);
    assert.equal((await post({ kind: "spell", name: "x", starter: {} })).status, 400);
    globalThis.__odmTestToken = undefined;
    assert.equal((await call(listRoute.GET, "/api/starters")).status, 401);
  });

  await test("each kind keeps so many, then says to delete one", async () => {
    as(other);
    for (let index = 0; index < logic.SAVED_STARTERS_PER_KIND; index += 1) {
      assert.equal((await post({ kind: "place", name: `Place ${index}`, starter: { blurb: "" } })).status, 201);
    }
    const full = await post({ kind: "place", name: "One more", starter: { blurb: "" } });
    assert.equal(full.status, 409);
    assert.match(full.data.error, /Delete one you no longer use/);
    // Another kind is still open.
    assert.equal((await post({ kind: "table", name: "Still fine", starter: { rows: ["1. Yes"] } })).status, 201);
  });

  console.log(`test-saved-starters: ${passed} passed`);
} finally {
  globalThis.__odmTestToken = undefined;
  getDatabase().close();
  globalThis.__localRoleplayDb = undefined;
  removeTempDir(dir);
}
