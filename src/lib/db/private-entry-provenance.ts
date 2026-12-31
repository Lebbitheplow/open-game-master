import type { SqliteDatabase } from "@/lib/db/driver";
import { importedProvenance, provenanceOf, withProvenance } from "@/lib/provenance/provenance-logic";

// A shelf entry marked as a published book's (src/lib/db/private-sources.ts)
// says so in its own data too, because the exports and the collection PDF
// read only that: an entry that arrived before entries kept where they came
// from, or in a bundle that said nothing, read there as its owner's own work
// and was handed on. One that already says keeps its word.
//
// Takes the database, so the schema's repair can run it over every mark an
// older version made. Returns how many it wrote, for the tests.
export function tellPrivateEntries(db: SqliteDatabase, entryIds?: string[]): number {
  const read = `SELECT h.id, h.data_json, p.source FROM private_homebrew p JOIN homebrew_entries h ON h.id = p.entry_id`;
  type Row = { id: string; data_json: string; source: string };
  const rows = entryIds
    ? entryIds.flatMap((id) => (db.prepare(`${read} WHERE h.id = ?`).get(id) as Row | undefined) ?? [])
    : (db.prepare(read).all() as Row[]);
  const update = db.prepare(`UPDATE homebrew_entries SET data_json = ? WHERE id = ?`);
  let told = 0;
  for (const row of rows) {
    let data: unknown;
    try {
      data = JSON.parse(row.data_json);
    } catch {
      continue;
    }
    if (!data || typeof data !== "object" || Array.isArray(data) || provenanceOf(data as Record<string, unknown>)) continue;
    update.run(JSON.stringify(withProvenance(data as Record<string, unknown>, importedProvenance({ format: "", source: row.source }))), row.id);
    told += 1;
  }
  return told;
}
