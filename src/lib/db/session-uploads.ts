import { getDatabase, nowIso } from "@/lib/db/core";
import { speakerKey, type SpeakerChoice, type UploadFile, type UploadKind, type UploadStage, type UploadStatus } from "@/lib/session-upload/upload-logic";

// Sessions brought in from elsewhere (src/lib/session-upload). The row is
// the job's whole state: a restart reads it back and carries on.

// Where a job stands, so a restart resumes rather than starts over.
export type UploadProgress = {
  // Bytes received so far, for a resumed upload.
  received?: number;
  // Seconds of each stored file already transcribed (its lines are stored).
  tracks?: Record<string, number>;
  // Where the current stage began, for its pace.
  stageStartSeconds?: number;
  // Writing the story: the beats drafted so far, in order.
  beats?: string[];
  parts?: number;
  // Writing the session into the story: whether it was started, and how
  // many of its beats are in (src/lib/session-upload/commit.ts).
  commit?: { started: boolean; written: number };
  // Every word is written down (the audio may be gone): a job picked up
  // again goes on from naming voices and writing the story.
  heard?: boolean;
  // The GM was asked once to name the voices, or chose to go on without.
  askedNames?: boolean;
  skipNames?: boolean;
};

export type SessionUpload = {
  id: string;
  campaignId: string;
  createdBy: string;
  kind: UploadKind;
  status: UploadStatus;
  stage: UploadStage;
  doneSeconds: number;
  totalSeconds: number;
  stageStartedAt: string | null;
  engine: string;
  error: string;
  playedAt: string;
  attendees: string[];
  files: UploadFile[];
  speakers: Record<string, SpeakerChoice>;
  text: string;
  keepAudio: boolean;
  progress: UploadProgress;
  sessionNumber: number | null;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
};

type Row = {
  id: string;
  campaign_id: string;
  created_by: string;
  kind: string;
  status: string;
  stage: string;
  done_seconds: number;
  total_seconds: number;
  stage_started_at: string | null;
  engine: string;
  error: string;
  played_at: string;
  attendees_json: string;
  files_json: string;
  speakers_json: string;
  text: string;
  keep_audio: number;
  progress_json: string;
  session_number: number | null;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
};

function parse<T>(json: string, fallback: T): T {
  try {
    return (JSON.parse(json) as T) ?? fallback;
  } catch {
    return fallback;
  }
}

function fromRow(row: Row): SessionUpload {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    createdBy: row.created_by,
    kind: row.kind as UploadKind,
    status: row.status as UploadStatus,
    stage: row.stage as UploadStage,
    doneSeconds: row.done_seconds,
    totalSeconds: row.total_seconds,
    stageStartedAt: row.stage_started_at,
    engine: row.engine,
    error: row.error,
    playedAt: row.played_at,
    attendees: parse<string[]>(row.attendees_json, []),
    files: parse<UploadFile[]>(row.files_json, []),
    speakers: parse<Record<string, SpeakerChoice>>(row.speakers_json, {}),
    text: row.text,
    keepAudio: row.keep_audio === 1,
    progress: parse<UploadProgress>(row.progress_json, {}),
    sessionNumber: row.session_number,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    finishedAt: row.finished_at,
  };
}

