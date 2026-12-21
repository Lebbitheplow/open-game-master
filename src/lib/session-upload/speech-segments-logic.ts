// Where people speak in a recording, found as it streams past: the stretch
// of a session the transcriber is handed at a time, and the time each line
// of the transcript carries. Whisper hears at most 30 seconds at once and
// writes "Thank you for watching" into silence, so the quiet between
// remarks is left out and every stretch is cut at a pause, never mid-word.
// On a one-person-per-track Discord recording most of each track is
// silence, which this skips for free. Pure, for the job and the tests.

import { TARGET_RATE } from "./resample-logic.ts";

export type SpeechSegment = {
  // Sample index (16 kHz) where the stretch starts in its track.
  start: number;
  samples: Float32Array;
};

export type SegmenterOptions = {
  // A stretch is cut before it reaches this length.
  maxSeconds: number;
  // A pause this long ends a stretch.
  pauseSeconds: number;
  // Stretches with less speech than this are dropped (a cough, a chair).
  minSpeechSeconds: number;
};

export const DEFAULT_SEGMENTS: SegmenterOptions = { maxSeconds: 28, pauseSeconds: 0.7, minSpeechSeconds: 0.35 };

const FRAME = Math.round(TARGET_RATE * 0.03);
const PREROLL = Math.round(TARGET_RATE * 0.25);
const POSTROLL = Math.round(TARGET_RATE * 0.2);
// Never speech, however quiet the room: below this a track is silent.
const ABSOLUTE_FLOOR_DB = -55;
const ABOVE_NOISE_DB = 9;
// How fast the noise estimate climbs back after a quiet spell, per frame.
const NOISE_RISE_DB = 0.02;
// Where a cut at the length limit is looked for: the quietest frame in
// the last few seconds.
const CUT_SEARCH_SECONDS = 6;

function frameDb(samples: Float32Array, from: number, to: number): number {
  let sum = 0;
  for (let index = from; index < to; index += 1) sum += samples[index] * samples[index];
  const mean = sum / Math.max(1, to - from);
  return mean > 0 ? 10 * Math.log10(mean) : -120;
}

export class SpeechSegmenter {
  private readonly options: SegmenterOptions;
  private offset = 0;
  private carry = new Float32Array(0);
  private noiseDb = -70;
  private preroll: Float32Array = new Float32Array(0);
  private active: { start: number; parts: Float32Array[]; length: number; energies: number[]; lastSpeechEnd: number; speechFrames: number } | null = null;

  constructor(options: Partial<SegmenterOptions> = {}) {
    this.options = { ...DEFAULT_SEGMENTS, ...options };
  }

  // 16 kHz samples, in order. Returns the stretches they complete.
  push(samples: Float32Array): SpeechSegment[] {
    const out: SpeechSegment[] = [];
    let data = samples;
    if (this.carry.length) {
      data = new Float32Array(this.carry.length + samples.length);
      data.set(this.carry);
      data.set(samples, this.carry.length);
    }
    let at = 0;
    for (; at + FRAME <= data.length; at += FRAME) {
      this.frame(data.subarray(at, at + FRAME), out);
    }
    this.carry = data.slice(at);
    return out;
  }

  // What is left once the recording has ended.
  flush(): SpeechSegment[] {
    const out: SpeechSegment[] = [];
    if (this.carry.length) {
      const padded = new Float32Array(FRAME);
      padded.set(this.carry);
      this.frame(padded, out);
      this.carry = new Float32Array(0);
    }
    if (this.active) {
      this.close(this.active.lastSpeechEnd + POSTROLL, out);
    }
    return out;
  }

  private frame(frame: Float32Array, out: SpeechSegment[]) {
    const start = this.offset;
    this.offset += frame.length;
    const db = frameDb(frame, 0, frame.length);
    const speech = db > Math.max(ABSOLUTE_FLOOR_DB, this.noiseDb + ABOVE_NOISE_DB);
    this.noiseDb = db < this.noiseDb ? Math.max(db, -90) : this.noiseDb + NOISE_RISE_DB;
    if (!this.active) {
      if (speech) {
        const head = this.preroll;
        this.active = {
          start: start - head.length,
          parts: [head, frame.slice()],
          length: head.length + frame.length,
          energies: [...Array(Math.ceil(head.length / FRAME)).fill(-120), db],
          lastSpeechEnd: start + frame.length,
          speechFrames: 1,
        };
        this.preroll = new Float32Array(0);
      } else {
        this.keepPreroll(frame);
      }
      return;
    }
    const segment = this.active;
    segment.parts.push(frame.slice());
    segment.length += frame.length;
    segment.energies.push(db);
    if (speech) {
      segment.lastSpeechEnd = start + frame.length;
      segment.speechFrames += 1;
    }
    const end = start + frame.length;
    if (end - segment.lastSpeechEnd >= this.options.pauseSeconds * TARGET_RATE) {
      this.close(Math.min(end, segment.lastSpeechEnd + POSTROLL), out);
      return;
    }
    if (segment.length >= this.options.maxSeconds * TARGET_RATE) {
      // At the limit mid-speech: cut at the quietest frame of the last
      // few seconds, and carry on from there as a new stretch.
      const frames = segment.energies.length;
      const from = Math.max(1, frames - Math.round((CUT_SEARCH_SECONDS * TARGET_RATE) / FRAME));
      let quietest = frames - 1;
      for (let index = from; index < frames; index += 1) {
        if (segment.energies[index] < segment.energies[quietest]) quietest = index;
      }
      this.close(segment.start + quietest * FRAME, out, true);
    }
  }

  private keepPreroll(frame: Float32Array) {
    const joined = new Float32Array(Math.min(PREROLL, this.preroll.length + frame.length));
    const all = new Float32Array(this.preroll.length + frame.length);
    all.set(this.preroll);
    all.set(frame, this.preroll.length);
    joined.set(all.subarray(all.length - joined.length));
    this.preroll = joined;
  }

  // Ends the active stretch at absolute sample `cutAt`. With `continues`,
  // what follows the cut starts the next stretch at once (mid-speech);
  // otherwise it becomes the next stretch's lead-in.
  private close(cutAt: number, out: SpeechSegment[], continues = false) {
    const segment = this.active;
    if (!segment) return;
    const all = new Float32Array(segment.length);
    let at = 0;
    for (const part of segment.parts) {
      all.set(part, at);
      at += part.length;
    }
    const keep = Math.max(0, Math.min(all.length, cutAt - segment.start));
    // Speech frames up to the cut, to judge whether anything was said.
    const cutFrame = Math.ceil(keep / FRAME);
    const spoken = continues
      ? segment.energies.slice(0, cutFrame).filter((db) => db > ABSOLUTE_FLOOR_DB).length
      : segment.speechFrames;
    if (spoken * FRAME >= this.options.minSpeechSeconds * TARGET_RATE) {
      out.push({ start: Math.max(0, segment.start), samples: all.slice(0, keep) });
    }
    const rest = all.slice(keep);
    if (continues) {
      const energies = segment.energies.slice(cutFrame);
      this.active = {
        start: segment.start + keep,
        parts: [rest],
        length: rest.length,
        energies,
        lastSpeechEnd: segment.lastSpeechEnd,
        speechFrames: energies.filter((db) => db > ABSOLUTE_FLOOR_DB).length,
      };
      return;
    }
    this.active = null;
    this.preroll = new Float32Array(0);
    this.keepPreroll(rest);
  }
}

// Seconds, from a 16 kHz sample index.
export function sampleSeconds(sample: number): number {
  return sample / TARGET_RATE;
}
