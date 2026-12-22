// Bringing in a session played somewhere else: the rules shared by the
// routes, the background job and the dialog. Pure, so the tests read every
// case and the browser shows the same words the server would.

import { textKey } from "@/lib/language/text-logic";
import type { SttBackend } from "@/lib/stt-logic";

export const UPLOAD_KINDS = ["record", "upload", "paste"] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];

// receiving: pieces still arriving. queued: waiting its turn (one job runs
// at a time on a server). working: being transcribed or written up.
// waiting: written down, and waiting for the GM to say who some voices are.
export type UploadStatus = "receiving" | "queued" | "working" | "waiting" | "done" | "failed" | "cancelled";
export type UploadStage = "" | "reading" | "separating" | "transcribing" | "writing" | "finishing";

// One file of an upload. A zip from a Discord recording bot is unpacked
// into one of these per person; a single recording is one.
export type UploadFile = {
  // As the person named it (inside the zip, for a track).
  name: string;
  // Where it sits under the upload's folder.
  stored: string;
  bytes: number;
  // The name of the speaker the file is, for one-track-per-speaker
  // recordings; "" for a recording of the whole table.
  track: string;
  seconds: number | null;
};

// Who a track's voice is at this table.
export type SpeakerChoice =
  | { kind: "member"; userId: string; label: string }
  | { kind: "gm"; label: string }
  | { kind: "guest"; label: string };

// How much a server takes at once, measured (docs in the PR): an upload is
// kept on disk only until it is transcribed, and a 4-hour session as FLAC
// is about 1 GB, as MP3 about 150 MB. Six hours covers the longest
// sessions; beyond that a table splits the recording.
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024;
export const MAX_RECORDING_SECONDS = 6 * 60 * 60;
// Each piece of an upload, under the route's body budget.
export const UPLOAD_PIECE_BYTES = 8 * 1024 * 1024;
export const MAX_PASTE_CHARS = 400_000;
// A zip holds at most this many tracks (a table of eight and a GM, with
// room for a guest or two).
export const MAX_TRACKS = 16;

export const MINUTE = 60;

// "3 h 40 min", "12 min", "under a minute".
export function durationWords(seconds: number): string {
  const total = Math.max(0, Math.round(seconds / 60));
  if (seconds < 60) return "under a minute";
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (!hours) return `${minutes} min`;
  return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
}

export type ProgressView = {
  status: UploadStatus;
  stage: UploadStage;
  doneSeconds: number;
  totalSeconds: number;
  // When the current stage began and how far it had got then, so the time
  // left is read from this stage's own pace.
  stageStartedAt: string | null;
  stageStartSeconds?: number;
  error: string;
  sessionNumber: number | null;
  // Writing the story: which part of how many.
  part?: number;
  parts?: number;
  // Queued behind other uploads on the server.
  ahead?: number;
  // How many voices a one-microphone recording was told apart into, and
  // how many of them nobody has named yet.
  voiceCount?: number;
  unnamed?: number;
};

// How long is left at this stage's pace, in seconds; null until there is
// pace enough to judge (the first half-minute, or the first 1% of sound).
export function secondsLeft(view: ProgressView, now: number): number | null {
  if (!view.stageStartedAt || view.totalSeconds <= 0) return null;
  const elapsed = (now - Date.parse(view.stageStartedAt)) / 1000;
  const done = view.doneSeconds - (view.stageStartSeconds ?? 0);
  if (elapsed < 30 || done <= view.totalSeconds * 0.01) return null;
  const rate = done / elapsed;
  return rate > 0 ? Math.max(0, (view.totalSeconds - view.doneSeconds) / rate) : null;
}

type T = (key: string, vars?: Record<string, string | number>) => string;
const plain: T = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? ""));