export function createUpload(input: {
  campaignId: string;
  createdBy: string;
  kind: UploadKind;
  status: UploadStatus;
  playedAt: string;
  attendees: string[];
  files?: UploadFile[];
  text?: string;
  keepAudio?: boolean;
}): SessionUpload {
  const id = crypto.randomUUID();
  const now = nowIso();
  getDatabase()
    .prepare(
      `INSERT INTO session_uploads (id, campaign_id, created_by, kind, status, played_at, attendees_json, files_json, text, keep_audio, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.campaignId,
      input.createdBy,
      input.kind,
      input.status,
      input.playedAt,
      JSON.stringify(input.attendees),
      JSON.stringify(input.files ?? []),
      input.text ?? "",
      input.keepAudio ? 1 : 0,
      now,
      now,
    );
  return getUpload(id)!;
}

export function getUpload(id: string): SessionUpload | null {
  const row = getDatabase().prepare(`SELECT * FROM session_uploads WHERE id = ?`).get(id) as Row | undefined;
  return row ? fromRow(row) : null;
}

export function getCampaignUpload(campaignId: string, id: string): SessionUpload | null {
  const upload = getUpload(id);
  return upload && upload.campaignId === campaignId ? upload : null;
}

export function listUploads(campaignId: string, limit = 50): SessionUpload[] {
  const rows = getDatabase()
    .prepare(`SELECT * FROM session_uploads WHERE campaign_id = ? ORDER BY created_at DESC LIMIT ?`)
    .all(campaignId, limit) as Row[];
  return rows.map(fromRow);
}

// The jobs a server has to run, oldest first: working ones (a restart cut
// them short) before queued ones.
export function pendingUploads(): SessionUpload[] {
  const rows = getDatabase()
    .prepare(
      `SELECT u.* FROM session_uploads u JOIN campaigns c ON c.id = u.campaign_id
        WHERE u.status IN ('working', 'queued') ORDER BY CASE u.status WHEN 'working' THEN 0 ELSE 1 END, u.created_at ASC`,
    )
    .all() as Row[];
  return rows.map(fromRow);
}

export type UploadPatch = Partial<
  Pick<SessionUpload, "status" | "stage" | "doneSeconds" | "totalSeconds" | "stageStartedAt" | "engine" | "error" | "playedAt" | "attendees" | "files" | "speakers" | "keepAudio" | "progress" | "sessionNumber" | "finishedAt">
>;

const COLUMNS: Record<keyof UploadPatch, [string, (value: never) => unknown]> = {
  status: ["status", (value: string) => value],
  stage: ["stage", (value: string) => value],
  doneSeconds: ["done_seconds", (value: number) => value],
  totalSeconds: ["total_seconds", (value: number) => value],
  stageStartedAt: ["stage_started_at", (value: string | null) => value],
  engine: ["engine", (value: string) => value],
  error: ["error", (value: string) => value.slice(0, 600)],
  playedAt: ["played_at", (value: string) => value],
  attendees: ["attendees_json", (value: string[]) => JSON.stringify(value)],
  files: ["files_json", (value: UploadFile[]) => JSON.stringify(value)],
  speakers: ["speakers_json", (value: Record<string, SpeakerChoice>) => JSON.stringify(value)],
  keepAudio: ["keep_audio", (value: boolean) => (value ? 1 : 0)],
  progress: ["progress_json", (value: UploadProgress) => JSON.stringify(value)],
  sessionNumber: ["session_number", (value: number | null) => value],
  finishedAt: ["finished_at", (value: string | null) => value],
};

export function updateUpload(id: string, patch: UploadPatch): SessionUpload | null {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, value] of Object.entries(patch) as Array<[keyof UploadPatch, never]>) {
    if (value === undefined) continue;
    const [column, encode] = COLUMNS[key];
    sets.push(`${column} = ?`);
    values.push(encode(value));
  }
  if (sets.length) {
    getDatabase()
      .prepare(`UPDATE session_uploads SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`)
      .run(...values, nowIso(), id);
  }
  return getUpload(id);
}

export function deleteUploadRow(id: string): void {
  getDatabase().prepare(`DELETE FROM session_uploads WHERE id = ?`).run(id);
}

// How many jobs are waiting ahead of this one on the server.
export function uploadsAhead(upload: SessionUpload): number {
  const row = getDatabase()
    .prepare(`SELECT COUNT(*) AS n FROM session_uploads WHERE status IN ('working', 'queued') AND created_at < ? AND id != ?`)
    .get(upload.createdAt, upload.id) as { n: number };
  return row.n;
}

export function rememberedSpeakers(campaignId: string): Record<string, SpeakerChoice> {
  const rows = getDatabase()
    .prepare(`SELECT name_key, speaker_json FROM session_speaker_names WHERE campaign_id = ?`)
    .all(campaignId) as Array<{ name_key: string; speaker_json: string }>;
  const out: Record<string, SpeakerChoice> = {};
  for (const row of rows) {
    const choice = parse<SpeakerChoice | null>(row.speaker_json, null);
    if (choice) out[row.name_key] = choice;
  }
  return out;
}

export function rememberSpeaker(campaignId: string, trackName: string, choice: SpeakerChoice): void {
  getDatabase()
    .prepare(
      `INSERT INTO session_speaker_names (campaign_id, name_key, speaker_json, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (campaign_id, name_key) DO UPDATE SET speaker_json = excluded.speaker_json, updated_at = excluded.updated_at`,
    )
    .run(campaignId, speakerKey(trackName), JSON.stringify(choice), nowIso());
}
