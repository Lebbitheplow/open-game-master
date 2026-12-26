// Tables made again from their own stored DDL, for what ALTER TABLE cannot do:
// widen a CHECK, drop a UNIQUE. Each reads the DDL first and does nothing once
// it has run. Called from src/lib/db/schema/repairs.ts, in its order.
import type { SqliteDatabase } from "@/lib/db/driver";

// Widens homebrew_entries.kind to take 'hazard', then 'class' (a class
// made in the workshop), then 'option_pool' (a list of options a class
// teaches, src/lib/srd/workshop-pools.ts), then 'enhancement' (a rune or an
// enchantment laid on an owned item, src/lib/homebrew/enhancement-data.ts),
// then 'language' (src/lib/homebrew/language-data.ts).
// An older server reads a pool's
// row as a kind it does not list and passes over it. The new table is the stored DDL with the kind list
// widened, so every column the table has gained arrives as it is; detected
// from that DDL, so it runs once and is idempotent if interrupted.
export function rebuildHomebrewKinds(db: SqliteDatabase) {
  const ddl = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'homebrew_entries'`)
    .get() as { sql: string } | undefined;
  if (!ddl || ddl.sql.includes("'language'")) {
    return;
  }
  const widened = ddl.sql
    .replace(/CREATE TABLE\s+(?:IF NOT EXISTS\s+)?"?homebrew_entries"?/i, "CREATE TABLE homebrew_entries_rebuilt")
    .replace("'archetype','monster')", "'archetype','monster','hazard')")
    .replace("'monster','hazard')", "'monster','hazard','class')")
    .replace("'hazard','class')", "'hazard','class','option_pool')")
    .replace("'class','option_pool')", "'class','option_pool','enhancement')")
    .replace("'option_pool','enhancement')", "'option_pool','enhancement','language')");
  if (!widened.includes("'language'")) {
    return;
  }
  db.pragma("foreign_keys = OFF");
  try {
    db.exec(`
      DROP TABLE IF EXISTS homebrew_entries_rebuilt;
      ${widened};
      INSERT INTO homebrew_entries_rebuilt SELECT * FROM homebrew_entries;
      DROP TABLE homebrew_entries;
      ALTER TABLE homebrew_entries_rebuilt RENAME TO homebrew_entries;
    `);
  } finally {
    db.pragma("foreign_keys = ON");
  }
}

// Widens campaign_asks.scope to take 'plan'. As rebuildHomebrewKinds: the
// new table is the stored DDL with the list widened, detected from that DDL,
// so it runs once. In one transaction, so a run cut short leaves the old
// table whole and repeats on the next start. The table's index
// goes with the dropped table, so it is made again here. Nothing points at
// campaign_asks, so no cascade is suppressed while foreign keys are off.
export function rebuildAskScopes(db: SqliteDatabase) {
  const ddl = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'campaign_asks'`)
    .get() as { sql: string } | undefined;
  if (!ddl || ddl.sql.includes("'plan'")) {
    return;
  }
  const widened = ddl.sql
    .replace(/CREATE TABLE\s+(?:IF NOT EXISTS\s+)?"?campaign_asks"?/i, "CREATE TABLE campaign_asks_rebuilt")
    .replace("('story','rules','sheet')", "('story','rules','sheet','plan')");
  if (!widened.includes("'plan'")) {
    return;
  }
  db.pragma("foreign_keys = OFF");
  try {
    db.transaction(() => {
      db.exec(`
        DROP TABLE IF EXISTS campaign_asks_rebuilt;
        ${widened};
        INSERT INTO campaign_asks_rebuilt SELECT * FROM campaign_asks;
        DROP TABLE campaign_asks;
        ALTER TABLE campaign_asks_rebuilt RENAME TO campaign_asks;
        CREATE INDEX IF NOT EXISTS idx_campaign_asks
          ON campaign_asks(campaign_id, created_at);
      `);
    })();
  } finally {
    db.pragma("foreign_keys = ON");
  }
}

