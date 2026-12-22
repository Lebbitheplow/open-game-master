// The background job that turns a session brought in from elsewhere into
// a transcript and a story. One runs at a time on a server, oldest first:
// transcription is the heaviest work a host does, and two at once would
// only make both slower. Every step is stored as it lands (each stretch's
// lines, each beat written), so a restart carries on where it stopped and
// cancelling keeps nothing half-done in the story.
//
//   reading       unpack a zip of tracks, read each recording's length
//   separating    one-microphone recordings: tell the voices apart first
//                 (separation.ts), so each line is one voice and the GM can
//                 name them while the transcription runs
//   transcribing  decode, find speech, write it down (lines stored as they come)
//   (waiting)     voices nobody has named yet: the GM is asked, the queue
//                 moves on to other uploads, and naming them carries on
//   writing       draft a story beat for each 15 minutes, with the table's
//                 utility model; with none, the stretch's own lines
//   finishing     start the session, store its beats, end it (commit.ts)

import { getCampaignById, type Campaign } from "@/lib/db/campaigns";
import { notifyUsers } from "@/lib/db/notifications";
import { getUserById } from "@/lib/db/users";
import { deleteUploadLines, insertUploadLines, listUploadLines, setUploadSessionNumber } from "@/lib/db/voice-transcript";
import { getUpload, pendingUploads, updateUpload, type SessionUpload, type UploadPatch } from "@/lib/db/session-uploads";
import { trackUtilityCall } from "@/lib/dm/call-tracker";
import { requestUtilityMessage } from "@/lib/dm/model";
import { withLanguage } from "@/lib/dm/table-language-logic";
import { publishEphemeral } from "@/lib/events";
import { arcTextTimeoutMs } from "@/lib/model-client";
import { stripReasoningArtifacts } from "@/lib/story-prompt";
import { whisperLanguageCode } from "@/lib/stt-logic";
import { runInUsageScope } from "@/lib/usage/scope";
import { normalizeBeatBody, BEAT_MAX_CHARS } from "@/lib/dm/beat-logic";
import { addPlayedSession } from "./commit.ts";
import { decodeRecording, DecodeError, probeRecording, type RecordingInfo } from "./decode.ts";
import { canFindVoices, findVoices, learnFromGuesses, sweepVoiceSamples, voiceLabels, voicesToName } from "@/lib/speaker-separation/voices";
import { splitByVoice } from "@/lib/speaker-separation/voices-logic";
import { nameSpeakers, trackSpeakers } from "./service.ts";
import { deleteUploadFiles, isZipFile, storedPath, unpackTracks } from "./storage.ts";
import { SpeechSegmenter, type SpeechSegment } from "./speech-segments-logic.ts";
import { TARGET_RATE } from "./resample-logic.ts";
import { EngineError, sessionEngine, type SessionEngine } from "./transcribe.ts";
import {
  chunkByTime,
  chunkByWords,
  chunkSource,
  isLikelyHallucination,
  isPerSpeaker,
  MAX_RECORDING_SECONDS,
  nothingHappened,
  parsePastedText,
  plainBeat,
  RECORDING_DRAFT_SYSTEM,
  speakerKey,
  speakerLabel,
  type StoryChunk,
  type UploadFile,
} from "./upload-logic.ts";
import { ZipError } from "./zip-logic.ts";

class Cancelled extends Error {}
// The story waits for the GM to say who some voices are.
class Waiting extends Error {}

type Runner = { running: boolean; again: boolean; current: string | null; abort: AbortController | null };

declare global {
  var __odmUploadRunner: Runner | undefined;
}

function runner(): Runner {
  return (globalThis.__odmUploadRunner ??= { running: false, again: false, current: null, abort: null });
}

// Starts the queue if it is idle; a running queue looks again when done.
// Called when an upload is ready and when the server starts (restart-recovery).
export function kickUploadJobs(): void {
  const state = runner();
  if (state.running) {
    state.again = true;
    return;
  }
  state.running = true;
  void (async () => {
    try {
      do {
        state.again = false;
        for (let next = pendingUploads()[0]; next; next = pendingUploads()[0]) {
          await runUpload(next.id);
        }
      } while (state.again);
    } finally {
      state.running = false;
    }
  })();
}

