// Telling voices apart in a one-microphone recording: the step before
// transcription where a separator listens to the whole recording and says
// how many people spoke and when each did (src/lib/speaker-separation).
// It runs first so the transcriber can cut its stretches where the talker
// changes, every line comes out as one voice ("Speaker 1", "Speaker 2", or
// someone the table's voice prints recognise), and the GM can say who each
// voice is while the long transcription is still under way.
//
// The built-in separator runs when its two model files are installed
// (Admin > Speech); without them a recording comes in unlabelled, as
// "Speaker", and the GM can name lines by hand. A test registers a stand-in.
// Recordings with one track per person never come here: their tracks
// already say who.

import type { RecordingInfo } from "./decode.ts";

export type SeparationInput = {
  // The recording's one track, on disk until transcription is done.
  audioPath: string;
  info: RecordingInfo;
  // How many people were at the table (0 when nobody said): at most this
  // many voices are told apart.
  people: number;
  signal: AbortSignal;
  // Seconds of the recording listened to so far.
  onProgress?: (seconds: number) => void;
};

export type FoundVoice = {
  // The voice's print: numbers, never sound.
  print: Float32Array;
  // How long it spoke.
  seconds: number;
  // A few seconds of it alone, 16 kHz, for the GM to hear; null if none.
  sample: Float32Array | null;
};

export type SeparationResult = {
  // In the order each voice is first heard.
  voices: FoundVoice[];
  // Who speaks in each 270-sample frame (16.875 ms): a voice's index, or
  // -1 for nobody.
  frameVoice: Int16Array;
};

export type SpeakerSeparator = {
  // Whether it can run on this server now (its model files are there).
  ready(): boolean;
  separate(input: SeparationInput): Promise<SeparationResult>;
};

declare global {
  var __odmSpeakerSeparator: SpeakerSeparator | undefined;
}

export function registerSpeakerSeparator(separator: SpeakerSeparator | undefined): void {
  globalThis.__odmSpeakerSeparator = separator;
}

async function separator(): Promise<SpeakerSeparator> {
  return globalThis.__odmSpeakerSeparator ?? (await import("@/lib/speaker-separation/separator")).builtinSeparator;
}

export async function separatorReady(): Promise<boolean> {
  return (await separator()).ready();
}

// Who spoke when, where a separator is ready; null otherwise.
export async function separateSpeakers(input: SeparationInput): Promise<SeparationResult | null> {
  const chosen = await separator();
  if (!chosen.ready()) return null;
  return chosen.separate(input);
}
