import { placesUsing, settleCardSecrets } from "@/lib/db/card-secrets";
import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { reviveRow, type SnapshotRow } from "@/lib/dm/rollback-logic";
import { embedPendingLore } from "@/lib/db/lore";
import { embedRuleChunks } from "@/lib/db/rules";

// A whole workshop as it stood before something that changes much of it at
// once: bringing prep in again over what is there, a WorldForge file or an
// adventure PDF merged into this WorldForge, a Region map read over the old
// ground, a map deleted with all its pins. Each such step takes one here
// first, and Restore puts every row back as it was (the workshop's header,
// src/app/workshop/[workshopId]/SafetyCopies.tsx).
//
// Per-record history (src/lib/db/record-versions.ts) covers an edit gone
// wrong; this covers the steps that touch hundreds of records, which nobody
// could undo one record at a time.
//
// The tables are the workshop's own prep, every row of this campaign. The
// author's homebrew is not here: it belongs to them across every workshop and
// keeps its own versions. Nor are pregens, which players may have claimed.
// A restore first takes a snapshot of its own, so going back is itself undone
// by restoring that one.

export const WORKSHOP_SNAPSHOT_TABLES = [
  "lore_entries",
  "locations",
  "npcs",
  "factions",
  "shops",
  "prepared_maps",
  "encounter_templates",
  "roll_tables",
  "campaign_themes",
  "world_forge",
  "workshop_beats",
  "campaign_prep_cards",
  "overworld_maps",
  "realms",
  "crossings",
  "rule_chunks",
  "calendar_events",
  "content_origins",
  "campaign_notes",
  // Secrets and clues, and progress clocks (src/lib/story), prep like the rest.
  "story_clues",
  "story_clocks",
] as const;

// Enough to step back past a few imports in a row; each can hold a whole
// workshop's maps, so the oldest go.
export const SNAPSHOTS_KEPT = 6;

export const SNAPSHOT_REASONS = ["bring-in", "world-file", "pdf-merge", "document-merge", "region-import", "region-reroll", "map-delete", "restore"] as const;
export type SnapshotReason = (typeof SNAPSHOT_REASONS)[number];

export type WorkshopSnapshotMeta = {
  id: string;
  reason: SnapshotReason;
  label: string;
  // Rows of each table it holds, by table, for the list's line.
  counts: Record<string, number>;
  createdAt: string;
};

type Payload = { tables: Record<string, SnapshotRow[]> };

function existingTables(): Set<string> {
  const rows = getDatabase().prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as Array<{ name: string }>;
  return new Set(rows.map((row) => row.name));
}

// Embeddings are kept, as base64 the way the chapter rewind keeps any BLOB,
// so a restored entry is searched by meaning at once.
function keepRow(row: SnapshotRow): SnapshotRow {
  const out: SnapshotRow = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = value instanceof Uint8Array ? { __blob: Buffer.from(value).toString("base64") } : value;
  }
  return out;
}

function isWorkshop(campaignId: string): boolean {
  const row = getDatabase().prepare(`SELECT kind FROM campaigns WHERE id = ?`).get(campaignId) as { kind?: string } | undefined;
  return row?.kind === "workshop";
}