// After a restart: the jobs that were running or waiting go on. Returns
// how many.
export function resumeSessionUploads(): number {
  // Voice samples past their thirty days, or of stopped uploads, go now.
  void sweepVoiceSamples().catch((error: unknown) => console.error("[session-upload] voice sample sweep failed", error));
  const pending = pendingUploads().length;
  if (pending) kickUploadJobs();
  return pending;
}

// Stops the upload's job if it is the one running; a queued one simply
// never starts (its status says cancelled).
export function stopUploadJob(uploadId: string): void {
  const state = runner();
  if (state.current === uploadId) {
    state.abort?.abort();
  }
}

export function uploadJobRunning(uploadId: string): boolean {
  return runner().current === uploadId;
}

function save(upload: SessionUpload, patch: UploadPatch): SessionUpload {
  const next = updateUpload(upload.id, patch) ?? upload;
  publishEphemeral(upload.campaignId, "session_upload", { id: upload.id, status: next.status, stage: next.stage });
  return next;
}

function checkCancelled(uploadId: string, signal: AbortSignal) {
  if (signal.aborted || getUpload(uploadId)?.status === "cancelled") {
    throw new Cancelled();
  }
}

async function runUpload(uploadId: string): Promise<void> {
  const state = runner();
  const upload = getUpload(uploadId);
  if (!upload || (upload.status !== "queued" && upload.status !== "working")) return;
  const campaign = getCampaignById(upload.campaignId);
  if (!campaign) return;
  const controller = new AbortController();
  state.current = uploadId;
  state.abort = controller;
  try {
    await runInUsageScope({ campaignId: campaign.id, userId: upload.createdBy }, () => process(upload, campaign, controller.signal));
  } catch (error) {
    if (error instanceof Cancelled || controller.signal.aborted || getUpload(uploadId)?.status === "cancelled") {
      await cleanUp(uploadId, { keepAudio: false });
      return;
    }
    if (error instanceof Waiting) return;
    const message =
      error instanceof DecodeError || error instanceof EngineError || error instanceof ZipError
        ? error.message
        : "Something went wrong while bringing this session in. Try again, and if it fails again, an admin can read the server's log.";
    if (!(error instanceof DecodeError || error instanceof EngineError || error instanceof ZipError)) {
      console.error("[session-upload] job failed", error);
    }
    const failed = save(getUpload(uploadId) ?? upload, { status: "failed", error: message, finishedAt: new Date().toISOString() });
    notifyUsers([failed.createdBy], {
      campaignId: failed.campaignId,
      kind: "session_upload_failed",
      body: `${campaign.title}: the session from ${dayWords(failed.playedAt)} could not be brought in. ${message}`,
    });
  } finally {
    state.current = null;
    state.abort = null;
  }
}

// What a cancelled job leaves: nothing in the story, no lines, no audio.
async function cleanUp(uploadId: string, options: { keepAudio: boolean }) {
  const upload = getUpload(uploadId);
  // Deleted while it ran: a stretch may have landed after the route swept.
  if (!upload) {
    deleteUploadLines(uploadId);
    await deleteUploadFiles(uploadId);
    return;
  }
  if (upload.sessionNumber !== null) return;
  deleteUploadLines(uploadId);
  if (!options.keepAudio) await deleteUploadFiles(uploadId);
}

function dayWords(iso: string): string {
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString("en", { month: "short", day: "numeric" }) : "an earlier day";
}