// The progress line, in plain words: what is happening, how far along,
// and about how long is left.
export function progressWords(view: ProgressView, now: number, t: T = plain): string {
  switch (view.status) {
    case "receiving":
      return t("Waiting for the recording to finish uploading.");
    case "queued":
      return view.ahead
        ? t("Waiting its turn: the server transcribes one session at a time, and {count} are ahead of it.", { count: view.ahead })
        : t("Starting soon.");
    case "done":
      return view.sessionNumber ? t("Session {n} is in the story.", { n: view.sessionNumber }) : t("Done.");
    case "failed":
      return view.error || t("This one could not be finished.");
    case "cancelled":
      return t("Cancelled.");
    case "waiting":
      return view.unnamed === 1
        ? t("Written down. Say who one voice is and the story gets written.")
        : t("Written down. Say who {count} voices are and the story gets written.", { count: view.unnamed ?? 0 });
  }
  if (view.stage === "reading") {
    return t("Reading the recording.");
  }
  if (view.stage === "separating") {
    return view.totalSeconds > 0
      ? t("Telling the voices apart: {done} of {total}.", { done: durationWords(Math.min(view.doneSeconds, view.totalSeconds)), total: durationWords(view.totalSeconds) })
      : t("Telling the voices apart.");
  }
  if (view.stage === "writing") {
    return view.part && view.parts
      ? t("Writing the story: part {part} of {parts}.", { part: view.part, parts: view.parts })
      : t("Writing the story.");
  }
  if (view.stage === "finishing") {
    return t("Adding it to the campaign.");
  }
  const total = view.totalSeconds;
  if (total <= 0) {
    return t("Transcribing.");
  }
  const left = secondsLeft(view, now);
  const done = durationWords(Math.min(view.doneSeconds, total));
  const of = durationWords(total);
  return left === null
    ? t("Transcribing: {done} of {total}.", { done, total: of })
    : t("Transcribing: {done} of {total}, about {left} left.", { done, total: of, left: durationWords(left) });
}

// 0 to 1 for the bar: transcription is most of the work, the writing and
// the rest share the last tenth.
export function progressFraction(view: ProgressView): number {
  if (view.status === "done") return 1;
  if (view.status === "waiting") return 0.9;
  if (view.status !== "working") return 0;
  // Telling voices apart takes a few minutes an hour: the first tenth.
  if (view.stage === "separating") {
    return view.totalSeconds > 0 ? Math.min(0.1, (0.1 * view.doneSeconds) / view.totalSeconds) : 0.02;
  }
  if (view.stage === "transcribing" || view.stage === "reading") {
    const from = view.voiceCount ? 0.1 : 0;
    return view.totalSeconds > 0 ? Math.min(0.9, from + ((0.9 - from) * view.doneSeconds) / view.totalSeconds) : 0.02;
  }
  if (view.stage === "writing") {
    return 0.9 + (view.parts ? (0.08 * (view.part ?? 0)) / view.parts : 0);
  }
  return 0.98;
}

