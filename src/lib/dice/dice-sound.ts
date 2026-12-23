"use client";

import { registerOutputContext } from "@/lib/audio-devices";
import { AUDIO_PREF_FIELDS } from "@/lib/audio-prefs";
import { dieClick, type DieHit } from "@/lib/dice/dice-sound-logic";
import { readStored } from "@/lib/safe-storage";

// Plays the click of a landing die (dice-sound-logic.ts): a knock of filtered
// noise, made here, so no audio file ships for it. It is part of the table's
// sound and has no switch of its own: the Sound panel's mute and volume are
// its mute and volume.

let context: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let last = 0;

function listenerVolume(): number {
  if (readStored(AUDIO_PREF_FIELDS.ambienceMuted.key) === "1") return 0;
  const stored = readStored(AUDIO_PREF_FIELDS.ambienceVolume.key);
  const level = stored === null ? Number.NaN : Number(stored);
  // The level the Sound panel starts at (useAmbienceAudio.ts).
  return Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0.6;
}

export function playDieHit(hit: Omit<DieHit, "chance">): void {
  // A page nobody has touched yet may not make a sound; the browser would
  // hold every click of the throw and let them all go at the first tap.
  if (typeof navigator !== "undefined" && navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  const now = performance.now();
  const click = dieClick({ ...hit, chance: Math.random() }, listenerVolume(), now, last);
  if (!click) return;
  last = now;
  try {
    context ??= registerOutputContext(new AudioContext());
    if (context.state === "suspended") void context.resume().catch(() => {});
    if (!noise) {
      noise = context.createBuffer(1, Math.ceil(context.sampleRate * 0.1), context.sampleRate);
      const samples = noise.getChannelData(0);
      for (let at = 0; at < samples.length; at += 1) samples[at] = Math.random() * 2 - 1;
    }
    const source = context.createBufferSource();
    source.buffer = noise;
    const tone = context.createBiquadFilter();
    tone.type = "bandpass";
    tone.frequency.value = click.frequency;
    tone.Q.value = 4;
    const level = context.createGain();
    const start = context.currentTime;
    level.gain.setValueAtTime(click.gain * 4, start);
    level.gain.exponentialRampToValueAtTime(0.001, start + click.seconds);
    source.connect(tone).connect(level).connect(context.destination);
    source.start(start);
    source.stop(start + click.seconds);
  } catch {
    // No usable audio output: the dice still land in sight.
  }
}
