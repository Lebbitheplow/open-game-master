// This child process loads either the immutable old archive or the current tree.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import { seedWorld, snapshot } from "./upgrade-migration-fixtures.mjs";

const [tree, mode, output] = process.argv.slice(2);
const here = (relative) => pathToFileURL(path.join(tree, relative)).href;
assert.equal(process.env.ODM_SQLITE_DRIVER, "native");
assert.ok(process.env.ODM_ENV_FILE && !fs.existsSync(process.env.ODM_ENV_FILE), "settings file must be absent");
assert.ok(process.env.CONTENT_DB_PATH && !fs.existsSync(process.env.CONTENT_DB_PATH), "content must be isolated and absent");
assert.ok(path.isAbsolute(process.env.SQLITE_DB_PATH));
// Boot may read synthetic workshop rows but must never discover a service.
globalThis.fetch = async () => { throw new Error("Network forbidden in migration fixture"); };
register(here(mode === "server" ? "scripts/lib/register-routes.mjs" : "scripts/lib/register-alias.mjs"), import.meta.url);
const { databaseOpenCount } = await import(here("src/lib/db/driver.ts"));
if (mode === "server") {
  await import(here("src/lib/db/sheets.ts"));
  const { refreshPageIsolation } = await import(here("src/lib/addons/store.ts"));
  refreshPageIsolation();
  const { syncWorkshopClasses } = await import(here("src/lib/db/homebrew.ts"));
  syncWorkshopClasses();
}
const { getDatabase, closeDatabaseForRestore } = await import(here("src/lib/db/core.ts"));
const db = getDatabase();
assert.equal(db.engine, "native");
assert.equal(db.encrypted, true);
assert.equal(Object.values(db.pragma("cipher")[0])[0], "chacha20");
if (mode === "seed-carry" || mode === "seed-no-carry") {
  if (mode === "seed-carry") {
    const { ensurePendingColumns } = await import(here("src/lib/db/dm-turns.ts"));
    ensurePendingColumns();
  }
  seedWorld(db, mode === "seed-carry");
}
const integrity = db.pragma("integrity_check");
const foreignKeys = db.pragma("foreign_key_check");
assert.deepEqual(integrity, [{ integrity_check: "ok" }]);
assert.deepEqual(foreignKeys, []);
assert.equal(databaseOpenCount(), 1, "exactly one native world handle per boot");
fs.writeFileSync(output, JSON.stringify({ ...snapshot(db), engine: db.engine, encrypted: db.encrypted, integrity, foreignKeys, worldOpens: databaseOpenCount() }, null, 2));
db.pragma("wal_checkpoint(TRUNCATE)");
// The old source exports the same restore closer; close explicitly before copying.
closeDatabaseForRestore();
console.log(`migration child: ${mode}, native chacha20, integrity ok, one world open`);
