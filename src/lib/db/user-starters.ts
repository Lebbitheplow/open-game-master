import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import {
  readStarterBody,
  SAVED_STARTERS_PER_KIND,
  type SavedStarter,
  type SavedStarterKind,
} from "@/lib/workshop/starters/saved-logic";

// A GM's own starters (src/lib/workshop/starters/saved-logic.ts). Personal,
// like their homebrew shelf: they follow the account to every workshop and
// table, and go when it does (ON DELETE CASCADE).

type Row = {
  id: string;
  kind: SavedStarterKind;
  name: string;
  starter_json: string;
  created_at: string;
  updated_at: string;
};

function mapRow(row: Row): SavedStarter | null {
  // Read back through the same check as a save, so a row an older build
  // wrote, or one edited by hand, never reaches a form half-shaped.
  const body = readStarterBody(row.kind, parseJson<unknown>(row.starter_json, {}));
  if (!body.ok) return null;
  return { id: row.id, kind: row.kind, name: row.name, starter: body.body, createdAt: row.created_at, updatedAt: row.updated_at };
}

export function listUserStarters(userId: string, kind?: SavedStarterKind): SavedStarter[] {
  const rows = (kind
    ? getDatabase().prepare(`SELECT * FROM user_starters WHERE user_id = ? AND kind = ? ORDER BY updated_at DESC`).all(userId, kind)
    : getDatabase().prepare(`SELECT * FROM user_starters WHERE user_id = ? ORDER BY updated_at DESC`).all(userId)) as Row[];
  return rows.flatMap((row) => mapRow(row) ?? []);
}

function getUserStarter(userId: string, id: string): SavedStarter | null {
  const row = getDatabase().prepare(`SELECT * FROM user_starters WHERE id = ? AND user_id = ?`).get(id, userId) as Row | undefined;
  return row ? mapRow(row) : null;
}

export function countUserStarters(userId: string, kind: SavedStarterKind): number {
  return (getDatabase().prepare(`SELECT COUNT(*) AS n FROM user_starters WHERE user_id = ? AND kind = ?`).get(userId, kind) as { n: number }).n;
}

export function saveUserStarter<K extends SavedStarterKind>(
  userId: string,
  kind: K,
  name: string,
  starter: SavedStarter<K>["starter"],
): SavedStarter | { error: string } {
  if (countUserStarters(userId, kind) >= SAVED_STARTERS_PER_KIND) {
    return { error: `You have ${SAVED_STARTERS_PER_KIND} of your own starters of this kind. Delete one you no longer use to save another.` };
  }
  const id = crypto.randomUUID();
  const now = nowIso();
  getDatabase()
    .prepare(`INSERT INTO user_starters (id, user_id, kind, name, starter_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(id, userId, kind, name, JSON.stringify(starter), now, now);
  return getUserStarter(userId, id) ?? { error: "Could not save that." };
}

export function renameUserStarter(userId: string, id: string, name: string): SavedStarter | null {
  const done = getDatabase()
    .prepare(`UPDATE user_starters SET name = ?, updated_at = ? WHERE id = ? AND user_id = ?`)
    .run(name, nowIso(), id, userId);
  return done.changes ? getUserStarter(userId, id) : null;
}

export function deleteUserStarter(userId: string, id: string): boolean {
  return getDatabase().prepare(`DELETE FROM user_starters WHERE id = ? AND user_id = ?`).run(id, userId).changes > 0;
}
