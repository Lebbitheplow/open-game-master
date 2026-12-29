import { getDatabase, nowIso } from "@/lib/db/core";
import { getUserByUsername, isCompanionUserId } from "@/lib/db/users";
import { contactBlocked } from "@/lib/db/moderation";
import { inviteProblem, workshopRole, type CoauthorRow, type CoauthorStatus, type WorkshopRole } from "@/lib/workshop/coauthors-logic";

// Workshop co-authors (schema note in src/lib/db/schema). An owner invites another
// account by name; the invite waits for that person's answer. Accepted, the
// co-author is also seated as an ordinary member of the workshop's campaigns
// row, so every campaign route that already admits the workshop's DM seat
// admits them (src/lib/dm/viewer.ts counts an active co-author of a workshop
// as a DM seat). Removed or leaving, both go. Rules: coauthors-logic.ts.

export type Coauthor = {
  userId: string;
  username: string;
  status: CoauthorStatus;
  invitedAt: string;
  answeredAt: string | null;
};

type CoauthorDbRow = { user_id: string; username: string; status: CoauthorStatus; invited_at: string; answered_at: string | null };

export function listCoauthors(workshopId: string): Coauthor[] {
  const rows = getDatabase()
    .prepare(
      `SELECT w.user_id, u.username, w.status, w.invited_at, w.answered_at
       FROM workshop_coauthors w JOIN users u ON u.id = w.user_id
       WHERE w.workshop_id = ? ORDER BY w.invited_at ASC`,
    )
    .all(workshopId) as CoauthorDbRow[];
  return rows.map((row) => ({ userId: row.user_id, username: row.username, status: row.status, invitedAt: row.invited_at, answeredAt: row.answered_at }));
}

// The accounts that write in a workshop beside its owner, for the seat
// check. One indexed read; a campaign that is not a workshop has none.
export function activeCoauthorIds(workshopId: string): string[] {
  const rows = getDatabase()
    .prepare(`SELECT user_id FROM workshop_coauthors WHERE workshop_id = ? AND status = 'active'`)
    .all(workshopId) as Array<{ user_id: string }>;
  return rows.map((row) => row.user_id);
}

function rowsFor(workshopId: string): CoauthorRow[] {
  const rows = getDatabase()
    .prepare(`SELECT user_id, status FROM workshop_coauthors WHERE workshop_id = ?`)
    .all(workshopId) as Array<{ user_id: string; status: CoauthorStatus }>;
  return rows.map((row) => ({ userId: row.user_id, status: row.status }));
}

function ownerOf(workshopId: string): string | null {
  const row = getDatabase()
    .prepare(`SELECT owner_user_id FROM campaigns WHERE id = ? AND kind = 'workshop'`)
    .get(workshopId) as { owner_user_id: string } | undefined;
  return row?.owner_user_id ?? null;
}

// The role a user holds in a workshop: its owner, an active co-author, or
// nobody (null), including a campaign id that is not a workshop.
export function roleInWorkshop(workshopId: string, userId: string): WorkshopRole | null {
  const owner = ownerOf(workshopId);
  if (!owner) return null;
  return workshopRole(owner, userId === owner ? [] : rowsFor(workshopId), userId);
}

// Whose Homebrew shelf a request made from inside a workshop reads and
// writes: the owner's, for its owner and its co-authors, since a
// workshop's Homebrew and Bestiary are its owner's shelf
// (src/lib/content/scope.ts). Anyone else keeps their own.
export function shelfOwnerFor(workshopId: string | null | undefined, userId: string): string {
  if (!workshopId) return userId;
  const role = roleInWorkshop(workshopId, userId);
  return role === "coauthor" ? (ownerOf(workshopId) ?? userId) : userId;
}

export type InviteOutcome = { invited: Coauthor } | { error: string; status: number };

// The answer an unknown name and a block share, so neither can be probed
// (the friends route answers the same way).
const UNKNOWN = "No one by that name can be invited. Check the spelling, or pick them from your friends.";

export function inviteCoauthor(workshopId: string, invitedBy: string, username: string): InviteOutcome {
  const owner = ownerOf(workshopId);
  if (!owner) return { error: "Workshop not found.", status: 404 };
  const found = getUserByUsername(username.trim());
  const target = found && !isCompanionUserId(found.id) && !contactBlocked(owner, found.id) ? { id: found.id } : null;
  const problem = inviteProblem({ ownerUserId: owner, target, coauthors: rowsFor(workshopId) });
  if (problem) return { error: target ? problem : UNKNOWN, status: target ? 409 : 400 };
  const at = nowIso();
  getDatabase()
    .prepare(`INSERT INTO workshop_coauthors (workshop_id, user_id, status, invited_by, invited_at) VALUES (?, ?, 'invited', ?, ?)`)
    .run(workshopId, target!.id, invitedBy, at);
  return { invited: listCoauthors(workshopId).find((row) => row.userId === target!.id)! };
}

