import { getDatabase, nowIso } from "@/lib/db/core";
import type { TranscriptLine } from "@/lib/voice/transcript";
import { sessionSpans, type SessionMark, type SessionSpan, type ViewLine } from "@/lib/voice/transcript-view-logic";

// Transcript lines (docs/vtt-parity-implementation-plan.md 13.3): what
// was said at the table, by whom, and when on both clocks. Never fed to
// the DM prompt; read by the beat drafter, the chapter close, the
// Story > Transcript panel and the story export.
//
// Lines of a session brought in afterwards (src/lib/session-upload) live
// here too, marked with their upload and, once in the story, their session
// number. The live readers below leave them out: their times are when the
// session was played, often weeks back, and their story already reached
// the chronicle as the upload's own beats.

type Row = {
  id: string;
  user_id: string;
  speaker: string;
  text: string;
  clock_label: string;
  started_at: string;
  created_at: string;
  session_number: number | null;
  edited_at: string | null;
};

// `session`: the session an upload belongs to (the session-upload work
// stores a session played elsewhere long after it was said); a line heard
// live leaves it out and is placed by when it was stored.
export function insertTranscriptLines(campaignId: string, userId: string, lines: TranscriptLine[], options: { session?: number } = {}): number {
  const db = getDatabase();
  const now = nowIso();
  const insert = db.prepare(
    `INSERT INTO voice_transcript (id, campaign_id, user_id, speaker, text, clock_label, started_at, created_at, session_number) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  db.transaction(() => {
    for (const line of lines) {
      insert.run(crypto.randomUUID(), campaignId, userId, line.speaker.slice(0, 80), line.text.slice(0, 1200), line.clockLabel.slice(0, 160), line.startedAt, now, options.session ?? null);
    }
  })();
  return lines.length;
}

export function listTranscriptSince(campaignId: string, sinceIso: string, limit = 400): TranscriptLine[] {
  const rows = getDatabase()
    .prepare(`SELECT * FROM voice_transcript WHERE campaign_id = ? AND upload_id IS NULL AND started_at > ? ORDER BY started_at ASC LIMIT ?`)
    .all(campaignId, sinceIso, limit) as Row[];
  return rows.map((row) => ({ speaker: row.speaker, text: row.text, startedAt: row.started_at, clockLabel: row.clock_label }));
}

function viewLine(row: Row): ViewLine {
  return {
    id: row.id,
    userId: row.user_id,
    speaker: row.speaker,
    text: row.text,
    startedAt: row.started_at,
    createdAt: row.created_at,
    clockLabel: row.clock_label,
    sessionNumber: row.session_number,
    editedAt: row.edited_at,
  };
}

// Every line of a campaign, in the order it was said. A long campaign's
// transcript is tens of thousands of short rows, which SQLite hands back in
// well under a second; the view filters them by session in code, since a
// line's session is worked out from the session events.
export function listAllTranscriptLines(campaignId: string): ViewLine[] {
  const rows = getDatabase()
    .prepare(`SELECT * FROM voice_transcript WHERE campaign_id = ? ORDER BY started_at ASC, created_at ASC`)
    .all(campaignId) as Row[];
  return rows.map(viewLine);
}

export function getTranscriptLine(campaignId: string, lineId: string): ViewLine | null {
  const row = getDatabase().prepare(`SELECT * FROM voice_transcript WHERE campaign_id = ? AND id = ?`).get(campaignId, lineId) as Row | undefined;
  return row ? viewLine(row) : null;
}

export function updateTranscriptLine(campaignId: string, lineId: string, change: { speaker?: string; text?: string; userId?: string }): ViewLine | null {
  const current = getTranscriptLine(campaignId, lineId);
  if (!current) {
    return null;
  }
  getDatabase()
    .prepare(`UPDATE voice_transcript SET speaker = ?, text = ?, user_id = ?, edited_at = ? WHERE campaign_id = ? AND id = ?`)
    .run(change.speaker ?? current.speaker, change.text ?? current.text, change.userId ?? current.userId, nowIso(), campaignId, lineId);
  return getTranscriptLine(campaignId, lineId);
}

export function deleteTranscriptLine(campaignId: string, lineId: string): boolean {
  return getDatabase().prepare(`DELETE FROM voice_transcript WHERE campaign_id = ? AND id = ?`).run(campaignId, lineId).changes > 0;
}

// One speaker renamed on many lines at once (the lines of one session the
// view picked out), each moved to the player behind the new name.
export function renameTranscriptSpeaker(campaignId: string, lineIds: readonly string[], speaker: string, userId: string | null): number {
  const db = getDatabase();
  const now = nowIso();
  const update = userId
    ? db.prepare(`UPDATE voice_transcript SET speaker = ?, user_id = ?, edited_at = ? WHERE campaign_id = ? AND id = ?`)
    : db.prepare(`UPDATE voice_transcript SET speaker = ?, edited_at = ? WHERE campaign_id = ? AND id = ?`);
  let changed = 0;
  db.transaction(() => {
    for (const id of lineIds) {
      changed += (userId ? update.run(speaker, userId, now, campaignId, id) : update.run(speaker, now, campaignId, id)).changes;
    }
  })();
  return changed;
}

// The table's sessions as session-hold.ts writes them: every start and end,
// in order, read straight from the event log.
export function sessionMarks(campaignId: string): SessionMark[] {
  const rows = getDatabase()
    .prepare(
      `SELECT seq, type, payload_json AS payload, created_at AS at FROM campaign_events
        WHERE campaign_id = ? AND type IN ('session_started', 'session_ended') ORDER BY seq ASC`,
    )
    .all(campaignId) as Array<{ seq: number; type: SessionMark["type"]; payload: string; at: string }>;
  return rows.map((row) => {
    let number = 0;
    try {
      const parsed = JSON.parse(row.payload) as { number?: unknown };
      number = typeof parsed.number === "number" && Number.isFinite(parsed.number) ? parsed.number : 0;
    } catch {
      number = 0;
    }
    return { type: row.type, number, at: row.at, seq: row.seq };
  });
}

export function campaignSessionSpans(campaignId: string): SessionSpan[] {
  return sessionSpans(sessionMarks(campaignId));
}

// A line of an uploaded session: who (the name on screen, and the member
// when known), what, and when it was said within the recording.
export type UploadLine = {
  id: string;
  userId: string;
  speaker: string;
  // The track's own name, as the recording gave it ("2-Alice"), or "" for
  // a one-microphone recording or a pasted transcript.
  track: string;
  text: string;
  startedAt: string;
  endedAt: string | null;
  sessionNumber: number | null;
};

type UploadRow = Row & { ended_at: string | null; session_number: number | null; track: string };

function uploadLine(row: UploadRow): UploadLine {
  return {
    id: row.id,
    userId: row.user_id,
    speaker: row.speaker,
    track: row.track,
    text: row.text,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    sessionNumber: row.session_number,
  };
}

// `voice` is the voice a one-microphone recording's separator heard say
// the line (src/lib/speaker-separation), so naming that voice names it.
export function insertUploadLines(
  campaignId: string,
  uploadId: string,
  lines: Array<Omit<UploadLine, "id" | "sessionNumber"> & { voice?: number | null }>,
): void {
  const db = getDatabase();
  const now = nowIso();
  const insert = db.prepare(
    `INSERT INTO voice_transcript (id, campaign_id, user_id, speaker, text, clock_label, track, started_at, ended_at, upload_id, voice, created_at)
     VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?)`,
  );
  db.transaction(() => {
    for (const line of lines) {
      insert.run(crypto.randomUUID(), campaignId, line.userId, line.speaker.slice(0, 80), line.text.slice(0, 1200), line.track.slice(0, 160), line.startedAt, line.endedAt, uploadId, line.voice ?? null, now);
    }
  })();
}

export function listUploadLines(uploadId: string): UploadLine[] {
  const rows = getDatabase()
    .prepare(`SELECT * FROM voice_transcript WHERE upload_id = ? ORDER BY started_at ASC, rowid ASC`)
    .all(uploadId) as UploadRow[];
  return rows.map(uploadLine);
}

export function countUploadLines(uploadId: string): number {
  const row = getDatabase().prepare(`SELECT COUNT(*) AS n FROM voice_transcript WHERE upload_id = ?`).get(uploadId) as { n: number };
  return row.n;
}

// Every line of one session of the campaign, uploaded or not yet in the
// story: the transcript of what was said, in order.
export function listSessionLines(campaignId: string, sessionNumber: number): UploadLine[] {
  const rows = getDatabase()
    .prepare(`SELECT * FROM voice_transcript WHERE campaign_id = ? AND session_number = ? ORDER BY started_at ASC, rowid ASC`)
    .all(campaignId, sessionNumber) as UploadRow[];
  return rows.map(uploadLine);
}

export function setUploadSessionNumber(uploadId: string, sessionNumber: number): void {
  getDatabase().prepare(`UPDATE voice_transcript SET session_number = ? WHERE upload_id = ?`).run(sessionNumber, uploadId);
}

// Every line from one track takes a speaker: the GM said who "2-Alice" is.
export function relabelUploadTrack(uploadId: string, track: string, speaker: { userId: string; label: string }): number {
  return getDatabase()
    .prepare(`UPDATE voice_transcript SET speaker = ?, user_id = ? WHERE upload_id = ? AND track = ?`)
    .run(speaker.label.slice(0, 80), speaker.userId, uploadId, track).changes;
}

// One line said by someone else, or heard wrong.
export function updateUploadLine(uploadId: string, lineId: string, change: { speaker?: { userId: string; label: string }; text?: string }): boolean {
  const db = getDatabase();
  const line = db.prepare(`SELECT id FROM voice_transcript WHERE id = ? AND upload_id = ?`).get(lineId, uploadId);
  if (!line) {
    return false;
  }
  if (change.speaker) {
    // Placed by hand: naming its voice later leaves it where the GM put it.
    db.prepare(`UPDATE voice_transcript SET speaker = ?, user_id = ?, voice = NULL WHERE id = ?`).run(change.speaker.label.slice(0, 80), change.speaker.userId, lineId);
  }
  if (change.text !== undefined) {
    db.prepare(`UPDATE voice_transcript SET text = ? WHERE id = ?`).run(change.text.slice(0, 1200), lineId);
  }
  return true;
}

export function deleteUploadLine(uploadId: string, lineId: string): boolean {
  return getDatabase().prepare(`DELETE FROM voice_transcript WHERE id = ? AND upload_id = ?`).run(lineId, uploadId).changes > 0;
}

export function deleteUploadLines(uploadId: string): void {
  getDatabase().prepare(`DELETE FROM voice_transcript WHERE upload_id = ?`).run(uploadId);
}
