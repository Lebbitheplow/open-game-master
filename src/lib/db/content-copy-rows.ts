import { getDatabase } from "@/lib/db/core";

// The row copy every import is built on: one INSERT with every column the
// source row has. Split from src/lib/db/content-copy.ts (which re-exports
// it, and explains why a copy takes every column) so the realm copies in
// src/lib/db/content-copy-realms.ts share it without an import cycle.

type Row = Record<string, unknown>;

// Columns that never travel, because they are worked out again at the
// target rather than copied: a lore entry's vector is recomputed by
// embedPendingLore, and who it was written for names the source table's
// people.
export const NEVER_COPIED: Record<string, readonly string[]> = {
  lore_entries: ["embedding", "audience_json"],
};

const columnCache = new Map<string, string[]>();

function columnsOf(table: string): string[] {
  const cached = columnCache.get(table);
  if (cached) {
    return cached;
  }
  const columns = (
    getDatabase().prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>
  ).map((column) => column.name);
  // A table that has not got every column yet (a schema mid-migration) is
  // not cached, so the next copy sees the finished table.
  if (columns.length) {
    columnCache.set(table, columns);
  }
  return columns;
}

// One INSERT with every column of `row`, `values` winning where given.
export function insertCopy(table: string, row: Row, values: Row) {
  const skip = new Set(NEVER_COPIED[table] ?? []);
  const columns = columnsOf(table).filter((column) => !skip.has(column));
  getDatabase()
    .prepare(
      `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
    )
    .run(...columns.map((column) => (column in values ? values[column] : row[column] ?? null)));
}

export function sourceRows(table: string, sourceId: string, order = "created_at"): Row[] {
  return getDatabase()
    .prepare(`SELECT * FROM ${table} WHERE campaign_id = ? ORDER BY ${order}`)
    .all(sourceId) as Row[];
}

