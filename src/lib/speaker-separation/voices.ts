// The voices of a one-microphone recording, between the separator and the
// people at the table: found once per upload and kept (with where each
// spoke, so a restart does not listen again), guessed from the table's
// voice prints, named by the GM, and learnt from. A few seconds of each
// voice are kept for the GM to hear until every voice is named, and never
// longer than thirty days; prints keep no sound.

import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Campaign } from "@/lib/db/campaigns";
import { databaseFilePath } from "@/lib/db/core";
import { notifyUsers } from "@/lib/db/notifications";
import { getUpload, type SessionUpload } from "@/lib/db/session-uploads";
import {
  forgetPrints,
  forgetUploadSamples,
  keepPrint,
  keptPrintCount,
  listKeptPrints,
  listUploadVoices,
  printOwner,
  relabelUploadVoice,
  setVoiceChoice,
  setVoiceSamples,
  storeUploadVoices,
  uploadsWithSamples,
  uploadTimeline,
  voiceQuotes,
  type UploadVoice,
} from "@/lib/db/voice-prints";
import type { RecordingInfo } from "@/lib/session-upload/decode";
import { separateSpeakers, separatorReady } from "@/lib/session-upload/separation";
import { speakerOptions, type SpeakerOption } from "@/lib/session-upload/service";
import type { SpeakerChoice } from "@/lib/session-upload/upload-logic";
import { fromRuns, guessOwners, learnedChoice, toRuns, unnamedVoices, voiceLabel, voiceName, wavBytes } from "./voices-logic.ts";

function samplesRoot(): string {
  return path.join(path.dirname(databaseFilePath()), "session-voices");
}

function sampleFolder(uploadId: string): string {
  if (!/^[0-9a-f-]{36}$/.test(uploadId)) throw new Error("Not an upload id.");
  return path.join(samplesRoot(), uploadId);
}

function samplePath(uploadId: string, voice: number): string {
  if (!Number.isInteger(voice) || voice < 1 || voice > 99) throw new Error("Not a voice.");
  return path.join(sampleFolder(uploadId), `voice-${voice}.wav`);
}

export async function readVoiceSample(uploadId: string, voice: number): Promise<Uint8Array | null> {
  try {
    return await readFile(samplePath(uploadId, voice));
  } catch {
    return null;
  }
}

export async function deleteVoiceSamples(uploadId: string): Promise<void> {
  forgetUploadSamples(uploadId);
  await rm(sampleFolder(uploadId), { recursive: true, force: true });
}

const SAMPLE_DAYS = 30;

// Samples of finished uploads go after thirty days whatever is named, and
// those of uploads that are gone (a deleted campaign takes its uploads
// with it) or stopped go at once.
export async function sweepVoiceSamples(now = Date.now()): Promise<void> {
  const kept = new Set<string>();
  for (const { uploadId, status, finishedAt } of uploadsWithSamples()) {
    const stopped = status === "cancelled" || status === "failed";
    const old = status === "done" && finishedAt !== null && now - Date.parse(finishedAt) > SAMPLE_DAYS * 86_400_000;
    if (stopped || old) await deleteVoiceSamples(uploadId);
    else kept.add(uploadId);
  }
  const folders = await readdir(samplesRoot()).catch(() => [] as string[]);
  for (const folder of folders) {
    if (/^[0-9a-f-]{36}$/.test(folder) && !kept.has(folder) && !getUpload(folder)) await deleteVoiceSamples(folder);
  }
}

// The people a known voice can be at this table now: a print of someone
// who has left, or was not there that day, is not offered as a guess.
function ownerChoices(campaign: Campaign, attendees: string[], options: SpeakerOption[]): Map<string, SpeakerChoice> {
  const there = new Set(attendees);
  const out = new Map<string, SpeakerChoice>();
  for (const option of options) {
    if (option.kind === "member") {
      if (!attendees.length || there.has(option.userId)) out.set(`member:${option.userId}`, { kind: "member", userId: option.userId, label: option.label });
    } else if (option.kind === "gm") {
      out.set(campaign.dmUserId ? `member:${campaign.dmUserId}` : "gm", { kind: "gm", label: option.label });
    }
  }
  return out;
}