// Widens battle_tokens.kind to accept the DM's own board furniture.
//
// Foreign keys are off across the swap because DROP TABLE with them on
// enforces the table's own references while it goes, and the table is being
// replaced by an identical one a statement later. Nothing points AT
// battle_tokens, so no cascade is being suppressed here. The pragma is a
// no-op inside a transaction, which is why the copy is not wrapped in one;
// the guard above makes a half-finished run safe to repeat instead.
export function rebuildBattleTokens(db: SqliteDatabase) {
  const ddl = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'battle_tokens'`)
    .get() as { sql: string } | undefined;
  if (!ddl || ddl.sql.includes("'prop'")) {
    return;
  }
  db.pragma("foreign_keys = OFF");
  try {
    db.exec(`
      DROP TABLE IF EXISTS battle_tokens_rebuilt;

      CREATE TABLE battle_tokens_rebuilt (
        id TEXT PRIMARY KEY,
        map_id TEXT NOT NULL REFERENCES battle_maps(id) ON DELETE CASCADE,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('pc','enemy','npc','prop')),
        ref_id TEXT NOT NULL,
        name TEXT NOT NULL,
        x INTEGER NOT NULL,
        y INTEGER NOT NULL,
        moved_this_round INTEGER NOT NULL DEFAULT 0,
        light_radius INTEGER NOT NULL DEFAULT 0,
        hidden INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        UNIQUE (map_id, ref_id)
      );

      INSERT INTO battle_tokens_rebuilt
        (id, map_id, campaign_id, kind, ref_id, name, x, y, moved_this_round, light_radius, hidden, updated_at)
      SELECT id, map_id, campaign_id, kind, ref_id, name, x, y, moved_this_round, light_radius, 0, updated_at
      FROM battle_tokens;

      DROP TABLE battle_tokens;
      ALTER TABLE battle_tokens_rebuilt RENAME TO battle_tokens;
    `);
  } finally {
    db.pragma("foreign_keys = ON");
  }
}

// Drops UNIQUE (campaign_id, user_id) from character_sheets.
//
// The new table is made from the stored DDL with that one clause taken out,
// so every column the table has gained since (each ALTER TABLE ADD COLUMN is
// in the stored text) arrives in the same order with the same type and
// default, and the rows are copied whole: no sheet's rules state is read,
// parsed or rewritten. Detected from the DDL, so a second run does nothing.
// The swap is one transaction; a crash inside it leaves the old table as it
// was and the next boot tries again. Nothing points AT character_sheets with
// a foreign key, so turning them off suppresses no cascade.
const SHEET_OWNER_UNIQUE = /,\s*UNIQUE\s*\(\s*campaign_id\s*,\s*user_id\s*\)/i;
const SHEET_TABLE_HEAD = /^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["'`[]?character_sheets["'`\]]?/i;

export function rebuildCharacterSheets(db: SqliteDatabase) {
  const ddl = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'character_sheets'`)
    .get() as { sql: string } | undefined;
  if (ddl && SHEET_OWNER_UNIQUE.test(ddl.sql) && SHEET_TABLE_HEAD.test(ddl.sql)) {
    const rebuilt = ddl.sql
      .replace(SHEET_OWNER_UNIQUE, "")
      .replace(SHEET_TABLE_HEAD, "CREATE TABLE character_sheets_rebuilt");
    // Indexes written by hand go with the old table; the constraint's own
    // index has no SQL text and is meant to go.
    const indexes = db
      .prepare(
        `SELECT sql FROM sqlite_master
         WHERE type = 'index' AND tbl_name = 'character_sheets' AND sql IS NOT NULL`,
      )
      .all() as Array<{ sql: string }>;
    db.pragma("foreign_keys = OFF");
    try {
      db.exec("BEGIN");
      try {
        db.exec(`DROP TABLE IF EXISTS character_sheets_rebuilt`);
        db.exec(rebuilt);
        db.exec(`INSERT INTO character_sheets_rebuilt SELECT * FROM character_sheets`);
        const count = (table: string) =>
          (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
        if (count("character_sheets_rebuilt") !== count("character_sheets")) {
          throw new Error("character_sheets rebuild copied a different number of rows");
        }
        db.exec(`DROP TABLE character_sheets`);
        db.exec(`ALTER TABLE character_sheets_rebuilt RENAME TO character_sheets`);
        for (const index of indexes) {
          db.exec(index.sql);
        }
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    } finally {
      db.pragma("foreign_keys = ON");
    }
  }
  // What the constraint's index did for lookups by seat, without the rule.
  db.exec(
    `CREATE INDEX IF NOT EXISTS idx_character_sheets_member
       ON character_sheets(campaign_id, user_id)`,
  );
}
