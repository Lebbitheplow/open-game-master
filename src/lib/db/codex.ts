import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import type { CodexKind, CodexMark } from "@/lib/codex/codex-logic";
import type { RenameChange } from "@/lib/codex/rename-logic";

// The codex's own rows (notes wave C1): a GM's pin or hide on an entry, and
// the renames everywhere with what each one changed, so it can be undone.
// The tables are made in src/lib/db/core.ts.

export function codexMarks(campaignId: string): Map<string, CodexMark> {
  const rows = getDatabase()
    .prepare(`SELECT kind, subject_id, pinned, hidden, shown FROM codex_marks WHERE campaign_id = ?`)
    .all(campaignId) as Array<{ kind: CodexKind; subject_id: string; pinned: number; hidden: number; shown: number }>;
  return new Map(
    rows.map((row) => [markKey(row.kind, row.subject_id), { pinned: row.pinned === 1, hidden: row.hidden === 1, shown: row.shown === 1 }]),
  );
}

export function markKey(kind: CodexKind, subjectId: string): string {
  return `${kind}:${subjectId}`;
}

export function setCodexMark(campaignId: string, kind: CodexKind, subjectId: string, patch: Partial<CodexMark>): CodexMark {
  const current = codexMarks(campaignId).get(markKey(kind, subjectId)) ?? { pinned: false, hidden: false, shown: false };
  const next = { pinned: patch.pinned ?? current.pinned, hidden: patch.hidden ?? current.hidden, shown: patch.shown ?? current.shown ?? false };
  getDatabase()
    .prepare(
      `INSERT INTO codex_marks (campaign_id, kind, subject_id, pinned, hidden, shown, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(campaign_id, kind, subject_id) DO UPDATE SET pinned = excluded.pinned, hidden = excluded.hidden, shown = excluded.shown, updated_at = excluded.updated_at`,
    )
    .run(campaignId, kind, subjectId, next.pinned ? 1 : 0, next.hidden ? 1 : 0, next.shown ? 1 : 0, nowIso());
  return next;
}

export type CodexRename = {
  id: string;
  campaignId: string;
  kind: CodexKind;
  subjectId: string;
  from: string;
  to: string;
  total: number;
  createdAt: string;
  undoneAt: string | null;
};

type RenameRow = {
  id: string;
  campaign_id: string;
  kind: CodexKind;
  subject_id: string;
  from_name: string;
  to_name: string;
  changes_json: string;
  total: number;
  created_at: string;
  undone_at: string | null;
};

function mapRename(row: RenameRow): CodexRename {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    kind: row.kind,
    subjectId: row.subject_id,
    from: row.from_name,
    to: row.to_name,
    total: row.total,
    createdAt: row.created_at,
    undoneAt: row.undone_at,
  };
}

// How many renames a campaign keeps the undo of. Each holds every text it
// changed, whole, so a long table's story rewritten twenty times is the most
// it carries.
export const KEPT_RENAMES = 20;

export function recordRename(input: {
  campaignId: string;
  kind: CodexKind;
  subjectId: string;
  from: string;
  to: string;
  changes: RenameChange[];
  total: number;
  userId: string;
}): CodexRename {
  const db = getDatabase();
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO codex_renames (id, campaign_id, kind, subject_id, from_name, to_name, changes_json, total, user_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, input.campaignId, input.kind, input.subjectId, input.from, input.to, JSON.stringify(input.changes), input.total, input.userId, nowIso());
  db.prepare(
    `DELETE FROM codex_renames WHERE campaign_id = ? AND id NOT IN
       (SELECT id FROM codex_renames WHERE campaign_id = ? ORDER BY created_at DESC LIMIT ?)`,
  ).run(input.campaignId, input.campaignId, KEPT_RENAMES);
  return getRename(id)!;
}

export function getRename(id: string): CodexRename | null {
  const row = getDatabase().prepare(`SELECT * FROM codex_renames WHERE id = ?`).get(id) as RenameRow | undefined;
  return row ? mapRename(row) : null;
}

export function renameChanges(id: string): RenameChange[] {
  const row = getDatabase().prepare(`SELECT changes_json FROM codex_renames WHERE id = ?`).get(id) as { changes_json: string } | undefined;
  return parseJson<RenameChange[]>(row?.changes_json ?? "[]", []);
}

// The newest rename of one entry still standing: what its Undo undoes.
export function latestRename(campaignId: string, kind: CodexKind, subjectId: string): CodexRename | null {
  const row = getDatabase()
    .prepare(
      `SELECT * FROM codex_renames WHERE campaign_id = ? AND kind = ? AND subject_id = ? AND undone_at IS NULL
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get(campaignId, kind, subjectId) as RenameRow | undefined;
  return row ? mapRename(row) : null;
}

export function markRenameUndone(id: string) {
  // The texts it held are written back; only the line that says so stays.
  getDatabase().prepare(`UPDATE codex_renames SET undone_at = ?, changes_json = '[]' WHERE id = ?`).run(nowIso(), id);
}
