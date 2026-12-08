import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import type { OrderEntry } from "@/lib/db/encounters";

// The players who left a table for good (issue 997): by themselves, or
// removed by whoever decides there (src/lib/leave-table-logic.ts). The row
// is the whole of "away": the membership is gone, the player's characters
// stay in the database as they were, and every reader of the party skips a
// sheet whose player has a row here (AWAY_SHEET below, read by listSheets).
// Coming back deletes the row, so the same characters are in play again.
//
// A row of its own rather than "the sheet's owner is not a member": a test
// fight's sheets belong to its author's workshop, and a companion's to a
// bot user, and neither is anybody who left.

export type Departure = {
  campaignId: string;
  userId: string;
  username: string;
  leftAt: string;
  // Who removed them; null for a player who left by themselves.
  removedBy: string | null;
  // Whether the invite code seats them again. A player who left may always
  // come back; one who was removed waits for whoever decides.
  mayRejoin: boolean;
};

type Row = {
  campaign_id: string;
  user_id: string;
  username: string | null;
  left_at: string;
  removed_by: string | null;
  may_rejoin: number;
};

function mapRow(row: Row): Departure {
  return {
    campaignId: row.campaign_id,
    userId: row.user_id,
    username: row.username ?? "",
    leftAt: row.left_at,
    removedBy: row.removed_by,
    mayRejoin: Boolean(row.may_rejoin),
  };
}

// The condition that marks a sheet as away, for a query over
// character_sheets (pass its alias with the dot where it has one). Kept as
// one string so every reader that must skip the away, or list only them,
// asks the same question. The columns are always named with their table:
// bare, they would be read as the departure row's own inside the subquery,
// and every sheet would be away as soon as anybody had left any table.
export function awaySheet(alias = "character_sheets."): string {
  return `EXISTS (SELECT 1 FROM table_departures gone WHERE gone.campaign_id = ${alias}campaign_id AND gone.user_id = ${alias}user_id)`;
}

export function listDepartures(campaignId: string): Departure[] {
  const rows = getDatabase()
    .prepare(
      `SELECT d.*, u.username FROM table_departures d LEFT JOIN users u ON u.id = d.user_id
       WHERE d.campaign_id = ? ORDER BY d.left_at DESC`,
    )
    .all(campaignId) as Row[];
  return rows.map(mapRow);
}

export function getDeparture(campaignId: string, userId: string): Departure | null {
  const row = getDatabase()
    .prepare(
      `SELECT d.*, u.username FROM table_departures d LEFT JOIN users u ON u.id = d.user_id
       WHERE d.campaign_id = ? AND d.user_id = ?`,
    )
    .get(campaignId, userId) as Row | undefined;
  return row ? mapRow(row) : null;
}

// What a seat does not carry over a departure: who it is, and what a fresh
// seat sets for itself (a returning player readies up again in a lobby).
const SEAT_STARTS_AFRESH: ReadonlySet<string> = new Set(["campaign_id", "user_id", "role", "ready", "joined_at"]);

// The seat as its player left it, put back on the fresh one the invite code
// just made: the lead's mute, the character they fielded where a player has
// several, their dice. Without it a muted player lifted the mute by leaving
// and coming back with the code, which a leaver may always do, and a player
// with a bench came back fielding a different character. Only columns the
// seats still have are written, so a row kept by an older build is safe.
export function restoreSeat(campaignId: string, userId: string): void {
  const db = getDatabase();
  const row = db.prepare(`SELECT seat_json FROM table_departures WHERE campaign_id = ? AND user_id = ?`).get(campaignId, userId) as
    | { seat_json: string | null }
    | undefined;
  const kept = parseJson<Record<string, string | number | null>>(row?.seat_json ?? "{}", {});
  const columns = new Set((db.prepare(`PRAGMA table_info(campaign_members)`).all() as Array<{ name: string }>).map((column) => column.name));
  const names = Object.keys(kept).filter((column) => columns.has(column) && !SEAT_STARTS_AFRESH.has(column));
  if (!names.length) {
    return;
  }
  db.prepare(`UPDATE campaign_members SET ${names.map((column) => `"${column}" = ?`).join(", ")} WHERE campaign_id = ? AND user_id = ?`).run(
    ...names.map((column) => kept[column]),
    campaignId,
    userId,
  );
}

