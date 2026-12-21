import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { VERSIONS_KEPT } from "@/lib/db/homebrew-versions";
import { sameValue } from "@/lib/workshop/merge-logic";

// The 20 saved versions homebrew entries keep (src/lib/db/homebrew-versions.ts),
// for the records a workshop or a table keeps of its own: a lore entry, a
// WorldForge entry, a prepared fight, a Storyboard card. Homebrew belongs to
// its author across every workshop and keeps its own table; these belong to
// one campaign and go with it.
//
// The same rule as homebrew: one row a save that changed something, holding
// the record as it was before that save; the newest VERSIONS_KEPT of a record
// kept; opening one fills the editor and writes nothing, and saving it is a
// save like any other, which keeps what it replaced in turn. A record's
// versions go when the record is deleted for good.

export const RECORD_VERSION_KINDS = ["lore", "world", "encounter", "card"] as const;
export type RecordVersionKind = (typeof RECORD_VERSION_KINDS)[number];

export type RecordVersion = { id: number; name: string; data: Record<string, unknown>; savedAt: string };

type VersionRow = { id: number; name: string; data_json: string; saved_at: string };

// Called by the record's own save, before it writes. `before` is the record
// as it stands, `after` what the save is about to make it; a save that
// changes nothing keeps nothing.
export function keepRecordVersion(
  kind: RecordVersionKind,
  campaignId: string,
  recordId: string,
  before: { name: string; data: Record<string, unknown>; savedAt?: string },
  after: { name: string; data: Record<string, unknown> },
): void {
  if (before.name === after.name && sameValue(before.data, after.data)) {
    return;
  }
  const db = getDatabase();
  db.prepare(
    `INSERT INTO record_versions (campaign_id, kind, record_id, name, data_json, saved_at) VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(campaignId, kind, recordId, before.name, JSON.stringify(before.data), before.savedAt || nowIso());
  db.prepare(
    `DELETE FROM record_versions WHERE campaign_id = ? AND kind = ? AND record_id = ? AND id NOT IN (
       SELECT id FROM record_versions WHERE campaign_id = ? AND kind = ? AND record_id = ? ORDER BY id DESC LIMIT ?
     )`,
  ).run(campaignId, kind, recordId, campaignId, kind, recordId, VERSIONS_KEPT);
}

// The record's earlier versions, the latest first. The caller has checked
// who may read them.
export function listRecordVersions(kind: RecordVersionKind, campaignId: string, recordId: string): RecordVersion[] {
  const rows = getDatabase()
    .prepare(
      `SELECT id, name, data_json, saved_at FROM record_versions
       WHERE campaign_id = ? AND kind = ? AND record_id = ? ORDER BY id DESC`,
    )
    .all(campaignId, kind, recordId) as VersionRow[];
  return rows.map((row) => ({ id: row.id, name: row.name, data: parseJson<Record<string, unknown>>(row.data_json, {}), savedAt: row.saved_at }));
}

// A record deleted for good takes its versions with it.
export function forgetRecordVersions(kind: RecordVersionKind, campaignId: string, recordId: string): void {
  getDatabase()
    .prepare(`DELETE FROM record_versions WHERE campaign_id = ? AND kind = ? AND record_id = ?`)
    .run(campaignId, kind, recordId);
}