async function process(start: SessionUpload, campaign: Campaign, signal: AbortSignal): Promise<void> {
  let upload = save(start, { status: "working", error: "" });
  const language = whisperLanguageCode(campaign.gameSettings.tableLanguage);
  if (upload.kind === "paste") {
    // Nothing to hear: straight to writing the story.
    upload = save(storePastedLines(upload), { stage: "writing", stageStartedAt: new Date().toISOString() });
  } else if (!upload.progress.beats) {
    if (!upload.progress.heard) upload = await transcribe(upload, campaign, language, signal);
    upload = waitForNames(upload, campaign);
  }
  checkCancelled(upload.id, signal);
  const beats = await writeStory(upload, campaign, signal);
  checkCancelled(upload.id, signal);
  // From here the session goes into the story; a cancel no longer applies.
  upload = save(upload, { stage: "finishing", stageStartedAt: new Date().toISOString() });
  const by = getUserById(upload.createdBy);
  const playedAt = Date.parse(upload.playedAt);
  const lines = listUploadLines(upload.id);
  const spoken = lines.length ? (Date.parse(lines[lines.length - 1].endedAt ?? lines[lines.length - 1].startedAt) - playedAt) : 0;
  const length = Math.max(upload.totalSeconds * 1000, spoken, 60_000);
  const number = await addPlayedSession(
    campaign.id,
    { id: upload.createdBy, username: by?.username ?? "The GM" },
    { playedAt, endedAt: playedAt + length, beats, uploadId: upload.id, attendees: upload.attendees },
    upload.progress.commit,
    (commit) => {
      upload = updateUpload(upload.id, { progress: { ...upload.progress, commit } }) ?? upload;
    },
  );
  setUploadSessionNumber(upload.id, number);
  // Its lines join Story > Transcript under that session now.
  publishEphemeral(campaign.id, "transcript_updated", { at: Date.now() });
  if (!upload.keepAudio) await deleteUploadFiles(upload.id);
  upload = save(upload, { status: "done", stage: "", sessionNumber: number, finishedAt: new Date().toISOString() });
  notifyUsers([upload.createdBy], {
    campaignId: campaign.id,
    kind: "session_upload_done",
    body: `${campaign.title}: session ${number}, played ${dayWords(upload.playedAt)}, is in the story. Its transcript and the story written from it are on the table.`,
  });
}

function storePastedLines(upload: SessionUpload): SessionUpload {
  if (listUploadLines(upload.id).length) return upload;
  const pasted = parsePastedText(upload.text);
  if (pasted.kind !== "transcript") return upload;
  const playedAt = Date.parse(upload.playedAt);
  const campaign = getCampaignById(upload.campaignId);
  const names = [...new Set(pasted.lines.map((line) => line.speaker))];
  const known = campaign ? nameSpeakers(campaign, names, upload.speakers) : {};
  insertUploadLines(
    upload.campaignId,
    upload.id,
    pasted.lines.map((line, index) => {
      const offset = line.offsetSeconds ?? index * 10;
      const who = speakerLabel(known[line.speaker] ?? null, line.speaker);
      return {
        userId: who.userId,
        speaker: who.label,
        track: line.speaker,
        text: line.text,
        startedAt: new Date(playedAt + offset * 1000).toISOString(),
        endedAt: null,
      };
    }),
  );
  return upload;
}

