import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { sameValue } from "@/lib/workshop/merge-logic";

// An entry of the Homebrew shelf or the bestiary as it was before each save,
// so a change that turned out wrong can be gone back on. One row a save that
// changed something, the newest VERSIONS_KEPT of an entry kept, gone with the
// entry when it is deleted for good. Opening one puts it in the editor and
// writes nothing: saving it is a save like any other, and keeps what it
// replaced in turn.

export const VERSIONS_KEPT = 20;

export type HomebrewVersion = { id: number; name: string; data: Record<string, unknown>; savedAt: string };

type VersionRow = { id: number; name: string; data_json: string; saved_at: string };

// Called by the save itself (homebrew-rename.ts updateHomebrewCarried), in
// its transaction. A species' pictures are stored by a route of their own
// the moment they are painted, so they alone make no version.
export function keepVersion(
  before: { id: string; name: string; data: Record<string, unknown>; updatedAt: string },
  after: { name: string; data: Record<string, unknown> },
): void {
  // Nor where it came from: the save keeps that as it was
  // (homebrew.ts updateHomebrew), so a save that sends none changed nothing.
  const words = (data: Record<string, unknown>) => ({ ...data, pictures: undefined, provenance: undefined });
  if (before.name === after.name && sameValue(words(before.data), words(after.data))) {
    return;
  }
  const db = getDatabase();
  db.prepare(`INSERT INTO homebrew_versions (entry_id, name, data_json, saved_at) VALUES (?, ?, ?, ?)`).run(before.id, before.name, JSON.stringify(before.data), before.updatedAt || nowIso());
  db.prepare(`DELETE FROM homebrew_versions WHERE entry_id = ? AND id NOT IN (SELECT id FROM homebrew_versions WHERE entry_id = ? ORDER BY id DESC LIMIT ?)`).run(before.id, before.id, VERSIONS_KEPT);
}

// The entry's earlier versions, the latest first. The caller has checked
// whose entry it is.
export function listVersions(entryId: string): HomebrewVersion[] {
  const rows = getDatabase().prepare(`SELECT id, name, data_json, saved_at FROM homebrew_versions WHERE entry_id = ? ORDER BY id DESC`).all(entryId) as VersionRow[];
  return rows.map((row) => ({ id: row.id, name: row.name, data: parseJson<Record<string, unknown>>(row.data_json, {}), savedAt: row.saved_at }));
}