export type WorkshopInvite = { workshopId: string; title: string; ownerName: string; invitedAt: string };

// The invites waiting on a user's answer.
export function listInvitesFor(userId: string): WorkshopInvite[] {
  const rows = getDatabase()
    .prepare(
      `SELECT w.workshop_id, c.title, u.username AS owner_name, w.invited_at
       FROM workshop_coauthors w
       JOIN campaigns c ON c.id = w.workshop_id
       JOIN users u ON u.id = c.owner_user_id
       WHERE w.user_id = ? AND w.status = 'invited'
       ORDER BY w.invited_at DESC`,
    )
    .all(userId) as Array<{ workshop_id: string; title: string; owner_name: string; invited_at: string }>;
  return rows.map((row) => ({ workshopId: row.workshop_id, title: row.title, ownerName: row.owner_name, invitedAt: row.invited_at }));
}

// The invitee's answer. Accepting seats them as a member of the workshop's
// row; declining forgets the invite, so the owner may ask again later.
export function answerInvite(workshopId: string, userId: string, accept: boolean): boolean {
  const db = getDatabase();
  const row = db
    .prepare(`SELECT status FROM workshop_coauthors WHERE workshop_id = ? AND user_id = ?`)
    .get(workshopId, userId) as { status: CoauthorStatus } | undefined;
  if (!row || row.status !== "invited") return false;
  db.transaction(() => {
    if (!accept) {
      db.prepare(`DELETE FROM workshop_coauthors WHERE workshop_id = ? AND user_id = ?`).run(workshopId, userId);
      return;
    }
    const at = nowIso();
    db.prepare(`UPDATE workshop_coauthors SET status = 'active', answered_at = ? WHERE workshop_id = ? AND user_id = ?`).run(at, workshopId, userId);
    db.prepare(
      `INSERT OR IGNORE INTO campaign_members (campaign_id, user_id, role, ready, joined_at) VALUES (?, ?, 'player', 0, ?)`,
    ).run(workshopId, userId, at);
  })();
  return true;
}

// Takes a co-author out, whether the owner removed them or they left, with
// their seat. An invite not yet answered is withdrawn the same way.
export function removeCoauthor(workshopId: string, userId: string): boolean {
  const db = getDatabase();
  const owner = ownerOf(workshopId);
  if (!owner || owner === userId) return false;
  let removed = false;
  db.transaction(() => {
    removed = db.prepare(`DELETE FROM workshop_coauthors WHERE workshop_id = ? AND user_id = ?`).run(workshopId, userId).changes > 0;
    if (removed) db.prepare(`DELETE FROM campaign_members WHERE campaign_id = ? AND user_id = ?`).run(workshopId, userId);
  })();
  return removed;
}

// The workshops shared with a user, as ids, newest change first.
export function sharedWorkshopIds(userId: string): string[] {
  const rows = getDatabase()
    .prepare(
      `SELECT w.workshop_id FROM workshop_coauthors w JOIN campaigns c ON c.id = w.workshop_id
       WHERE w.user_id = ? AND w.status = 'active' ORDER BY c.updated_at DESC`,
    )
    .all(userId) as Array<{ workshop_id: string }>;
  return rows.map((row) => row.workshop_id);
}

// Who last saved a record of a workshop (or a campaign's world), for "Last
// edited by" and for naming the other author when two saves clash.
export function noteEdit(campaignId: string, recordKey: string, userId: string): void {
  getDatabase()
    .prepare(
      `INSERT INTO record_edits (campaign_id, record_key, user_id, edited_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (campaign_id, record_key) DO UPDATE SET user_id = excluded.user_id, edited_at = excluded.edited_at`,
    )
    .run(campaignId, recordKey, userId, nowIso());
}

export type LastEdit = { userId: string; username: string; at: string };

export function lastEdit(campaignId: string, recordKey: string): LastEdit | null {
  const row = getDatabase()
    .prepare(
      `SELECT r.user_id, u.username, r.edited_at FROM record_edits r LEFT JOIN users u ON u.id = r.user_id
       WHERE r.campaign_id = ? AND r.record_key = ?`,
    )
    .get(campaignId, recordKey) as { user_id: string; username: string | null; edited_at: string } | undefined;
  return row ? { userId: row.user_id, username: row.username ?? "Someone", at: row.edited_at } : null;
}

// Every record's last edit in one campaign, keyed by record, for a list.
export function lastEdits(campaignId: string): Record<string, LastEdit> {
  const rows = getDatabase()
    .prepare(
      `SELECT r.record_key, r.user_id, u.username, r.edited_at FROM record_edits r LEFT JOIN users u ON u.id = r.user_id
       WHERE r.campaign_id = ?`,
    )
    .all(campaignId) as Array<{ record_key: string; user_id: string; username: string | null; edited_at: string }>;
  return Object.fromEntries(rows.map((row) => [row.record_key, { userId: row.user_id, username: row.username ?? "Someone", at: row.edited_at }]));
}
