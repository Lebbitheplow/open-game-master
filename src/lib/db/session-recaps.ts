import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import {
  normalizeParty,
  normalizeSeat,
  type GmRecap,
  type PartyRecap,
  type RecapProgress,
  type RecapSource,
  type RecapStatus,
  type SeatRecap,
} from "@/lib/dm/session-recap-logic";

// The session recaps as stored (tables in src/lib/db/core.ts). Thin: the job
// that writes them is src/lib/dm/session-recap.ts, and who may read which
// part is decided there.

export type Attendee = { userId: string; name: string; characterId: string; characterName: string };

export type StoredRecap = {
  campaignId: string;
  number: number;
  status: RecapStatus;
  progress: RecapProgress | null;
  fromSeq: number;
  toSeq: number;
  startedAt: string;
  endedAt: string;
  attendees: Attendee[];
  party: PartyRecap | null;
  gm: GmRecap | null;
  source: RecapSource | "";
  error: string;
  editedBy: string;
  editedAt: string | null;
  boot: string;
  createdAt: string;
  updatedAt: string;
};

export type StoredSeat = {
  campaignId: string;
  number: number;
  userId: string;
  characterId: string;
  characterName: string;
  seat: SeatRecap | null;
  noteId: string;
  readAt: string | null;
};

type RecapRow = {
  campaign_id: string;
  number: number;
  status: string;
  progress_json: string;
  from_seq: number;
  to_seq: number;
  started_at: string;
  ended_at: string;
  attendees_json: string;
  party_json: string;
  gm_json: string;
  source: string;
  error: string;
  edited_by: string;
  edited_at: string | null;
  boot: string;
  created_at: string;
  updated_at: string;
};

type SeatRow = {
  campaign_id: string;
  number: number;
  user_id: string;
  character_id: string;
  character_name: string;
  seat_json: string;
  note_id: string;
  read_at: string | null;
};

const STATUSES: RecapStatus[] = ["queued", "writing", "ready", "failed", "cancelled"];

