// Telling voices apart in a one-microphone recording: the step between
// transcription and the story where a separator may say who said each line.
//
// This is a seam, not a separator. When a session's transcript is stored
// and before its story is written, the job calls separateSpeakers with the
// recording still on disk; with nothing registered (today) the lines keep
// the label "Speaker" and the GM can name them by hand. A separator (speaker
// separation, workstream N2) registers itself here and answers with a
// speaker for each line it can place: "Speaker 1", "Speaker 2", or a
// member it recognises. The job then relabels the stored lines, remembers
// nothing on its own, and only afterwards deletes the audio. Recordings
// with one track per person never come here: their tracks already say who.

import type { UploadLine } from "@/lib/db/voice-transcript";

export type SeparationInput = {
  campaignId: string;
  uploadId: string;
  // The recording's one track, on disk until this step returns.
  audioPath: string;
  // How it decodes (src/lib/session-upload/decode.ts takes these two).
  format: string;
  lines: UploadLine[];
  signal: AbortSignal;
  // How far along, 0 to 1, for the progress line.
  onProgress?: (fraction: number) => void;
};

// For each line id it could place: who said it. A line left out keeps its
// label. userId is a member's account when the separator knows the voice.
export type SeparationResult = Map<string, { label: string; userId?: string }>;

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

// Who said each line, where a registered and ready separator can tell; an
// empty answer otherwise.
export async function separateSpeakers(input: SeparationInput): Promise<SeparationResult> {
  const separator = globalThis.__odmSpeakerSeparator;
  if (!separator || !separator.ready()) {
    return new Map();
  }
  return separator.separate(input);
}
