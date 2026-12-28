"use client";

// How loud a media element plays, on every device.
//
// An iPhone, and an iPad on an older system, keeps volume to its own
// buttons: a page may write HTMLMediaElement.volume, and the element goes on
// at full (issue 1657). Everything here that moves a level (the sliders, a
// mute, the fades between two songs, the room dropping behind the narrator,
// a voice across the map) was lost there. On such a device the sound goes
// through a Web Audio gain instead; anywhere else the element's own volume
// is set and nothing below is built.
//
// What WebKit does and does not carry through that gain, read from its
// source and its bug list, since the project has no Apple device to try:
// - a finished file (mp3, Ogg Opus) is carried;
// - a file still being written is not (its bug 180696), so the table waits
//   for the finished narration there (useCampaignStream.ts, tts_stream);
// - a call's voice is not carried from its element, only from its stream,
//   with the element itself kept silent.

type Stage = { source: AudioNode; gain: GainNode };

const stages = new WeakMap<HTMLMediaElement, Stage>();
let locked: boolean | null = null;
let context: AudioContext | null = null;
let armed = false;
let micWanted = false;

// Whether this device ignores the volume a page sets. Asked of the selector
// made for it: reading a written volume back is no test on its own, because
// WebKit answers with the written value until the end of the task and only
// then puts the old one back. A browser too old for the selector is also too
// old for that, so there the read-back does tell.
export function volumeLocked(): boolean {
  if (typeof document === "undefined") {
    return false;
  }
  if (locked === null) {
    const probe = document.createElement("audio");
    try {
      locked = probe.matches(":volume-locked");
    } catch {
      probe.volume = 0.5;
      locked = probe.volume !== 0.5;
    }
  }
  return locked;
}

function wake(): AudioContext | null {
  try {
    context ??= new AudioContext();
    // "suspended" before the first gesture, "interrupted" after a phone call
    // or a locked screen.
    if (context.state !== "running") {
      void context.resume().catch(() => {});
    }
  } catch {
    // No Web Audio: applyLevel falls back to the mute, which does work.
  }
  return context;
}

// Called by whatever will play sound later. The browser starts Web Audio only
// inside a gesture, and the first passage can land long after the last one,
// so every gesture (and coming back to the page) wakes it. Captured, so a
// control that keeps its click to itself still counts.
export function armLevels() {
  if (armed || !volumeLocked()) {
    return;
  }
  armed = true;
  for (const type of ["click", "keydown", "touchend"]) {
    window.addEventListener(type, wake, { capture: true, passive: true });
  }
  document.addEventListener("visibilitychange", () => {
    if (context && document.visibilityState === "visible") {
      wake();
    }
  });
}

// The Audio Session API, which only WebKit has: the kinds used here.
type PageAudioSession = { type: "auto" | "playback" };

function pageSession(): PageAudioSession | undefined {
  return (navigator as Navigator & { audioSession?: PageAudioSession }).audioSession;
}

// Web Audio alone counts as incidental sound there: it stops when the screen
// locks or another app opens, where a plain element reads on. Saying the page
// is playing media keeps the narration going, as it did before the gain.
function claimPlayback() {
  const session = pageSession();
  if (session && !micWanted && session.type !== "playback") {
    session.type = "playback";
  }
}

// The other side of that: a page declared as playback is given a silent
// microphone, so the claim is dropped for good before one is opened.
export function yieldToMicrophone() {
  micWanted = true;
  if (typeof navigator === "undefined") {
    return;
  }
  const session = pageSession();
  if (session?.type === "playback") {
    session.type = "auto";
  }
}

function stageOf(element: HTMLMediaElement): Stage | null {
  const existing = stages.get(element);
  if (existing) {
    return existing;
  }
  const audio = wake();
  if (!audio) {
    return null;
  }
  try {
    const gain = audio.createGain();
    // Before the source: an element belongs to its source node for good, so
    // nothing that can fail may come after it.
    gain.connect(audio.destination);
    const stream = element.srcObject instanceof MediaStream ? element.srcObject : null;
    const source = stream ? audio.createMediaStreamSource(stream) : audio.createMediaElementSource(element);
    source.connect(gain);
    if (stream) {
      element.muted = true;
    }
    const stage = { source, gain };
    stages.set(element, stage);
    return stage;
  } catch {
    return null;
  }
}

function applyLevel(element: HTMLMediaElement, level: number, silent: boolean) {
  const stage = stageOf(element);
  if (!stage) {
    element.muted = silent || level === 0;
    return;
  }
  stage.gain.gain.value = silent ? 0 : level;
  if (level > 0 && !silent) {
    claimPlayback();
  }
}

// The level, 0 to 1, of an element playing a file.
export function setMediaLevel(element: HTMLMediaElement, level: number) {
  if (volumeLocked()) {
    applyLevel(element, level, false);
  } else {
    element.volume = level;
  }
}

// The same for a voice on the call, once the element has its stream. Kept
// apart because `silent` is a deliberate mute, which the browser's own tab
// indicator shows where the element is what is heard.
export function setVoiceLevel(element: HTMLMediaElement, level: number, silent: boolean) {
  if (volumeLocked()) {
    applyLevel(element, level, silent);
    return;
  }
  element.volume = level;
  element.muted = silent;
}

// Lets go of an element that is done. A call's voice is heard from its
// stream, so pausing the element would not end it.
export function dropMediaLevel(element: HTMLMediaElement) {
  const stage = stages.get(element);
  if (!stage) {
    return;
  }
  stages.delete(element);
  stage.source.disconnect();
  stage.gain.disconnect();
}
