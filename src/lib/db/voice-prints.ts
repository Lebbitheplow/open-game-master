import { getDatabase, nowIso } from "@/lib/db/core";
import type { SpeakerChoice } from "@/lib/session-upload/upload-logic";

// The voices a one-microphone recording was told apart into
// (src/lib/speaker-separation), and the voice prints a table keeps of its
// people. A print is the numbers a speaker model gives for someone's voice,
// never sound. Each kept print comes from one voice of one upload, so a
// person's print is the blend of every session they were named in; naming
// a voice again moves its print, and forgetting deletes them.

export type VoiceGuess = { choice: SpeakerChoice; likeness: number };

export type UploadVoice = {
  voice: number;
  print: Float32Array;
  seconds: number;
  // Who the table's kept prints say it sounds like, when one is close.
  guess: VoiceGuess | null;
  // Who the GM said it is.
  choice: SpeakerChoice | null;
  hasSample: boolean;
};

function toBlob(print: Float32Array): Buffer {
  return Buffer.from(print.buffer, print.byteOffset, print.byteLength);
}

function fromBlob(blob: Buffer): Float32Array {
  const copy = new Uint8Array(blob.byteLength);
  copy.set(blob);
  return new Float32Array(copy.buffer);
}

function parse<T>(json: string | null): T | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

type VoiceRow = { voice: number; print: Buffer; seconds: number; guess_json: string | null; choice_json: string | null; has_sample: number };

export function storeUploadVoices(uploadId: string, voices: Array<Omit<UploadVoice, "choice" | "hasSample">>, runs: Array<[number, number]>): void {
  const db = getDatabase();
  db.transaction(() => {
    db.prepare(`DELETE FROM session_upload_voices WHERE upload_id = ?`).run(uploadId);
    const insert = db.prepare(`INSERT INTO session_upload_voices (upload_id, voice, print, seconds, guess_json) VALUES (?, ?, ?, ?, ?)`);
    for (const voice of voices) {
      insert.run(uploadId, voice.voice, toBlob(voice.print), voice.seconds, voice.guess ? JSON.stringify(voice.guess) : null);
    }
    db.prepare(
      `INSERT INTO session_upload_timelines (upload_id, runs_json) VALUES (?, ?)
       ON CONFLICT (upload_id) DO UPDATE SET runs_json = excluded.runs_json`,
    ).run(uploadId, JSON.stringify(runs));
  })();
}

export function listUploadVoices(uploadId: string): UploadVoice[] {
  const rows = getDatabase()
    .prepare(`SELECT voice, print, seconds, guess_json, choice_json, has_sample FROM session_upload_voices WHERE upload_id = ? ORDER BY voice`)
    .all(uploadId) as VoiceRow[];
  return rows.map((row) => ({
    voice: row.voice,
    print: fromBlob(row.print),
    seconds: row.seconds,
    guess: parse<VoiceGuess>(row.guess_json),
    choice: parse<SpeakerChoice>(row.choice_json),
    hasSample: row.has_sample === 1,
  }));
}

// Where each voice spoke: runs of [voice index, frames] (index -1 for
// nobody), as the separator laid them out.
export function uploadTimeline(uploadId: string): Array<[number, number]> | null {
  const row = getDatabase().prepare(`SELECT runs_json FROM session_upload_timelines WHERE upload_id = ?`).get(uploadId) as { runs_json: string } | undefined;
  return row ? parse<Array<[number, number]>>(row.runs_json) : null;
}

export function setVoiceChoice(uploadId: string, voice: number, choice: SpeakerChoice | null): boolean {
  return (
    getDatabase()
      .prepare(`UPDATE session_upload_voices SET choice_json = ? WHERE upload_id = ? AND voice = ?`)
      .run(choice ? JSON.stringify(choice) : null, uploadId, voice).changes > 0
  );
}

export function setVoiceSamples(uploadId: string, voices: number[], has: boolean): void {
  const update = getDatabase().prepare(`UPDATE session_upload_voices SET has_sample = ? WHERE upload_id = ? AND voice = ?`);
  for (const voice of voices) update.run(has ? 1 : 0, uploadId, voice);
}

export function forgetUploadSamples(uploadId: string): void {
  getDatabase().prepare(`UPDATE session_upload_voices SET has_sample = 0 WHERE upload_id = ?`).run(uploadId);
}