// Takes one, and lets the oldest beyond SNAPSHOTS_KEPT go. Only a workshop
// keeps them: a table's play has the chapter rewind and the turn revert.
// Returns null for a campaign that is not a workshop.
export function takeWorkshopSnapshot(campaignId: string, reason: SnapshotReason, label: string): WorkshopSnapshotMeta | null {
  if (!isWorkshop(campaignId)) {
    return null;
  }
  const db = getDatabase();
  const present = existingTables();
  const tables: Record<string, SnapshotRow[]> = {};
  const counts: Record<string, number> = {};
  for (const table of WORKSHOP_SNAPSHOT_TABLES) {
    if (!present.has(table)) continue;
    const rows = db.prepare(`SELECT * FROM ${table} WHERE campaign_id = ?`).all(campaignId) as SnapshotRow[];
    tables[table] = rows.map(keepRow);
    if (rows.length) counts[table] = rows.length;
  }
  const meta: WorkshopSnapshotMeta = { id: crypto.randomUUID(), reason, label: label.slice(0, 160), counts, createdAt: nowIso() };
  db.prepare(
    `INSERT INTO workshop_snapshots (id, campaign_id, reason, label, counts_json, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(meta.id, campaignId, reason, meta.label, JSON.stringify(counts), JSON.stringify({ tables } satisfies Payload), meta.createdAt);
  db.prepare(
    `DELETE FROM workshop_snapshots WHERE campaign_id = ? AND id NOT IN (
       SELECT id FROM workshop_snapshots WHERE campaign_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?
     )`,
  ).run(campaignId, campaignId, SNAPSHOTS_KEPT);
  return meta;
}

type MetaRow = { id: string; reason: string; label: string; counts_json: string; created_at: string };

function mapMeta(row: MetaRow): WorkshopSnapshotMeta {
  return {
    id: row.id,
    reason: (SNAPSHOT_REASONS as readonly string[]).includes(row.reason) ? (row.reason as SnapshotReason) : "bring-in",
    label: row.label,
    counts: parseJson<Record<string, number>>(row.counts_json, {}),
    createdAt: row.created_at,
  };
}

// Newest first, without the rows themselves.
export function listWorkshopSnapshots(campaignId: string): WorkshopSnapshotMeta[] {
  const rows = getDatabase()
    .prepare(`SELECT id, reason, label, counts_json, created_at FROM workshop_snapshots WHERE campaign_id = ? ORDER BY created_at DESC, rowid DESC`)
    .all(campaignId) as MetaRow[];
  return rows.map(mapMeta);
}

// Puts every row of the snapshot's tables back as it was, in one
// transaction, after taking a snapshot of the workshop as it is now. A
// column added since the snapshot was taken keeps its default; a column the
// snapshot holds that the table no longer has is left out.
export function restoreWorkshopSnapshot(campaignId: string, snapshotId: string): { restored: WorkshopSnapshotMeta; safety: WorkshopSnapshotMeta | null } | null {
  const db = getDatabase();
  const row = db
    .prepare(`SELECT id, reason, label, counts_json, created_at, payload_json FROM workshop_snapshots WHERE id = ? AND campaign_id = ?`)
    .get(snapshotId, campaignId) as (MetaRow & { payload_json: string }) | undefined;
  if (!row) {
    return null;
  }
  const payload = parseJson<Payload>(row.payload_json, { tables: {} });
  const restored = mapMeta(row);
  const present = existingTables();
  let safety: WorkshopSnapshotMeta | null = null;
  db.transaction(() => {
    safety = takeWorkshopSnapshot(campaignId, "restore", `Before going back to ${new Date(restored.createdAt).toISOString()}`);
    // Rows refer to one another (a place's prepared map, a fight's map); the
    // check waits for the whole put-back, which leaves them as they were.
    db.pragma("defer_foreign_keys = ON");
    for (const table of WORKSHOP_SNAPSHOT_TABLES) {
      if (!present.has(table) || !(table in payload.tables)) continue;
      db.prepare(`DELETE FROM ${table} WHERE campaign_id = ?`).run(campaignId);
      const rows = payload.tables[table] ?? [];
      if (!rows.length) continue;
      const columns = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((column) => column.name));
      for (const raw of rows) {
        const revived = reviveRow(raw);
        const keys = Object.keys(revived).filter((key) => columns.has(key));
        db.prepare(`INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`).run(
          ...keys.map((key) => revived[key] ?? null),
        );
      }
    }
    // A card may use a secret of the shared workshop, which this copy does
    // not hold and which has gone on being edited; and the chapters' cards
    // use this one's.
    for (const place of placesUsing(campaignId)) settleCardSecrets(place);
  })();
  // A row restored without its vector is searched by words until it has one.
  void embedPendingLore(campaignId).catch(() => {});
  void embedRuleChunks(campaignId).catch(() => {});
  return { restored, safety };
}
