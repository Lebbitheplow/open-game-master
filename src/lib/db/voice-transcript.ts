import { getDatabase, nowIso } from "@/lib/db/core";
import type { TranscriptLine } from "@/lib/voice/transcript";

// Transcript lines (docs/vtt-parity-implementation-plan.md 13.3): what
// was said at the table, by whom, and when on both clocks. Never fed to
// the DM prompt; read by the beat drafter and the chapter close.
//
// Lines of a session brought in afterwards (src/lib/session-upload) live
// here too, marked with their upload and, once in the story, their session
// number. The live readers below leave them out: their times are when the
// session was played, often weeks back, and their story already reached
// the chronicle as the upload's own beats.

type Row = { id: string; user_id: string; speaker: string; text: string; clock_label: string; started_at: string; created_at: string };

export function insertTranscriptLines(campaignId: string, userId: string, lines: TranscriptLine[]): number {
  const db = getDatabase();
  const now = nowIso();
  const insert = db.prepare(
    `INSERT INTO voice_transcript (id, campaign_id, user_id, speaker, text, clock_label, started_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  db.transaction(() => {
    for (const line of lines) {
      insert.run(crypto.randomUUID(), campaignId, userId, line.speaker.slice(0, 80), line.text.slice(0, 1200), line.clockLabel.slice(0, 160), line.startedAt, now);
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
