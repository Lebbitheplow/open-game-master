import { mkdirSync } from "node:fs";
import path from "node:path";
import { maintenanceState } from "../maintenance.ts";
import { serverEnv } from "../server-env.ts";
import { openDatabase, type SqliteDatabase } from "./driver.ts";
import { ensureSchema } from "@/lib/db/schema";
import { installTurnJournal } from "@/lib/db/turn-journal";

const dbPath =
  process.env.SQLITE_DB_PATH || path.join(/*turbopackIgnore: true*/ process.cwd(), "data", "local-roleplay.sqlite");

declare global {
  var __localRoleplayDb: SqliteDatabase | undefined;
}

let plaintextWarned = false;

// The database's schema revision, kept in SQLite's user_version header field.
// Bump it with a schema change older code would misread or damage: a table
// rebuilt or dropped, rows moved elsewhere, a column whose meaning changed.
// A table or column older code simply ignores needs no bump. A database
// stamped past this number was written by a newer server, and this one
// refuses to open it rather than run its schema sync over tables it does not
// understand; going back across a bump takes the backup made before it.
// Servers before revision 1 never read the field.
// Revision 2 (0.44.0): campaign_asks is rebuilt to take the "plan" scope. A
// server before it would read a planning ask as an ordinary one and carry
// its answer, which holds the story's secrets, into the follow-up thread of
// an ask the table may be shown.
export const SCHEMA_REVISION = 2;

function schemaRevisionOf(db: SqliteDatabase): number {
  const rows = db.pragma("user_version") as Array<{ user_version?: unknown }>;
  return Number(rows?.[0]?.user_version) || 0;
}

function requireDbKey() {
  const key = serverEnv("DB_ENCRYPTION_KEY");
  if (!key) {
    throw new Error(
      "DB_ENCRYPTION_KEY is not set. Generate one with `openssl rand -hex 32` and add it to .env.server. " +
        "For an existing plaintext database, then run: node scripts/migrate-encrypt-db.mjs",
    );
  }

  return key;
}

// Module-level (not on globalThis) so a dev HMR reload of this file, or
// of the schema it imports (src/lib/db/schema), re-runs ensureSchema once on the next call, picking up schema edits; in prod it
// runs exactly once per boot. It must NOT run per call: the boot resync
// includes a full character_sheets backfill and table_info sweeps.
let schemaEnsured = false;

// The database whose schema pass is running, for a getDatabase call made
// from inside that pass. The boot resync re-derives every sheet, and the
// rules it runs read through getDatabase themselves (a workshop species' row,
// src/lib/characters/species-rules.ts). The database was not handed out yet,
// so each such read opened the file again and ran the whole pass again
// inside the first, without end: a server holding one character of a
// workshop species never answered after its next resync (issue #1129). Such
// a read is handed the database being opened instead.
let ensuringDb: SqliteDatabase | null = null;

function ensureSchemaOnce(db: SqliteDatabase) {
  ensuringDb = db;
  try {
    ensureSchema(db);
    schemaEnsured = true;
  } finally {
    ensuringDb = null;
  }
}

// Closes the world's database for good in this process: a live restore is
// about to replace the file (src/lib/ops/backup.ts), and the next open must
// be a fresh process that reads the restored one.
export function closeDatabaseForRestore(): void {
  const db = globalThis.__localRoleplayDb;
  globalThis.__localRoleplayDb = undefined;
  schemaEnsured = false;
  try {
    db?.close();
  } catch (error) {
    console.error("[db] closing the database for a restore failed", error);
  }
}

// The database file, for the storage panel's sizes and free-space check.
export function databaseFilePath(): string {
  return dbPath;
}

export function getDatabase() {
  const maintenance = maintenanceState();
  if (maintenance) {
    throw new Error(`The server is in maintenance (${maintenance.reason}); restart it to continue.`);
  }
  if (ensuringDb) {
    return ensuringDb;
  }
  if (globalThis.__localRoleplayDb) {
    if (!schemaEnsured) {
      ensureSchemaOnce(globalThis.__localRoleplayDb);
    }
    installTurnJournal(globalThis.__localRoleplayDb);
    return globalThis.__localRoleplayDb;
  }

  const key = requireDbKey();
  mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = openDatabase(dbPath);
  // Nothing below may leave this handle open when it throws: the database is
  // only kept once it is ready, so every later call opens the file again,
  // and a start that failed its schema pass held one more handle per request.
  try {
    readyDatabase(db, key);
  } catch (error) {
    try {
      db.close();
    } catch {
      // The reason the open failed is the error worth reporting.
    }
    throw error;
  }
  globalThis.__localRoleplayDb = db;
  return db;
}

function readyDatabase(db: SqliteDatabase, key: string) {
  if (db.encrypted) {
    db.pragma("cipher='chacha20'");
    db.pragma(`key='${key.replaceAll("'", "''")}'`);
  } else if (!plaintextWarned) {
    // Node's built-in SQLite (the engine on hosts without the native
    // module, such as the Android app) has no cipher: the file is plain.
    plaintextWarned = true;
    console.warn(
      `[db] ${db.engine} SQLite engine cannot encrypt; ${dbPath} is stored unencrypted.`,
    );
  }
  let tables = 0;
  try {
    tables = Number(Object.values(db.prepare("SELECT count(*) FROM sqlite_master").get() as object)[0]) || 0;
  } catch {
    throw new Error(
      db.encrypted
        ? `Could not decrypt ${dbPath}: wrong or missing DB_ENCRYPTION_KEY. ` +
            "If this database predates encryption, run: node scripts/migrate-encrypt-db.mjs"
        : `Could not open ${dbPath}: it is encrypted and the ${db.engine} SQLite engine has no cipher. ` +
            "Set ODM_SQLITE_DRIVER=native on a host with the native module.",
    );
  }
  // Checked before anything below writes to the file.
  const revision = schemaRevisionOf(db);
  if (revision > SCHEMA_REVISION) {
    throw new Error(
      `${dbPath} was saved by a newer version of Open Game Master (database revision ${revision}; ` +
        `this version reads up to ${SCHEMA_REVISION}). Update the app or server to open it; nothing in it was changed.`,
    );
  }
  // A new database hands the pages its deletes free back to the disk a
  // little at a time (src/lib/ops/retention.ts). Only possible before the
  // first table; an older file switches when the admin compacts it.
  if (tables === 0) {
    db.pragma("auto_vacuum = INCREMENTAL");
  }
  db.pragma("journal_mode = WAL");
  // Under WAL, NORMAL only fsyncs at checkpoints, so a persisted event no
  // longer waits on the disk. The file cannot corrupt; a power cut can lose
  // the last moment of writes, which the table can live with.
  db.pragma("synchronous = NORMAL");
  db.pragma("foreign_keys = ON");
  ensureSchemaOnce(db);
  // Every write a GM turn makes is kept with the turn (turn-journal.ts).
  installTurnJournal(db);
  if (revision < SCHEMA_REVISION) {
    db.pragma(`user_version = ${SCHEMA_REVISION}`);
  }
}

export { nowIso, parseJson } from "@/lib/db/stored-values";
