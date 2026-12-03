"use client";

import { registerOutput, releaseOutput } from "@/lib/audio-devices";
import { dataUrlParts, sampleFailure, type SampleFailure } from "@/lib/sample-clip-logic";

// Plays the line a speech test sends back (Admin > Speech, the guided
// setup's Hear a line). The route answers with a data: URL, and the desktop
// app's page policy refuses data: audio (its media-src allows blob: but not
// data:), so the clip was blocked there while the test still said it was
// spoken (issue 1194). It is played from an object URL, which every page
// allows, and a refusal is handed back to be shown instead of dropped.

export type SampleClip = { stop: () => void };

export async function playSampleClip(dataUrl: string): Promise<{ clip: SampleClip | null; failure: SampleFailure | null }> {
  const parts = dataUrlParts(dataUrl);
  if (!parts) {
    return { clip: null, failure: "unplayable" };
  }
  const url = URL.createObjectURL(new Blob([parts.bytes], { type: parts.type }));
  const audio = registerOutput(new Audio(url));
  let stopped = false;
  const stop = () => {
    if (stopped) {
      return;
    }
    stopped = true;
    audio.pause();
    releaseOutput(audio);
    URL.revokeObjectURL(url);
  };
  audio.onended = stop;
  try {
    await audio.play();
    return { clip: { stop }, failure: null };
  } catch (error) {
    const failure = sampleFailure(error);
    stop();
    return { clip: null, failure };
  }
}

// What the person testing is told when the line arrived but was not heard.
export function sampleFailureText(t: (key: string) => string, failure: SampleFailure): string {
  return failure === "blocked"
    ? t("The line arrived, but the browser would not play sound yet. Click anywhere on the page, then test again.")
    : t("The line arrived, but it could not be played here: this device cannot play the audio the speech server sent.");
}