// Every upload with a voice sample still kept, and when it finished.
export function uploadsWithSamples(): Array<{ uploadId: string; status: string; finishedAt: string | null }> {
  return getDatabase()
    .prepare(
      `SELECT DISTINCT v.upload_id AS uploadId, u.status AS status, u.finished_at AS finishedAt
         FROM session_upload_voices v JOIN session_uploads u ON u.id = v.upload_id WHERE v.has_sample = 1`,
    )
    .all() as Array<{ uploadId: string; status: string; finishedAt: string | null }>;
}

// A kept print belongs to a member of the table, or to the GM's seat of a
// table whose story nobody signed in runs (no member to tie it to).
export type PrintOwner = { owner: string; userId: string | null };

export function printOwner(choice: SpeakerChoice, gmUserId: string | null): PrintOwner | null {
  if (choice.kind === "member") return { owner: `member:${choice.userId}`, userId: choice.userId };
  if (choice.kind === "gm") return gmUserId ? { owner: `member:${gmUserId}`, userId: gmUserId } : { owner: "gm", userId: null };
  return null;
}

// Keeps (or moves, or with no owner drops) the print one voice of one
// upload gave.
export function keepPrint(campaignId: string, uploadId: string, voice: number, owner: PrintOwner | null, print: Float32Array, seconds: number): void {
  const db = getDatabase();
  if (!owner) {
    db.prepare(`DELETE FROM voice_prints WHERE upload_id = ? AND voice = ?`).run(uploadId, voice);
    return;
  }
  db.prepare(
    `INSERT INTO voice_prints (campaign_id, owner, user_id, upload_id, voice, print, seconds, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (upload_id, voice) DO UPDATE SET owner = excluded.owner, user_id = excluded.user_id, print = excluded.print, seconds = excluded.seconds`,
  ).run(campaignId, owner.owner, owner.userId, uploadId, voice, toBlob(print), seconds, nowIso());
}

export type KeptPrint = { owner: string; userId: string | null; print: Float32Array; seconds: number; uploadId: string };

export function listKeptPrints(campaignId: string): KeptPrint[] {
  const rows = getDatabase()
    .prepare(`SELECT owner, user_id, print, seconds, upload_id FROM voice_prints WHERE campaign_id = ? ORDER BY created_at`)
    .all(campaignId) as Array<{ owner: string; user_id: string | null; print: Buffer; seconds: number; upload_id: string }>;
  return rows.map((row) => ({ owner: row.owner, userId: row.user_id, print: fromBlob(row.print), seconds: row.seconds, uploadId: row.upload_id }));
}

// How many sessions taught the table one person's voice.
export function keptPrintCount(campaignId: string, owner: string): number {
  const row = getDatabase().prepare(`SELECT COUNT(*) AS n FROM voice_prints WHERE campaign_id = ? AND owner = ?`).get(campaignId, owner) as { n: number };
  return row.n;
}

export function forgetPrints(campaignId: string, owner: string): number {
  return getDatabase().prepare(`DELETE FROM voice_prints WHERE campaign_id = ? AND owner = ?`).run(campaignId, owner).changes;
}

// A line's voice, as the separator placed it (null: placed by hand).
export function relabelUploadVoice(uploadId: string, voice: number, speaker: { userId: string; label: string }): number {
  return getDatabase()
    .prepare(`UPDATE voice_transcript SET speaker = ?, user_id = ? WHERE upload_id = ? AND voice = ?`)
    .run(speaker.label.slice(0, 80), speaker.userId, uploadId, voice).changes;
}

export function setLineVoices(uploadId: string, lineIds: string[], voice: number | null): void {
  const update = getDatabase().prepare(`UPDATE voice_transcript SET voice = ? WHERE upload_id = ? AND id = ?`);
  for (const id of lineIds) update.run(voice, uploadId, id);
}

// The first few things each voice said, for the GM to tell them apart.
export function voiceQuotes(uploadId: string, perVoice = 2): Map<number, string[]> {
  const rows = getDatabase()
    .prepare(`SELECT voice, text FROM voice_transcript WHERE upload_id = ? AND voice IS NOT NULL ORDER BY started_at ASC, rowid ASC`)
    .all(uploadId) as Array<{ voice: number; text: string }>;
  const out = new Map<number, string[]>();
  for (const row of rows) {
    const list = out.get(row.voice) ?? [];
    // A remark of a few words says more than "yeah".
    if (list.length < perVoice && row.text.split(/\s+/).length >= 4) {
      list.push(row.text.slice(0, 160));
      out.set(row.voice, list);
    }
  }
  return out;
}
