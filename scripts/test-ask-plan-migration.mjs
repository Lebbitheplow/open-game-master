// A database made before the Plan scope of Ask (issue 1227) holds
// campaign_asks with CHECK (scope IN ('story','rules','sheet')), which
// refuses a planning ask. The boot schema pass rebuilds the table once
// (src/lib/db/schema/rebuilds.ts rebuildAskScopes): the rows and the index survive, the
// new scope is accepted, and a second boot changes nothing.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-ask-plan-migration-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");

register("./lib/register-alias.mjs", import.meta.url);

const { getDatabase, closeDatabaseForRestore } = await import("../src/lib/db/core.ts");
const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign } = await import("../src/lib/db/campaigns.ts");

const ddl = (db) => db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'campaign_asks'`).get().sql;
const indexed = (db) => Boolean(db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'idx_campaign_asks'`).get());
const insert = (db, id, campaignId, scope) =>
  db
    .prepare(`INSERT INTO campaign_asks (id, campaign_id, user_id, scope, question, created_at) VALUES (?, ?, 'u', ?, 'q', '2026-01-01T00:00:00.000Z')`)
    .run(id, campaignId, scope);

try {
  // A fresh database already takes the scope.
  let db = getDatabase();
  const owner = createUser(`owner-${randomBytes(3).toString("hex")}`, "x");
  const campaign = createCampaign(owner.id, { title: "Old", description: "", theme: "high-fantasy", maxPlayers: 4, startingLevel: 1, difficulty: "normal", gameSettings: {} });
  assert.ok(ddl(db).includes("'plan'"));
  assert.ok(indexed(db));

  // Put the table back the way a database from before this change holds it.
  db.exec(`
    DROP TABLE campaign_asks;
    CREATE TABLE campaign_asks (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL,
      character_id TEXT,
      visibility TEXT NOT NULL DEFAULT 'private'
        CHECK (visibility IN ('private','table')),
      scope TEXT NOT NULL CHECK (scope IN ('story','rules','sheet')),
      question TEXT NOT NULL,
      answer TEXT NOT NULL DEFAULT '',
      citations_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'answered'
        CHECK (status IN ('answered','failed')),
      created_at TEXT NOT NULL
    );
    CREATE INDEX idx_campaign_asks ON campaign_asks(campaign_id, created_at);
  `);
  insert(db, "old-ask", campaign.id, "rules");
  // A row with every column filled, to be read back whole after the rebuild.
  db.prepare(
    `INSERT INTO campaign_asks (id, campaign_id, user_id, character_id, visibility, scope, question, answer, citations_json, status, created_at)
     VALUES ('full-ask', ?, 'u2', 'sheet-1', 'table', 'story', 'Who is "the foreman"?', 'Nobody''s said.', '[{"kind":"fact","ref":"f1","quote":"q"}]', 'failed', '2026-02-02T00:00:00.000Z')`,
  ).run(campaign.id);
  const full = (handle) => handle.prepare(`SELECT id, campaign_id, user_id, character_id, visibility, scope, question, answer, citations_json, status, created_at FROM campaign_asks WHERE id = 'full-ask'`).get();
  const fullBefore = full(db);
  assert.throws(() => insert(db, "refused", campaign.id, "plan"), /CHECK/i, "the old table should refuse the scope");

  // The next boot.
  closeDatabaseForRestore();
  db = getDatabase();
  assert.ok(ddl(db).includes("('story','rules','sheet','plan')"), "the scope list was not widened");
  assert.ok(indexed(db), "the index went with the old table");
  const kept = db.prepare(`SELECT * FROM campaign_asks WHERE id = 'old-ask'`).get();
  assert.equal(kept.scope, "rules");
  assert.equal(kept.question, "q");
  assert.equal(kept.proposals_json, "[]", "the row has no proposals column");
  assert.deepEqual(full(db), fullBefore, "a row changed in the rebuild");
  // The rebuild runs with foreign keys off: they are on again after it, and
  // the table's own key still holds (an ask of no campaign is refused).
  assert.equal(Object.values(db.prepare(`PRAGMA foreign_keys`).get())[0], 1, "foreign keys were left off");
  assert.deepEqual(db.prepare(`PRAGMA foreign_key_check(campaign_asks)`).all(), []);
  assert.throws(() => insert(db, "orphan", "no-such-campaign", "plan"), /FOREIGN KEY/i);
  insert(db, "plan-ask", campaign.id, "plan");
  assert.throws(() => insert(db, "other", campaign.id, "secret"), /CHECK/i, "the scope is still checked");
  assert.equal(db.prepare(`SELECT 1 FROM sqlite_master WHERE name = 'campaign_asks_rebuilt'`).get(), undefined);

  // A boot after that leaves the table as it is.
  const before = ddl(db);
  closeDatabaseForRestore();
  db = getDatabase();
  assert.equal(ddl(db), before);
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM campaign_asks`).get().n, 3);
  // A campaign deleted afterwards still takes its asks with it.
  db.prepare(`DELETE FROM campaigns WHERE id = ?`).run(campaign.id);
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM campaign_asks`).get().n, 0, "the rebuilt table lost its cascade");
  closeDatabaseForRestore();
  console.log("test-ask-plan-migration: passed");
} finally {
  removeTempDir(dir);
}
