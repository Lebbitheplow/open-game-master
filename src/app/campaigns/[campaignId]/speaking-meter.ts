"use client";

import { loudness, sameTalkers, talkers } from "@/lib/voice/speaking-logic";

// Listens to every voice on the call, this player's own microphone included,
// and says who is talking whenever that changes (src/lib/voice/speaking-logic.ts).
//
// It reads the streams, never the elements that play them, so somebody this
// listener turned down or deafened still lights up when they talk.

const READ_EVERY_MS = 120;

export type SpeakingMeter = {
  // Replaces whatever was listened to for that person.
  listen: (userId: string, stream: MediaStream) => void;
  drop: (userId: string) => void;
  stop: () => void;
};

type Ear = { stream: MediaStream; source: MediaStreamAudioSourceNode; analyser: AnalyserNode };

// Started from the click that joins the call: a browser only runs Web Audio
// once the player has done something. Null where there is no Web Audio; the
// call itself needs none.
export function startSpeakingMeter(onChange: (talking: readonly string[]) => void): SpeakingMeter | null {
  let context: AudioContext;
  try {
    context = new AudioContext();
  } catch {
    return null;
  }
  const ears = new Map<string, Ear>();
  const lastHeard = new Map<string, number>();
  let talking: readonly string[] = [];
  let samples = new Float32Array(2048);

  const read = () => {
    // Suspended until the gesture counts, and again after a phone call.
    if (context.state !== "running") {
      void context.resume().catch(() => {});
    }
    const levels: Array<[string, number]> = [];
    for (const [userId, ear] of ears) {
      if (samples.length !== ear.analyser.fftSize) {
        samples = new Float32Array(ear.analyser.fftSize);
      }
      ear.analyser.getFloatTimeDomainData(samples);
      levels.push([userId, loudness(samples)]);
    }
    const next = talkers(lastHeard, levels, performance.now());
    if (!sameTalkers(talking, next)) {
      talking = next;
      onChange(next);
    }
  };
  const timer = setInterval(read, READ_EVERY_MS);

  const drop = (userId: string) => {
    ears.get(userId)?.source.disconnect();
    ears.delete(userId);
    lastHeard.delete(userId);
  };

  return {
    listen(userId, stream) {
      if (!userId || ears.get(userId)?.stream === stream) {
        return;
      }
      drop(userId);
      try {
        const source = context.createMediaStreamSource(stream);
        const analyser = context.createAnalyser();
        // About 85 ms at 48 kHz: most of the time between two readings.
        analyser.fftSize = 4096;
        // Read only, never connected onward, so nothing is played twice.
        source.connect(analyser);
        ears.set(userId, { stream, source, analyser });
      } catch {
        // A stream with no sound in it yet has nothing to listen to.
      }
    },
    drop,
    stop() {
      clearInterval(timer);
      for (const userId of [...ears.keys()]) {
        drop(userId);
      }
      void context.close().catch(() => {});
      onChange([]);
    },
  };
}
