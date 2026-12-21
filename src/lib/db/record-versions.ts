import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { VERSIONS_KEPT } from "@/lib/db/homebrew-versions";
import { sameValue } from "@/lib/workshop/merge-logic";
import { lastEdit } from "@/lib/db/workshop-coauthors";

// The 20 saved versions homebrew entries keep (src/lib/db/homebrew-versions.ts),
// for the records a workshop or a table keeps of its own: a lore entry, a
// WorldForge entry, a prepared fight, a Storyboard card, a clue and a progress
// clock (src/lib/story). Homebrew belongs to
// its author across every workshop and keeps its own table; these belong to
// one campaign and go with it.
//
// The same rule as homebrew: one row a save that changed something, holding
// the record as it was before that save; the newest VERSIONS_KEPT of a record
// kept; opening one fills the editor and writes nothing, and saving it is a
// save like any other, which keeps what it replaced in turn. A record's
// versions go when the record is deleted for good.

export const RECORD_VERSION_KINDS = ["lore", "world", "encounter", "card", "clue", "clock"] as const;
export type RecordVersionKind = (typeof RECORD_VERSION_KINDS)[number];

// `savedBy`: who made that version, in a shared workshop's history (the
// workshop's record of each record's last save, workshop-coauthors.ts);
// null where nobody was noted, as for every save before co-authors.
export type RecordVersion = { id: number; name: string; data: Record<string, unknown>; savedAt: string; savedBy: { userId: string; username: string } | null };

type VersionRow = { id: number; name: string; data_json: string; saved_at: string; saved_by: string | null; username: string | null };

// The key a record's last save is noted under (src/lib/workshop/record-guard.ts
// recordSaved, the WorldForge route's noteEdit): a lore entry is held as its
// WorldForge entry, a fight and a card under their claim kinds.
export function recordEditKey(kind: RecordVersionKind, recordId: string): string {
  switch (kind) {
    case "lore":
      return `world:lore:${recordId}`;
    case "encounter":
      return `fight:${recordId}`;
    case "card":
      return `story:${recordId}`;
    default:
      return `${kind}:${recordId}`;
  }
}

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
  // The version is the words of whoever saved last, noted per record.
  const by = lastEdit(campaignId, recordEditKey(kind, recordId))?.userId ?? null;
  if (by) db.prepare(`UPDATE record_versions SET saved_by = ? WHERE id = last_insert_rowid()`).run(by);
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
      `SELECT v.id, v.name, v.data_json, v.saved_at, v.saved_by, u.username FROM record_versions v LEFT JOIN users u ON u.id = v.saved_by
       WHERE v.campaign_id = ? AND v.kind = ? AND v.record_id = ? ORDER BY v.id DESC`,
    )
    .all(campaignId, kind, recordId) as VersionRow[];
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    data: parseJson<Record<string, unknown>>(row.data_json, {}),
    savedAt: row.saved_at,
    savedBy: row.saved_by ? { userId: row.saved_by, username: row.username ?? "Someone" } : null,
  }));
}

// A record deleted for good takes its versions with it.
export function forgetRecordVersions(kind: RecordVersionKind, campaignId: string, recordId: string): void {
  getDatabase()
    .prepare(`DELETE FROM record_versions WHERE campaign_id = ? AND kind = ? AND record_id = ?`)
    .run(campaignId, kind, recordId);
}