async function transcribe(start: SessionUpload, campaign: Campaign, language: string | null, signal: AbortSignal): Promise<SessionUpload> {
  let upload = save(start, { stage: "reading", stageStartedAt: new Date().toISOString() });
  // A zip of tracks is unpacked once; its tracks then stand as the files.
  if (upload.files.length === 1 && upload.files[0].track === "" && (await isZipFile(upload.id, upload.files[0].stored))) {
    upload = save(upload, { files: await unpackTracks(upload.id, upload.files[0].stored) });
  }
  const infos: RecordingInfo[] = [];
  const files: UploadFile[] = [];
  for (const file of upload.files) {
    const info = await probeRecording(storedPath(upload.id, file.stored), upload.kind === "record" ? "pcm16k" : undefined);
    if (!info) {
      throw new DecodeError(`${file.name} is not a recording this server can read. Send an MP3, M4A, WAV, OGG, OPUS, WEBM or FLAC file.`);
    }
    infos.push(info);
    files.push({ ...file, seconds: info.seconds });
  }
  const longest = Math.max(0, ...files.map((file) => file.seconds ?? 0));
  if (longest > MAX_RECORDING_SECONDS + 60) {
    throw new DecodeError("That recording is longer than 6 hours. Split it into parts and bring each in as its own session.");
  }
  const engine = await sessionEngine();
  if (!engine) {
    throw new EngineError("This server cannot turn speech into text yet. An admin can install the built-in engine under Admin > Speech, then try again.", true);
  }
  const total = files.reduce((sum, file) => sum + (file.seconds ?? 0), 0);
  const tracks = upload.progress.tracks ?? {};
  const done = () => Object.values(tracks).reduce((sum, seconds) => sum + seconds, 0);
  upload = save(upload, {
    files,
    stage: "transcribing",
    engine: engine.label,
    totalSeconds: total,
    doneSeconds: done(),
    stageStartedAt: new Date().toISOString(),
    progress: { ...upload.progress, tracks, stageStartSeconds: done() },
  });
  const perSpeaker = isPerSpeaker(files);
  if (perSpeaker) {
    // Tracks named before (or after someone at the table) are labelled from
    // the start; the GM can change any of them while this runs.
    const guesses = trackSpeakers(campaign, upload);
    const speakers = { ...upload.speakers };
    for (const [track, choice] of Object.entries(guesses)) {
      if (choice && !speakers[speakerKey(track)]) speakers[speakerKey(track)] = choice;
    }
    upload = save(upload, { speakers });
  }
  // One microphone heard the whole table: tell the voices apart before a
  // word is written down (separation.ts). Kept once found, so a restart
  // goes straight back to transcribing.
  let voices: Int16Array | null = null;
  if (!perSpeaker && files.length === 1 && (await canFindVoices(upload.id))) {
    const transcribed = upload;
    upload = save(upload, { stage: "separating", doneSeconds: 0, stageStartedAt: new Date().toISOString(), progress: { ...upload.progress, stageStartSeconds: 0 } });
    let last = 0;
    voices = await findVoices(campaign, upload, storedPath(upload.id, files[0].stored), infos[0], signal, (seconds) => {
      // A save every half-minute of sound heard is plenty for the line.
      if (seconds - last < 30) return;
      last = seconds;
      upload = save(upload, { doneSeconds: Math.min(seconds, total || seconds) });
    });
    checkCancelled(upload.id, signal);
    upload = save(upload, {
      stage: "transcribing",
      doneSeconds: transcribed.doneSeconds,
      stageStartedAt: new Date().toISOString(),
      progress: { ...upload.progress, stageStartSeconds: transcribed.doneSeconds },
    });
  }
  for (const [index, file] of files.entries()) {
    upload = await transcribeFile(upload, campaign, engine, file, infos[index], perSpeaker, language, signal, voices);
  }
  // The transcript is stored: the audio goes, unless the GM keeps it.
  upload = save(upload, { progress: { ...upload.progress, heard: true } });
  if (!upload.keepAudio) await deleteUploadFiles(upload.id);
  return upload;
}

// Voices nobody has named and no kept print recognises hold the story
// back: the GM is asked once (the bell, and the upload's own screen), and
// the queue moves on meanwhile. Naming the last of them, or choosing to go
// on without, puts the upload back in the queue.
function waitForNames(start: SessionUpload, campaign: Campaign): SessionUpload {
  const unnamed = voicesToName(start.id);
  if (!unnamed.length || start.progress.skipNames) {
    learnFromGuesses(campaign, start.id);
    return start;
  }
  const upload = save(start, { status: "waiting", stage: "", stageStartedAt: new Date().toISOString() });
  if (!start.progress.askedNames) {
    updateUpload(upload.id, { progress: { ...upload.progress, askedNames: true } });
    notifyUsers([upload.createdBy], {
      campaignId: campaign.id,
      kind: "session_upload_voices",
      body: `${campaign.title}: the session from ${dayWords(upload.playedAt)} is written down. Say who ${unnamed.length === 1 ? "one voice is" : `${unnamed.length} voices are`} and its story gets written.`,
    });
  }
  throw new Waiting();
}