// Listens to the recording (once: a restart finds the voices kept) and
// returns where each voice spoke, or null when no separator can run here
// or it heard nobody.
export async function findVoices(
  campaign: Campaign,
  upload: SessionUpload,
  audioPath: string,
  info: RecordingInfo,
  signal: AbortSignal,
  onProgress: (seconds: number) => void,
): Promise<Int16Array | null> {
  const kept = uploadTimeline(upload.id);
  if (kept) return listUploadVoices(upload.id).length ? fromRuns(kept) : null;
  const result = await separateSpeakers({ audioPath, info, people: upload.attendees.length, signal, onProgress });
  if (!result) return null;
  const options = speakerOptions(campaign);
  const owners = ownerChoices(campaign, upload.attendees, options);
  const prints = listKeptPrints(campaign.id).filter((entry) => owners.has(entry.owner));
  const guesses = guessOwners(result.voices.map((voice) => voice.print), prints);
  storeUploadVoices(
    upload.id,
    result.voices.map((voice, index) => {
      const guess = guesses[index];
      const choice = guess ? owners.get(guess.owner) : undefined;
      return { voice: index + 1, print: voice.print, seconds: voice.seconds, guess: guess && choice ? { choice, likeness: guess.likeness } : null };
    }),
    toRuns(result.frameVoice),
  );
  const withSample: number[] = [];
  for (const [index, voice] of result.voices.entries()) {
    if (!voice.sample) continue;
    await mkdir(sampleFolder(upload.id), { recursive: true });
    await writeFile(samplePath(upload.id, index + 1), wavBytes(voice.sample));
    withSample.push(index + 1);
  }
  setVoiceSamples(upload.id, withSample, true);
  return result.voices.length ? result.frameVoice : null;
}

// What each voice's lines are called right now, read as each stretch is
// stored: the GM may name a voice while the transcription runs.
export function voiceLabels(uploadId: string): Map<number, { userId: string; label: string }> {
  return new Map(listUploadVoices(uploadId).map((voice) => [voice.voice, voiceLabel(voice.voice, voice.choice, voice.guess)]));
}

export function voicesToName(uploadId: string): number[] {
  return unnamedVoices(listUploadVoices(uploadId));
}

function owner(campaign: Campaign, choice: SpeakerChoice | null) {
  return choice ? printOwner(choice, campaign.dmUserId) : null;
}

// The first time a table keeps someone's voice, they are told, and where
// to forget it.
function tellKept(campaign: Campaign, userId: string | null, before: number) {
  if (!userId || before > 0) return;
  notifyUsers([userId], {
    campaignId: campaign.id,
    kind: "voice_print_kept",
    body: `${campaign.title}: your voice was named in a recording of a session, so this table now keeps a voice print of it (numbers a speaker model gives, no sound) to recognise you in later recordings. You can forget it any time in the table's Settings.`,
  });
}

function learn(campaign: Campaign, uploadId: string, voice: UploadVoice, choice: SpeakerChoice | null) {
  const who = owner(campaign, choice);
  const before = who ? keptPrintCount(campaign.id, who.owner) : 0;
  keepPrint(campaign.id, uploadId, voice.voice, who, voice.print, voice.seconds);
  if (who) tellKept(campaign, who.userId, before);
}

// The GM says who a voice is (null: not named after all). Its lines take
// the name, and its print is kept for that person.
export async function nameVoice(campaign: Campaign, uploadId: string, voiceNumber: number, choice: SpeakerChoice | null): Promise<boolean> {
  const voice = listUploadVoices(uploadId).find((entry) => entry.voice === voiceNumber);
  if (!voice || !setVoiceChoice(uploadId, voiceNumber, choice)) return false;
  relabelUploadVoice(uploadId, voiceNumber, voiceLabel(voiceNumber, choice, choice ? null : voice.guess));
  learn(campaign, uploadId, voice, choice ?? learnedChoice({ ...voice, choice: null }));
  // Every voice heard: their samples have done their work.
  const voices = listUploadVoices(uploadId);
  if (voices.every((entry) => entry.choice)) await deleteVoiceSamples(uploadId);
  return true;
}

// As the story is written: voices the GM left on a close guess are learnt
// from too, so a voice drifting over the months is still known.
export function learnFromGuesses(campaign: Campaign, uploadId: string): void {
  for (const voice of listUploadVoices(uploadId)) {
    if (voice.choice) continue;
    const choice = learnedChoice(voice);
    if (choice) learn(campaign, uploadId, voice, choice);
  }
}

export type VoiceView = {
  voice: number;
  name: string;
  seconds: number;
  choice: SpeakerChoice | null;
  guess: { choice: SpeakerChoice; likeness: number } | null;
  sample: boolean;
  quotes: string[];
};

export function voiceViews(upload: SessionUpload): VoiceView[] {
  const voices = listUploadVoices(upload.id);
  if (!voices.length) return [];
  const quotes = voiceQuotes(upload.id);
  return voices.map((voice) => ({
    voice: voice.voice,
    name: voiceName(voice.voice),
    seconds: voice.seconds,
    choice: voice.choice,
    guess: voice.guess,
    sample: voice.hasSample,
    quotes: quotes.get(voice.voice) ?? [],
  }));
}

// Whether a member has a voice print kept at this table, and from how many
// sessions.
export function voicePrintFor(campaign: Campaign, userId: string): number {
  return keptPrintCount(campaign.id, `member:${userId}`);
}

export function forgetVoicePrint(campaign: Campaign, userId: string): number {
  return forgetPrints(campaign.id, `member:${userId}`);
}

// Whether this upload's voices are known, or a separator could find them.
export async function canFindVoices(uploadId: string): Promise<boolean> {
  return uploadTimeline(uploadId) !== null || (await separatorReady());
}
