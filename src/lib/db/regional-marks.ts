import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import type { RegionalMark } from "@/lib/dm/regional-marks-logic";

// The rows of regional_marks (src/lib/dm/regional-marks-logic.ts). A turn's
// writes here are journaled like every other state table
// (src/lib/db/turn-journal.ts), so "Revert this turn" puts a mark back with
// the facts it made.

type MarkRow = {
  id: string;
  npc_id: string;
  place: string;
  effects_json: string;
  fact_ids_json: string;
  fades_at: number | null;
  seen: number;
};

function mapMark(row: MarkRow): RegionalMark {
  return {
    id: row.id,
    npcId: row.npc_id,
    place: row.place,
    effects: parseJson<string[]>(row.effects_json, []),
    factIds: parseJson<string[]>(row.fact_ids_json, []),
    fadesAt: typeof row.fades_at === "number" ? row.fades_at : null,
    seen: row.seen === 1,
  };
}

export function listRegionalMarks(campaignId: string): RegionalMark[] {
  return (
    getDatabase().prepare(`SELECT * FROM regional_marks WHERE campaign_id = ? ORDER BY created_at`).all(campaignId) as MarkRow[]
  ).map(mapMark);
}

export function insertRegionalMark(campaignId: string, mark: Omit<RegionalMark, "id">): RegionalMark {
  const id = crypto.randomUUID();
  const now = nowIso();
  getDatabase()
    .prepare(
      `INSERT INTO regional_marks (id, campaign_id, npc_id, place, effects_json, fact_ids_json, fades_at, seen, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, campaignId, mark.npcId, mark.place, JSON.stringify(mark.effects), JSON.stringify(mark.factIds), mark.fadesAt, mark.seen ? 1 : 0, now, now);
  return { ...mark, id };
}

export function updateRegionalMark(id: string, patch: { fadesAt?: number | null; seen?: boolean }) {
  const sets: string[] = [];
  const values: Array<string | number | null> = [];
  if (patch.fadesAt !== undefined) {
    sets.push("fades_at = ?");
    values.push(patch.fadesAt);
  }
  if (patch.seen !== undefined) {
    sets.push("seen = ?");
    values.push(patch.seen ? 1 : 0);
  }
  if (!sets.length) {
    return;
  }
  getDatabase()
    .prepare(`UPDATE regional_marks SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`)
    .run(...values, nowIso(), id);
}

export function deleteRegionalMark(id: string) {
  getDatabase().prepare(`DELETE FROM regional_marks WHERE id = ?`).run(id);
}