async function transcribeFile(
  start: SessionUpload,
  campaign: Campaign,
  engine: SessionEngine,
  file: UploadFile,
  info: RecordingInfo,
  perSpeaker: boolean,
  language: string | null,
  signal: AbortSignal,
  voices: Int16Array | null = null,
): Promise<SessionUpload> {
  let upload = start;
  const tracks = { ...(upload.progress.tracks ?? {}) };
  const skipUntil = tracks[file.stored] ?? 0;
  const playedAt = Date.parse(upload.playedAt);
  // Read again for each stretch: the GM may name a track while it runs.
  const who = () => {
    const speakers = getUpload(upload.id)?.speakers ?? upload.speakers;
    return speakerLabel(perSpeaker ? speakers[speakerKey(file.track)] ?? null : null, perSpeaker ? file.track : "Speaker");
  };
  const segmenter = new SpeechSegmenter();
  let estimate = file.seconds ?? 0;
  let pending: SpeechSegment[] = [];
  let heard = skipUntil;

  const flush = async (stretches: SpeechSegment[], reachedSeconds: number) => {
    // With the voices told apart, a stretch is cut where the talker
    // changes, so each line is one voice.
    const pieces = voices ? stretches.flatMap((segment) => byVoice(segment, voices)) : stretches.map((segment) => ({ ...segment, voice: 0 }));
    const texts = await Promise.all(pieces.map((segment) => withRetries(() => engine.transcribe(segment.samples, language), signal)));
    const speaker = who();
    const named = voices ? voiceLabels(upload.id) : null;
    const lines = pieces.flatMap((segment, index) => {
      const seconds = segment.samples.length / TARGET_RATE;
      const text = texts[index].replace(/\s+/g, " ").trim();
      if (isLikelyHallucination(text, seconds)) return [];
      const from = segment.start / TARGET_RATE;
      const label = (segment.voice && named?.get(segment.voice)) || speaker;
      return [{
        userId: label.userId,
        speaker: label.label,
        track: perSpeaker ? file.track : "",
        text,
        voice: segment.voice || null,
        startedAt: new Date(playedAt + from * 1000).toISOString(),
        endedAt: new Date(playedAt + (from + seconds) * 1000).toISOString(),
      }];
    });
    if (lines.length) insertUploadLines(campaign.id, upload.id, lines);
    tracks[file.stored] = Math.max(tracks[file.stored] ?? 0, reachedSeconds);
    const done = Object.values(tracks).reduce((sum, seconds) => sum + seconds, 0);
    const files = upload.files.map((entry) => (entry.stored === file.stored && !entry.seconds ? { ...entry, seconds: Math.round(estimate) } : entry));
    const total = files.reduce((sum, entry) => sum + (entry.seconds ?? (entry.stored === file.stored ? estimate : 0)), 0);
    upload = save(upload, { doneSeconds: done, totalSeconds: Math.max(total, done), progress: { ...upload.progress, tracks } });
  };

  for await (const block of decodeRecording(storedPath(upload.id, file.stored), info, { signal, onLength: (seconds) => (estimate = seconds) })) {
    checkCancelled(upload.id, signal);
    for (const segment of segmenter.push(block)) {
      const end = (segment.start + segment.samples.length) / TARGET_RATE;
      // A format that does not say its length up front is held to the limit here.
      if (end > MAX_RECORDING_SECONDS + 60) {
        throw new DecodeError("That recording is longer than 6 hours. Split it into parts and bring each in as its own session.");
      }
      if (end <= skipUntil) continue;
      pending.push(segment);
      heard = end;
      if (pending.length >= engine.concurrency) {
        await flush(pending, heard);
        pending = [];
      }
    }
  }
  for (const segment of segmenter.flush()) {
    const end = (segment.start + segment.samples.length) / TARGET_RATE;
    if (end > skipUntil) pending.push(segment);
    heard = Math.max(heard, end);
  }
  if (pending.length) await flush(pending, heard);
  // The whole file is heard: its length is now known exactly.
  tracks[file.stored] = Math.max(tracks[file.stored] ?? 0, estimate, heard);
  const files = upload.files.map((entry) => (entry.stored === file.stored ? { ...entry, seconds: Math.round(Math.max(estimate, heard)) } : entry));
  const total = files.reduce((sum, entry) => sum + (entry.seconds ?? 0), 0);
  const done = Object.values(tracks).reduce((sum, seconds) => sum + seconds, 0);
  return save(upload, { files, totalSeconds: Math.max(total, done), doneSeconds: done, progress: { ...upload.progress, tracks } });
}