// A track's file name as the speaker it is. Discord recording bots name
// each track after its person: "1-alice.flac", "2-Bob_1234.ogg" (the old
// four-digit tag), "craig-3-Carol#0042.aac". Other recorders use the name
// alone.
export function speakerFromTrackName(fileName: string): string {
  let name = fileName.split(/[\\/]/).pop() ?? fileName;
  name = name.replace(/\.[a-z0-9]{2,5}$/i, "");
  name = name.replace(/^craig[-_ ]/i, "");
  name = name.replace(/^\d{1,3}[-_ ]+/, "");
  name = name.replace(/(?:#|_)\d{4}$/, "");
  name = name.replace(/[_]+/g, " ").trim();
  return name || fileName;
}

// The key a remembered speaker is kept under: the whole name, in any
// language's case and spacing (textKey), so "ALICE" and "alice" are one person.
export function speakerKey(name: string): string {
  return textKey(name).slice(0, 80);
}

export type SpeakerCandidate = { userId: string; names: string[]; label: string };

// Who a track is: what this table was told before, else a member whose
// account or character carries that name, else nobody yet (the GM is
// asked, and until then the track's own name stands).
export function guessSpeaker(
  trackName: string,
  remembered: Record<string, SpeakerChoice>,
  candidates: SpeakerCandidate[],
): SpeakerChoice | null {
  const key = speakerKey(trackName);
  if (remembered[key]) return remembered[key];
  const exact = candidates.filter((candidate) => candidate.names.some((name) => speakerKey(name) === key));
  if (exact.length === 1) {
    return { kind: "member", userId: exact[0].userId, label: exact[0].label };
  }
  return null;
}

// The name a line shows for a speaker.
export function speakerLabel(choice: SpeakerChoice | null, trackName: string): { userId: string; label: string } {
  if (!choice) return { userId: "", label: trackName || "Speaker" };
  return { userId: choice.kind === "member" ? choice.userId : "", label: choice.label };
}

// A pasted transcript or a GM's own notes, read into lines. A line that
// starts "Name:" is that person's (a timestamp before it, "[01:02:03]" or
// "12:34", is kept as its time); notes without names stay one paragraph a
// line, and are the GM's own words.
export type PastedLine = { speaker: string; text: string; offsetSeconds: number | null };
export type PastedText = { kind: "transcript" | "notes"; lines: PastedLine[] };

const TIME = /^\[?\(?(\d{1,2}:)?(\d{1,2}):(\d{2})(?:[.,]\d+)?\]?\)?\s*/;
const SPEAKER = /^([\p{L}\p{N}][\p{L}\p{N} .'’_-]{0,38}?)\s*:\s+(.+)$/u;

function timeOf(match: RegExpMatchArray): number {
  const hours = match[1] ? Number(match[1].slice(0, -1)) : 0;
  return hours * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

export function parsePastedText(raw: string): PastedText {
  const text = raw.replace(/\r\n?/g, "\n").slice(0, MAX_PASTE_CHARS);
  const rows = text.split("\n").map((row) => row.trim()).filter(Boolean);
  const parsed = rows.map((row) => {
    const time = row.match(TIME);
    const rest = time ? row.slice(time[0].length) : row;
    const speaker = rest.match(SPEAKER);
    // "Note: ..." or "TODO: ..." in a GM's notes is not a person speaking;
    // a speaker's name is short and not a common heading word.
    const named = speaker && !/^(note|notes|todo|session|chapter|scene|summary|recap|location|loot|npcs?|quest)$/i.test(speaker[1]);
    return {
      speaker: named ? speaker![1].trim() : "",
      text: (named ? speaker![2] : rest).trim(),
      offsetSeconds: time ? timeOf(time) : null,
    };
  });
  const named = parsed.filter((line) => line.speaker).length;
  if (rows.length >= 3 && named >= rows.length * 0.5) {
    // A line with no name inside a transcript continues the one before.
    const lines: PastedLine[] = [];
    for (const line of parsed) {
      const last = lines[lines.length - 1];
      if (!line.speaker && last) {
        last.text = `${last.text} ${line.text}`;
        continue;
      }
      lines.push({ ...line, speaker: line.speaker || "Speaker" });
    }
    return { kind: "transcript", lines };
  }
  // Notes: paragraphs, as written. One with no letter or digit in it (a
  // rule of dashes between scenes, a stray "...") is not a paragraph: alone,
  // it became a session whose whole story read "---".
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s*\n\s*/g, " ").trim())
    .filter((paragraph) => /[\p{L}\p{N}]/u.test(paragraph));
  return { kind: "notes", lines: paragraphs.map((paragraph) => ({ speaker: "", text: paragraph, offsetSeconds: null })) };
}

// A stretch of the session for one story beat: the lines said in it, and
// where it sits in the session. `untimed` marks a stretch cut by words from
// text pasted without times (chunkByWords): its from and to count lines,
// not seconds, so nothing may print them as a time of the session.
export type StoryChunk = { fromSeconds: number; toSeconds: number; untimed?: true; lines: Array<{ speaker: string; text: string; atSeconds: number }> };

// Lines into 15-minute stretches, each written up as one beat. A stretch
// with almost nothing said joins the next, so a long silence (a break, a
// fight resolved on a battle map) never becomes a beat of its own.
export function chunkByTime(
  lines: Array<{ speaker: string; text: string; atSeconds: number }>,
  minutes = 15,
  minWords = 40,
): StoryChunk[] {
  const sorted = [...lines].sort((a, b) => a.atSeconds - b.atSeconds);
  const width = minutes * MINUTE;
  const chunks: StoryChunk[] = [];
  let current: StoryChunk | null = null;
  for (const line of sorted) {
    const window = Math.floor(line.atSeconds / width);
    // The stretch's last window, which may be past its first when a quiet
    // stretch took in the next one.
    if (!current || (Math.floor((current.toSeconds - 1) / width) !== window && wordCount(current) >= minWords)) {
      current = { fromSeconds: window * width, toSeconds: (window + 1) * width, lines: [] };
      chunks.push(current);
    }
    current.toSeconds = Math.max(current.toSeconds, (window + 1) * width);
    current.lines.push(line);
  }
  // The last stretch ends where the talk did.
  const last = chunks[chunks.length - 1];
  if (last) last.toSeconds = Math.min(last.toSeconds, Math.ceil(sorted[sorted.length - 1].atSeconds) + 1);
  return chunks;
}

function wordCount(chunk: StoryChunk): number {
  return chunk.lines.reduce((sum, line) => sum + line.text.split(/\s+/).filter(Boolean).length, 0);
}

// The same for a transcript pasted without times: about 15 minutes of
// talk is about 2,000 words.
export function chunkByWords(lines: Array<{ speaker: string; text: string }>, words = 2000): StoryChunk[] {
  const chunks: StoryChunk[] = [];
  let current: StoryChunk | null = null;
  let count = 0;
  lines.forEach((line, index) => {
    if (!current || count >= words) {
      current = { fromSeconds: index, toSeconds: index, untimed: true, lines: [] };
      chunks.push(current);
      count = 0;
    }
    current.lines.push({ ...line, atSeconds: index });
    current.toSeconds = index;
    count += line.text.split(/\s+/).filter(Boolean).length;
  });
  return chunks;
}

// "0:15 to 0:30" within the session.
export function clockWords(seconds: number): string {
  const total = Math.max(0, Math.round(seconds / 60));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

// What the drafter reads for one stretch: speaker-labelled lines, the
// oldest dropped first past the budget (the end of a stretch is where it
// lands).
export function chunkSource(chunk: StoryChunk, budget = 8000): string {
  const rows = chunk.lines.map((line) => `${line.speaker}: ${line.text}`);
  let text = rows.join("\n");
  while (text.length > budget && rows.length > 1) {
    rows.shift();
    text = rows.join("\n");
  }
  return text.slice(-budget);
}

export const RECORDING_DRAFT_SYSTEM =
  "You are the scribe for a tabletop roleplaying session that was played aloud and recorded. You are given what was said during one stretch of the session, line by line, with who said it. Write that stretch up as 2 to 5 past-tense sentences the table would recognise as the story: what the characters did, who they met, what they found out, how any fight went, and what changed. Tell the story, not the table talk: leave out rules chatter, dice talk, jokes and anything said out of character unless it changed the story. Use the characters' names where the lines give them. Use only what the lines support; never invent a name, a place, a motive or an outcome. If nothing in the stretch moved the story, answer with the single word NOTHING. Output only the summary, with no heading and no quotes.";

// A beat with no model to write it: the stretch's own lines, said by whom,
// cut to fit. Plainer than a summary, but the story is in the chronicle
// and the transcript is whole beside it. It opens with when in the session
// it was said, unless the text came with no times: notes and a transcript
// pasted without them read "(0:00 to 0:00)" before every beat, in the
// chronicle and again as the recap's "Where we left off".
export function plainBeat(chunk: StoryChunk, maxChars = 1800): string {
  const header = chunk.untimed ? "" : `(${clockWords(chunk.fromSeconds)} to ${clockWords(chunk.toSeconds)}) `;
  const parts: string[] = [];
  let length = header.length;
  for (const line of chunk.lines) {
    const part = line.speaker ? `${line.speaker}: "${line.text}"` : line.text;
    if (length + part.length + 1 > maxChars) {
      parts.push("…");
      break;
    }
    parts.push(part);
    length += part.length + 1;
  }
  return header + parts.join(" ");
}

// A model's answer that says the stretch held no story.
export function nothingHappened(draft: string): boolean {
  return /^\W*nothing\W*$/i.test(draft.trim());
}

// Whisper writes these into silence and noise; a short stretch that comes
// back as one of them is dropped rather than put in someone's mouth.
const HALLUCINATIONS = [
  /^(thank you|thanks)( (so much|very much))?( for watching| for listening)?[.!]*$/i,
  /^(please )?(like and )?subscribe[.!]*$/i,
  /^(you|bye|okay|so)[.!]*$/i,
  /^\[.*\]$/,
  /^\(.*\)$/,
  /^[.!?,…\s-]*$/,
  /^(subtitles|captions) by/i,
];

export function isLikelyHallucination(text: string, seconds: number): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  return seconds < 6 && HALLUCINATIONS.some((pattern) => pattern.test(trimmed));
}

// Which kind of recording a set of files is: one recording of the table,
// or one track per person (a zip from a Discord recording bot).
export function isPerSpeaker(files: UploadFile[]): boolean {
  return files.length > 1 || files.some((file) => file.track !== "");
}

// A running recording's clock: "1:12:05".
export function timerWords(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

// Who hears a session brought in afterwards. Dictation's own pick
// (pickSttBackend) counts the built-in engine only when its small model is
// there, but Admin > Speech offers the larger session model on its own, and
// a server with only that one installed still has ears for sessions. Free
// and on this machine, it goes before a paid OpenAI key, as the built-in
// engine does for dictation; a Whisper service the admin named still wins.
export function sessionBackend(dictation: SttBackend, sessionModelInstalled: boolean): SttBackend {
  if (sessionModelInstalled && (dictation === "none" || dictation === "openai")) return "builtin";
  return dictation;
}
