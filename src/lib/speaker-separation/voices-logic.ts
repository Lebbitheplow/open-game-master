// The rules between telling voices apart and the people at the table:
// what a voice is called before the GM names it, where its sample is
// taken, how a transcriber's stretch is cut where the talker changes,
// which known voice a new one sounds like, and when the story has to wait
// for names. Pure, for the job, the routes and the tests.

import type { SpeakerChoice } from "@/lib/session-upload/upload-logic";
import { centroid, recogniseVoices, type Vector } from "./cluster-logic.ts";
import { FRAME_SHIFT, RATE, RECOGNISE_LIKENESS, speakerCuts, speakerOf } from "./diarize-logic.ts";

export function voiceName(voice: number): string {
  return `Speaker ${voice}`;
}

// A voice's name on its lines: who the GM said, else who it sounds like,
// else "Speaker N".
export function voiceLabel(voice: number, choice: SpeakerChoice | null, guess: { choice: SpeakerChoice } | null): { userId: string; label: string } {
  const who = choice ?? guess?.choice ?? null;
  if (!who) return { userId: "", label: voiceName(voice) };
  return { userId: who.kind === "member" ? who.userId : "", label: who.label || (who.kind === "guest" ? "Guest" : voiceName(voice)) };
}

// Frames as runs of [voice index, count], to keep.
export function toRuns(frames: Int16Array): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  for (const value of frames) {
    const last = runs[runs.length - 1];
    if (last && last[0] === value) last[1] += 1;
    else runs.push([value, 1]);
  }
  return runs;
}

export function fromRuns(runs: Array<[number, number]>): Int16Array {
  const total = runs.reduce((sum, [, count]) => sum + count, 0);
  const frames = new Int16Array(total);
  let at = 0;
  for (const [value, count] of runs) {
    frames.fill(value, at, at + count);
    at += count;
  }
  return frames;
}

const SAMPLE_SECONDS = 6;
const MIN_SAMPLE_SECONDS = 1.5;

// Where each voice is heard longest without a break: the middle six
// seconds of that, in samples, for the GM to hear. null for a voice with
// nothing long enough to recognise.
export function sampleSpans(frames: Int16Array, voices: number): Array<{ start: number; end: number } | null> {
  const best: Array<{ from: number; length: number } | null> = Array.from({ length: voices }, () => null);
  let from = 0;
  for (let f = 1; f <= frames.length; f += 1) {
    if (f < frames.length && frames[f] === frames[from]) continue;
    const voice = frames[from];
    const length = f - from;
    if (voice >= 0 && voice < voices && (!best[voice] || length > best[voice]!.length)) best[voice] = { from, length };
    from = f;
  }
  return best.map((run) => {
    if (!run) return null;
    const seconds = (run.length * FRAME_SHIFT) / RATE;
    if (seconds < MIN_SAMPLE_SECONDS) return null;
    const take = Math.min(SAMPLE_SECONDS, seconds);
    const middle = ((run.from + run.length / 2) * FRAME_SHIFT) / RATE;
    const start = Math.max(0, Math.round((middle - take / 2) * RATE));
    return { start, end: start + Math.round(take * RATE) };
  });
}

// One stretch the transcriber will hear, as pieces each said by one voice:
// [from, to) in seconds from the recording's start, and the voice (1, 2,
// ...; 0 when nobody can tell).
export function splitByVoice(frames: Int16Array, from: number, to: number): Array<{ from: number; to: number; voice: number }> {
  const points = [from, ...speakerCuts(frames, from, to).filter((cut) => cut > from && cut < to), to];
  return points.slice(1).map((end, index) => {
    const start = points[index];
    const { speaker } = speakerOf(frames, start, end);
    return { from: start, to: end, voice: speaker >= 0 ? speaker + 1 : 0 };
  });
}

export type KnownPrint = { owner: string; print: Vector; seconds: number };

// Each person's print from every session that taught it, each counted by
// its speech up to fifteen minutes, so one long session does not drown
// the others.
export function knownVoices(prints: KnownPrint[]): Array<{ id: string; print: Vector }> {
  const byOwner = new Map<string, KnownPrint[]>();
  for (const entry of prints) byOwner.set(entry.owner, [...(byOwner.get(entry.owner) ?? []), entry]);
  return [...byOwner].map(([owner, entries]) => ({
    id: owner,
    print: centroid(entries.map((entry) => entry.print), entries.map((entry) => Math.min(900, Math.max(1, entry.seconds)))),
  }));
}

// Who each new voice sounds like among the table's known people: one
// person per voice, and only a close likeness.
export function guessOwners(voices: Vector[], prints: KnownPrint[], minimum = RECOGNISE_LIKENESS): Array<{ owner: string; likeness: number } | null> {
  return recogniseVoices(voices, knownVoices(prints), minimum).map((guess) => (guess.id ? { owner: guess.id, likeness: guess.likeness } : null));
}

// A guess this close is learnt from even if the GM never confirms it:
// across sessions of the same people (the separator's measurements) the
// same person scored this or more nine times in ten, and different people
// never did.
export const LEARN_LIKENESS = 0.75;

export type VoiceState = { voice: number; seconds: number; choice: SpeakerChoice | null; guess: { choice: SpeakerChoice; likeness: number } | null };

// The voices still to be named before the story is written: every voice
// with neither the GM's word nor a guess.
export function unnamedVoices(voices: VoiceState[]): number[] {
  return voices.filter((voice) => !voice.choice && !voice.guess).map((voice) => voice.voice);
}

// Who each voice is taken to be for learning its print: the GM's word, or
// a guess close enough to trust.
export function learnedChoice(voice: VoiceState): SpeakerChoice | null {
  if (voice.choice) return voice.choice;
  return voice.guess && voice.guess.likeness >= LEARN_LIKENESS ? voice.guess.choice : null;
}

// 16 kHz mono samples as a 16-bit WAV file.
export function wavBytes(samples: Float32Array): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => [...value].forEach((char, index) => view.setUint8(at + index, char.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  // Quiet recordings are brought up so the GM hears the voice, not the room.
  let peak = 0;
  for (const value of samples) peak = Math.max(peak, Math.abs(value));
  const gain = peak > 0 && peak < 0.5 ? Math.min(4, 0.7 / peak) : 1;
  for (let i = 0; i < samples.length; i += 1) {
    const value = Math.max(-1, Math.min(1, samples[i] * gain));
    view.setInt16(44 + i * 2, Math.round(value * 0x7fff), true);
  }
  return bytes;
}