// One stretch as the pieces each voice said in it. A piece shorter than a
// second and a bit stays with its neighbour (speakerCuts says why).
function byVoice(segment: SpeechSegment, voices: Int16Array): Array<SpeechSegment & { voice: number }> {
  const from = segment.start / TARGET_RATE;
  const to = (segment.start + segment.samples.length) / TARGET_RATE;
  return splitByVoice(voices, from, to).map((piece) => {
    const a = Math.max(0, Math.round((piece.from - from) * TARGET_RATE));
    const b = Math.min(segment.samples.length, Math.round((piece.to - from) * TARGET_RATE));
    return { start: segment.start + a, samples: segment.samples.subarray(a, b), voice: piece.voice };
  });
}

// A stretch that fails is tried again twice, a little later each time; a
// refusal that will not change (no key, no engine) fails the job at once.
async function withRetries<T>(work: () => Promise<T>, signal: AbortSignal): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (signal.aborted) throw new Cancelled();
    try {
      return await work();
    } catch (error) {
      last = error;
      if (error instanceof EngineError && error.final) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2_000 * (attempt + 1)));
    }
  }
  throw last instanceof Error ? last : new EngineError("The speech engine could not transcribe part of the recording.");
}

// The stretches of the session to write up, from its stored lines.
function storyChunks(upload: SessionUpload): StoryChunk[] {
  const playedAt = Date.parse(upload.playedAt);
  const lines = listUploadLines(upload.id);
  if (upload.kind === "paste" && lines.every((line, index) => Date.parse(line.startedAt) - playedAt === index * 10_000)) {
    return chunkByWords(lines.map((line) => ({ speaker: line.speaker, text: line.text })));
  }
  return chunkByTime(lines.map((line) => ({ speaker: line.speaker, text: line.text, atSeconds: (Date.parse(line.startedAt) - playedAt) / 1000 })));
}

// A GM's own notes go in as written, a paragraph group per beat.
function notesBeats(text: string): string[] {
  const pasted = parsePastedText(text);
  const beats: string[] = [];
  let current = "";
  for (const line of pasted.lines) {
    if (current && current.length + line.text.length + 2 > BEAT_MAX_CHARS) {
      beats.push(current);
      current = "";
    }
    current = current ? `${current}\n\n${line.text}` : line.text;
  }
  if (current) beats.push(current);
  return beats.map((beat) => beat.slice(0, BEAT_MAX_CHARS));
}

async function writeStory(start: SessionUpload, campaign: Campaign, signal: AbortSignal): Promise<string[]> {
  let upload = start;
  if (upload.kind === "paste" && parsePastedText(upload.text).kind === "notes") {
    return notesBeats(upload.text);
  }
  const chunks = storyChunks(upload);
  const drafted = [...(upload.progress.beats ?? [])];
  upload = save(upload, {
    stage: "writing",
    stageStartedAt: new Date().toISOString(),
    progress: { ...upload.progress, beats: drafted, parts: chunks.length },
  });
  for (let index = drafted.length; index < chunks.length; index += 1) {
    checkCancelled(upload.id, signal);
    drafted.push(await draftBeat(campaign, chunks[index]));
    upload = save(upload, { progress: { ...upload.progress, beats: drafted, parts: chunks.length } });
  }
  return drafted.filter(Boolean);
}

// One stretch as a beat, by the table's utility model; with no model (or
// one that fails) the stretch's own lines stand in, so the story still has
// the session in it.
async function draftBeat(campaign: Campaign, chunk: StoryChunk): Promise<string> {
  const { message, error } = await trackUtilityCall(campaign.id, "beat", () =>
    requestUtilityMessage(
      campaign.settings,
      [
        { role: "system", content: withLanguage(RECORDING_DRAFT_SYSTEM, campaign.gameSettings.tableLanguage) },
        { role: "user", content: `What was said:\n${chunkSource(chunk)}` },
      ],
      { timeoutMs: arcTextTimeoutMs() },
    ),
  ).catch(() => ({ message: null, error: "unreachable" }));
  const draft = error ? "" : normalizeBeatBody(stripReasoningArtifacts(String(message?.content ?? "")));
  if (draft && nothingHappened(draft)) return "";
  return draft || plainBeat(chunk);
}