// Ends the membership and files the departure, in one transaction: a seat
// gone with no row would leave the player's characters in the party with
// nobody to play them. False when they were not a member.
export function recordDeparture(campaignId: string, userId: string, removedBy: string | null): boolean {
  const db = getDatabase();
  return db.transaction(() => {
    const seat = db.prepare(`SELECT * FROM campaign_members WHERE campaign_id = ? AND user_id = ?`).get(campaignId, userId) as
      | Record<string, unknown>
      | undefined;
    const gone = db.prepare(`DELETE FROM campaign_members WHERE campaign_id = ? AND user_id = ?`).run(campaignId, userId);
    if (!gone.changes) {
      return false;
    }
    const kept = Object.fromEntries(Object.entries(seat ?? {}).filter(([column]) => !SEAT_STARTS_AFRESH.has(column)));
    db.prepare(
      `INSERT INTO table_departures (campaign_id, user_id, left_at, removed_by, may_rejoin, seat_json) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (campaign_id, user_id) DO UPDATE SET left_at = excluded.left_at, removed_by = excluded.removed_by,
         may_rejoin = excluded.may_rejoin, seat_json = excluded.seat_json`,
    ).run(campaignId, userId, nowIso(), removedBy, removedBy ? 0 : 1, JSON.stringify(kept));
    db.prepare(`UPDATE campaigns SET updated_at = ? WHERE id = ?`).run(nowIso(), campaignId);
    return true;
  })();
}

// Whoever decides lets a removed player use the invite code again. False
// when nobody by that id left this table.
export function allowRejoin(campaignId: string, userId: string): boolean {
  return (
    getDatabase().prepare(`UPDATE table_departures SET may_rejoin = 1 WHERE campaign_id = ? AND user_id = ?`).run(campaignId, userId).changes > 0
  );
}

// The player is back: their characters are in play again from this moment.
export function clearDeparture(campaignId: string, userId: string): boolean {
  return getDatabase().prepare(`DELETE FROM table_departures WHERE campaign_id = ? AND user_id = ?`).run(campaignId, userId).changes > 0;
}

// A chapter rewind restores the sheets, the fights and the boards as they
// stood at the chapter's start (src/lib/dm/rollback-logic.ts), and the
// departures are not among what it restores: a player who has left since
// stays gone. Their characters would come back standing in a restored
// fight, holding a turn nobody will take, so they are swept out of what was
// restored: the order of a fight still running (the pointer kept on whoever
// held it), their tokens, and a character or an ally left in their hands.
// Plain rows, no events: a rewind tells every screen to read the table again.
export function sweepAwayFromRestored(campaignId: string): void {
  const db = getDatabase();
  const away = db
    .prepare(`SELECT id, user_id FROM character_sheets WHERE campaign_id = ? AND ${awaySheet()}`)
    .all(campaignId) as Array<{ id: string; user_id: string }>;
  const leavers = (db.prepare(`SELECT user_id FROM table_departures WHERE campaign_id = ?`).all(campaignId) as Array<{ user_id: string }>).map(
    (row) => row.user_id,
  );
  for (const userId of leavers) {
    db.prepare(`UPDATE character_sheets SET played_by = NULL WHERE campaign_id = ? AND played_by = ?`).run(campaignId, userId);
    db.prepare(`UPDATE character_sheets SET commanded_by = NULL WHERE campaign_id = ? AND commanded_by = ?`).run(campaignId, userId);
  }
  if (!away.length) {
    return;
  }
  const gone = new Set(away.map((row) => row.id));
  for (const { id } of away) {
    db.prepare(`DELETE FROM battle_tokens WHERE campaign_id = ? AND ref_id = ?`).run(campaignId, id);
    db.prepare(`UPDATE character_sheets SET played_by = NULL WHERE id = ?`).run(id);
  }
  const fights = db
    .prepare(`SELECT id, order_json, turn_index FROM encounters WHERE campaign_id = ? AND status = 'active'`)
    .all(campaignId) as Array<{ id: string; order_json: string | null; turn_index: number }>;
  for (const fight of fights) {
    const order = parseJson<OrderEntry[]>(fight.order_json ?? "[]", []);
    const kept = order.filter((entry) => !(entry.kind === "pc" && gone.has(entry.characterId)));
    if (kept.length === order.length) {
      continue;
    }
    // The pointer stays on whoever held it; when that was one of the away,
    // it rests on the next still there.
    const holder = order[fight.turn_index];
    let at = holder ? kept.indexOf(holder) : -1;
    if (at === -1) {
      const after = order.slice(fight.turn_index + 1).find((entry) => kept.includes(entry));
      at = after ? kept.indexOf(after) : 0;
    }
    db.prepare(`UPDATE encounters SET order_json = ?, turn_index = ? WHERE id = ?`).run(JSON.stringify(kept), Math.max(0, at), fight.id);
  }
}
