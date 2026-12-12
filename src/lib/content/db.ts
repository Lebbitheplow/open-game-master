import { openDatabase, type SqliteDatabase } from "@/lib/db/driver";
import { EDITION_2024_DOCUMENTS, PACK_REVISION, PLAYED_DOCUMENTS_SQL } from "@/lib/content/edition";
import { packFeatText } from "@/lib/srd/feat-text";
import { registerFeatRules, registerPackClassFeature } from "@/lib/srd/feature-effects";
import { extraAttacksIn, packClassTableFrom, registerPackClasses, type PackClassTable } from "@/lib/classes/pack-class-registry";
import { textKey } from "@/lib/language/text-logic";
import { existsSync } from "node:fs";
import path from "node:path";

// The Open5e content pack is a separate READ-ONLY SQLite built by
// scripts/import-open5e.mjs. Keeping it out of the app database means it
// never contends with the single-writer game DB and never ships to the
// client. A missing pack degrades gracefully: accessors return empty
// results and the UI falls back to the bundled SRD data.

declare global {
  var __odmContentDb: SqliteDatabase | null | undefined;
  var __odmContentRevision: number | undefined;
}

const contentDbPath =
  process.env.CONTENT_DB_PATH || path.join(/*turbopackIgnore: true*/ process.cwd(), "data", "content", "open5e.sqlite");

// Whether this copy of the module has handed the pack's feats and classes to
// its engines. The handle is shared on globalThis, but the registries are
// per copy, and the server's bundle holds more than one (the pages rendered
// on the server have their own). A copy that found the pack already open
// registered nothing, so the pages' copy re-derived every sheet at the first
// page it rendered with no Mechanist table, and wrote back a Metallurgist
// with no class feature at all, Juggernaut's Athletics gone from the sheet.
let registeredHere = false;

export function getContentDb(): SqliteDatabase | null {
  if (globalThis.__odmContentDb !== undefined) {
    if (globalThis.__odmContentDb && !registeredHere) {
      registerPack(globalThis.__odmContentDb);
    }
    return globalThis.__odmContentDb;
  }
  if (!existsSync(/*turbopackIgnore: true*/ contentDbPath)) {
    globalThis.__odmContentDb = null;
    return null;
  }
  const db = openDatabase(contentDbPath, { readonly: true, fileMustExist: true });
  globalThis.__odmContentDb = db;
  globalThis.__odmContentRevision = packRevisionOf(db);
  if (globalThis.__odmContentRevision < PACK_REVISION) {
    // Read in full anyway: every reader leaves the 2024 rows out
    // (src/lib/content/edition.ts), but the 2014 rows such a pack lacks
    // (the SRD's equipment packs and mounts) stay missing until it goes.
    console.warn(
      `[content] The content pack at ${contentDbPath} is revision ${globalThis.__odmContentRevision}; this server needs ${PACK_REVISION}. Run npm run setup, or node scripts/fetch-content-pack.mjs, to replace it.`,
    );
  }
  registerPack(db);
  return db;
}

function registerPack(db: SqliteDatabase): void {
  registeredHere = true;
  registerPackFeats(db);
  registerPackClassRows(db);
}

// The pack's own classes (Black Flag's Mechanist) as feature tables the
// engines grant by level, and what their features' words say the engine can
// hold (src/lib/classes/pack-class-registry.ts). A class ODM carries a table
// for keeps its own: the registry is read after the bundled tables.
function registerPackClassRows(db: SqliteDatabase): void {
  try {
    const rows = db.prepare(`SELECT slug, data_json FROM classes WHERE ${PLAYED_DOCUMENTS_SQL}`).all() as Array<{ slug: string; data_json: string }>;
    const tables: PackClassTable[] = [];
    for (const row of rows) {
      try {
        const table = packClassTableFrom(row.slug, JSON.parse(row.data_json) as Record<string, unknown>);
        if (!table) continue;
        tables.push(table);
        for (const names of Object.values(table.levels)) {
          for (const name of names) {
            const desc = table.text[textKey(name)] ?? "";
            registerPackClassFeature(table.id, name, desc, extraAttacksIn(desc));
          }
        }
      } catch {
        // A row that does not parse grants nothing here.
      }
    }
    registerPackClasses(tables, { replace: true });
  } catch {
    // An older pack without a classes table serves no classes either.
  }
}

function packRevisionOf(db: SqliteDatabase): number {
  try {
    const rows = db.pragma("user_version") as Array<{ user_version?: unknown }>;
    return Number(rows?.[0]?.user_version) || 0;
  } catch {
    return 0;
  }
}

// Whether the open pack was built by an importer older than this code
// needs (src/lib/content/edition.ts PACK_REVISION). False with no pack.
export function contentPackStale(): boolean {
  return getContentDb() !== null && (globalThis.__odmContentRevision ?? 0) < PACK_REVISION;
}

// The pack's 2014 feats reach the engines the way ODM's own do (issue
// #147, src/lib/srd/feature-effects.ts registerFeatRules): their speed,
// initiative and passive bonuses, their resistances, and their text as the
// guidance the prompt shows. The 2024 rows are left out (their numbers are
// not the engine's); ODM's own rows are already in.
function registerPackFeats(db: SqliteDatabase): void {
  try {
    const editions = [...EDITION_2024_DOCUMENTS, "odm-expanded"];
    const rows = db
      .prepare(`SELECT name, data_json FROM feats WHERE document_slug NOT IN (${editions.map(() => "?").join(", ")})`)
      .all(...editions) as Array<{ name: string; data_json: string }>;
    for (const row of rows) {
      try {
        registerFeatRules(row.name, packFeatText(JSON.parse(row.data_json) as Record<string, unknown>).desc);
      } catch {
        // A row that does not parse grants nothing here.
      }
    }
  } catch {
    // An older pack without a feats table serves no feats either.
  }
}

export function contentPackInstalled() {
  return getContentDb() !== null;
}