function mapRecap(row: RecapRow): StoredRecap {
  const progress = parseJson<Partial<RecapProgress>>(row.progress_json, {});
  return {
    campaignId: row.campaign_id,
    number: row.number,
    status: STATUSES.includes(row.status as RecapStatus) ? (row.status as RecapStatus) : "failed",
    progress: typeof progress.step === "string" ? { done: Number(progress.done) || 0, total: Number(progress.total) || 0, step: progress.step } : null,
    fromSeq: row.from_seq,
    toSeq: row.to_seq,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    attendees: parseJson<Attendee[]>(row.attendees_json, []).filter((entry) => entry && typeof entry.userId === "string"),
    party: row.party_json ? normalizeParty(parseJson<Partial<PartyRecap>>(row.party_json, {})) : null,
    gm: row.gm_json ? parseJson<GmRecap | null>(row.gm_json, null) : null,
    source: row.source === "model" || row.source === "record" ? row.source : "",
    error: row.error,
    editedBy: row.edited_by,
    editedAt: row.edited_at,
    boot: row.boot,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSeat(row: SeatRow): StoredSeat {
  return {
    campaignId: row.campaign_id,
    number: row.number,
    userId: row.user_id,
    characterId: row.character_id,
    characterName: row.character_name,
    seat: row.seat_json ? normalizeSeat(parseJson<Partial<SeatRecap>>(row.seat_json, {})) : null,
    noteId: row.note_id,
    readAt: row.read_at,
  };
}

export function getRecapRow(campaignId: string, number: number): StoredRecap | null {
  const row = getDatabase().prepare(`SELECT * FROM session_recaps WHERE campaign_id = ? AND number = ?`).get(campaignId, number) as RecapRow | undefined;
  return row ? mapRecap(row) : null;
}

export function listRecapRows(campaignId: string): StoredRecap[] {
  const rows = getDatabase().prepare(`SELECT * FROM session_recaps WHERE campaign_id = ? ORDER BY number DESC`).all(campaignId) as RecapRow[];
  return rows.map(mapRecap);
}

// Every job a process left queued or under way, oldest first.
export function listUnfinishedRecaps(): StoredRecap[] {
  const rows = getDatabase()
    .prepare(`SELECT * FROM session_recaps WHERE status IN ('queued', 'writing') ORDER BY created_at ASC`)
    .all() as RecapRow[];
  return rows.map(mapRecap);
}

// A new job for a session, or the old row started over (Write again). What
// was written stays until the new text replaces it, so a table reading the
// recap is never left with nothing while it is rewritten.
export function upsertRecapJob(input: {
  campaignId: string;
  number: number;
  fromSeq: number;
  toSeq: number;
  startedAt: string;
  endedAt: string;
  boot: string;
}): StoredRecap {
  const now = nowIso();
  getDatabase()
    .prepare(
      `INSERT INTO session_recaps (campaign_id, number, status, progress_json, from_seq, to_seq, started_at, ended_at, boot, error, created_at, updated_at)
       VALUES (?, ?, 'queued', '{}', ?, ?, ?, ?, ?, '', ?, ?)
       ON CONFLICT (campaign_id, number) DO UPDATE SET
         status = 'queued', progress_json = '{}', from_seq = excluded.from_seq, to_seq = excluded.to_seq,
         started_at = excluded.started_at, ended_at = excluded.ended_at, boot = excluded.boot, error = '', updated_at = excluded.updated_at`,
    )
    .run(input.campaignId, input.number, input.fromSeq, input.toSeq, input.startedAt, input.endedAt, input.boot, now, now);
  return getRecapRow(input.campaignId, input.number)!;
}

export function setRecapStatus(
  campaignId: string,
  number: number,
  patch: { status?: RecapStatus; progress?: RecapProgress | null; error?: string; boot?: string },
): void {
  const current = getRecapRow(campaignId, number);
  if (!current) return;
  getDatabase()
    .prepare(`UPDATE session_recaps SET status = ?, progress_json = ?, error = ?, boot = ?, updated_at = ? WHERE campaign_id = ? AND number = ?`)
    .run(
      patch.status ?? current.status,
      patch.progress === undefined ? JSON.stringify(current.progress ?? {}) : JSON.stringify(patch.progress ?? {}),
      (patch.error ?? current.error).slice(0, 300),
      patch.boot ?? current.boot,
      nowIso(),
      campaignId,
      number,
    );
}

export function saveRecapText(
  campaignId: string,
  number: number,
  input: { party: PartyRecap; gm: GmRecap; source: RecapSource; attendees: Attendee[] },
): void {
  getDatabase()
    .prepare(
      `UPDATE session_recaps SET status = 'ready', progress_json = '{}', party_json = ?, gm_json = ?, source = ?, attendees_json = ?, error = '', edited_by = '', edited_at = NULL, updated_at = ?
       WHERE campaign_id = ? AND number = ?`,
    )
    .run(JSON.stringify(input.party), JSON.stringify(input.gm), input.source, JSON.stringify(input.attendees), nowIso(), campaignId, number);
}

export function editPartyRecap(campaignId: string, number: number, party: PartyRecap, userId: string): void {
  const now = nowIso();
  getDatabase()
    .prepare(`UPDATE session_recaps SET party_json = ?, edited_by = ?, edited_at = ?, updated_at = ? WHERE campaign_id = ? AND number = ?`)
    .run(JSON.stringify(party), userId, now, now, campaignId, number);
}

export function deleteRecapRow(campaignId: string, number: number): boolean {
  const db = getDatabase();
  return db.transaction(() => {
    db.prepare(`DELETE FROM session_recap_seats WHERE campaign_id = ? AND number = ?`).run(campaignId, number);
    return db.prepare(`DELETE FROM session_recaps WHERE campaign_id = ? AND number = ?`).run(campaignId, number).changes > 0;
  })();
}

// ---- seats ----

export function listSeats(campaignId: string, number: number): StoredSeat[] {
  const rows = getDatabase()
    .prepare(`SELECT * FROM session_recap_seats WHERE campaign_id = ? AND number = ? ORDER BY character_name ASC`)
    .all(campaignId, number) as SeatRow[];
  return rows.map(mapSeat);
}

export function getSeat(campaignId: string, number: number, userId: string): StoredSeat | null {
  const row = getDatabase()
    .prepare(`SELECT * FROM session_recap_seats WHERE campaign_id = ? AND number = ? AND user_id = ?`)
    .get(campaignId, number, userId) as SeatRow | undefined;
  return row ? mapSeat(row) : null;
}

// A seat's recap. A first write is news (unread) unless `read` says the
// session is an old one written up late; a recap written again keeps
// whether it was read, so Write again does not nag the whole table.
export function saveSeat(input: { campaignId: string; number: number; userId: string; characterId: string; characterName: string; seat: SeatRecap | null; read: boolean }): void {
  getDatabase()
    .prepare(
      `INSERT INTO session_recap_seats (campaign_id, number, user_id, character_id, character_name, seat_json, read_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (campaign_id, number, user_id) DO UPDATE SET
         character_id = excluded.character_id, character_name = excluded.character_name, seat_json = excluded.seat_json`,
    )
    .run(input.campaignId, input.number, input.userId, input.characterId, input.characterName, input.seat ? JSON.stringify(input.seat) : "", input.read ? nowIso() : null);
}

export function editSeat(campaignId: string, number: number, userId: string, seat: SeatRecap): void {
  getDatabase()
    .prepare(`UPDATE session_recap_seats SET seat_json = ? WHERE campaign_id = ? AND number = ? AND user_id = ?`)
    .run(JSON.stringify(seat), campaignId, number, userId);
}

export function setSeatNote(campaignId: string, number: number, userId: string, noteId: string): void {
  getDatabase()
    .prepare(`UPDATE session_recap_seats SET note_id = ? WHERE campaign_id = ? AND number = ? AND user_id = ?`)
    .run(noteId, campaignId, number, userId);
}

export function markSeatRead(campaignId: string, number: number, userId: string): boolean {
  return (
    getDatabase()
      .prepare(`UPDATE session_recap_seats SET read_at = ? WHERE campaign_id = ? AND number = ? AND user_id = ? AND read_at IS NULL`)
      .run(nowIso(), campaignId, number, userId).changes > 0
  );
}

// For the home screen: each listed table's newest ready recap and whether
// this member has read it, in one query.
export function latestRecapsFor(userId: string, campaignIds: string[]): Map<string, { number: number; unread: boolean; leftOff: string }> {
  const out = new Map<string, { number: number; unread: boolean; leftOff: string }>();
  if (!campaignIds.length) return out;
  const marks = campaignIds.map(() => "?").join(", ");
  const rows = getDatabase()
    .prepare(
      `SELECT r.campaign_id, r.number, r.party_json, s.user_id AS seat_user, s.read_at
         FROM session_recaps r
         LEFT JOIN session_recap_seats s ON s.campaign_id = r.campaign_id AND s.number = r.number AND s.user_id = ?
        WHERE r.campaign_id IN (${marks}) AND r.status = 'ready'
        ORDER BY r.number DESC`,
    )
    .all(userId, ...campaignIds) as Array<{ campaign_id: string; number: number; party_json: string; seat_user: string | null; read_at: string | null }>;
  for (const row of rows) {
    if (out.has(row.campaign_id)) continue;
    const party = normalizeParty(parseJson<Partial<PartyRecap>>(row.party_json, {}));
    out.set(row.campaign_id, { number: row.number, unread: row.seat_user !== null && row.read_at === null, leftOff: party.leftOff });
  }
  return out;
}
