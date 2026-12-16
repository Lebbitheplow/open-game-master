"use client";

import { useEffect, useSyncExternalStore } from "react";
import { readStored, writeStored } from "@/lib/safe-storage";

// Whether this device plays the decorative half of the board: particle
// bursts, auras breathing, the sky's rain, the slow drift on scene art. The
// engine-tied half (a hit flashes, a number rises, a ring recolours) always
// plays, because those are facts. Stored per device, like the microphone
// and dice preferences, with an automatic "low" on machines that report
// under 4 GB or that the app shell has flagged as a low device class.
//
// The root <html> carries data-effects="low" so CSS can drop the loops
// without every component asking (globals.css).

const KEY = "odm:effects";
const EVENT = "odm-effects-pref";

export type EffectsMode = "full" | "low";
// The Motion choice in Settings > Appearance: "low" is Lighter (the
// decorative half off), "still" is Still (nothing moves that is not a fact,
// the same as asking the device for reduced motion, for a reader who cannot:
// a shared TV, a Steam Deck in game mode, a browser on someone else's
// machine). "auto" stores nothing and lets the device decide.
export type MotionChoice = "auto" | "full" | "low" | "still";

declare global {
  interface Window {
    // Set by the desktop and Android shells before any page script runs.
    odm?: {
      deviceClass?: "low" | "standard";
      haptic?: (kind: string) => void;
      // The apps open a host document with the system viewer, fetched with
      // the session (docs/vtt-parity-implementation-plan.md 18.2, phase 21).
      openDocument?: (path: string) => Promise<boolean>;
    };
  }
  interface Navigator {
    deviceMemory?: number;
  }
}

function autoMode(): EffectsMode {
  if (typeof window === "undefined") {
    return "full";
  }
  if (window.odm?.deviceClass === "low") {
    return "low";
  }
  const memory = navigator.deviceMemory;
  if (typeof memory === "number" && memory < 4) {
    return "low";
  }
  return "full";
}

// The stored answer, kept between reads. Every hook below reads it on each
// render, and localStorage is a synchronous call into the browser; the
// cache is dropped whenever the setter or a storage event says it changed.
let modeCache: EffectsMode | null = null;

export function readMotionChoice(): MotionChoice {
  const stored = readStored(KEY);
  return stored === "full" || stored === "low" || stored === "still" ? stored : "auto";
}

// Still and the device's own reduced motion both turn the decorative half
// off too: a reader who asked for no motion gets no drifting rain either.
// The device's setting is read live, outside the kept answer, since it can
// change without a word to this module.
export function readEffectsMode(): EffectsMode {
  if (typeof window === "undefined") {
    return "full";
  }
  if (osReducesMotion()) return "low";
  if (modeCache === null) {
    const choice = readMotionChoice();
    modeCache = choice === "full" ? "full" : choice === "low" || choice === "still" ? "low" : autoMode();
  }
  return modeCache;
}

export function writeMotionChoice(choice: MotionChoice) {
  writeStored(KEY, choice === "auto" ? null : choice);
  modeCache = null;
  layMotionRoot();
  window.dispatchEvent(new Event(EVENT));
}

// What "Match device" comes to on this device, for the picker's note.
export function autoMotion(): Exclude<MotionChoice, "auto"> {
  if (osReducesMotion()) return "still";
  return autoMode() === "low" ? "low" : "full";
}

function subscribe(listener: () => void) {
  const changed = () => {
    modeCache = null;
    listener();
  };
  window.addEventListener(EVENT, changed);
  window.addEventListener("storage", changed);
  const device = reduceQuery();
  device?.addEventListener("change", changed);
  return () => {
    window.removeEventListener(EVENT, changed);
    window.removeEventListener("storage", changed);
    device?.removeEventListener("change", changed);
  };
}

export function useEffectsMode(): EffectsMode {
  return useSyncExternalStore(subscribe, readEffectsMode, () => "full");
}

export function useMotionChoice(): MotionChoice {
  return useSyncExternalStore(subscribe, readMotionChoice, (): MotionChoice => "auto");
}

// Whether the device itself asks for less motion, kept live for the picker:
// while it does, the app stays still whatever is picked, since CSS reads the
// same setting and cannot be overruled from here.
function subscribeOsMotion(listener: () => void) {
  const media = reduceQuery();
  media?.addEventListener("change", listener);
  return () => media?.removeEventListener("change", listener);
}
export function useOsReducesMotion(): boolean {
  return useSyncExternalStore(subscribeOsMotion, osReducesMotion, () => false);
}

// Still or the device's reduced motion, live: for motion that runs on its own
// (the backdrop's drifting contours) and must stop when either changes.
function subscribeReducedMotion(listener: () => void) {
  const offChoice = subscribe(listener);
  const offDevice = subscribeOsMotion(listener);
  return () => {
    offChoice();
    offDevice();
  };
}
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false);
}

export function useLowEffects(): boolean {
  return useEffectsMode() === "low";
}

// Lays the choice on <html> for CSS: data-effects="low" drops the board's
// loops (board.css and the rest), data-reduced-motion="reduce" says Still or
// the device's setting is on (the apps' own screens read it). Not
// "data-motion": that marks an element the press answers (motion/answer.ts),
// and on <html> it made a tap during a theme's arrival bounce the whole page,
// which cut the arrival off. Laid once as this module loads in a browser
// (below), so every page has it, not only the table, and again when the
// choice, the device's setting or another tab changes it.
export function layMotionRoot() {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  // Written only when they change, so a mounting table or builder does not
  // restyle the page for nothing.
  const effects = readEffectsMode();
  const still = prefersReducedMotion();
  if (root.dataset.effects !== effects) root.dataset.effects = effects;
  if (still && root.dataset.reducedMotion !== "reduce") root.dataset.reducedMotion = "reduce";
  else if (!still && root.dataset.reducedMotion !== undefined) delete root.dataset.reducedMotion;
  // The device's own setting already opens the reduced-motion blocks.
  layStillSheets(readMotionChoice() === "still" && !osReducesMotion());
}

// The sheet rewriting (motion-still.ts) loads the first time a reader picks
// Still, so no page carries it for the readers who never do.
let stillCode: Promise<typeof import("@/lib/motion-still")> | null = null;
function layStillSheets(on: boolean) {
  if (!on && !stillCode) return;
  stillCode ??= import("@/lib/motion-still");
  stillCode.then(({ setStillSheets }) => setStillSheets(readMotionChoice() === "still" && !osReducesMotion()), () => { stillCode = null; });
}

// Mirrors the mode onto <html data-effects> so CSS-only consumers follow.
// (layMotionRoot lays it on every page too, with data-reduced-motion.)
export function useEffectsRoot() {
  const mode = useEffectsMode();
  useEffect(() => {
    document.documentElement.dataset.effects = mode;
  }, [mode]);
}

// The your-turn chime: a short sting and a gold pulse on the composer when
// the initiative lands on you (docs/vtt-parity-implementation-plan.md
// section 4.3). On by default; a per-device preference like the rest.
const CHIME_KEY = "odm:turnChime";
const CHIME_EVENT = "odm-turn-chime-pref";
let chimeCache: boolean | null = null;

export function readTurnChime(): boolean {
  if (typeof window === "undefined") {
    return true;
  }
  if (chimeCache === null) {
    chimeCache = readStored(CHIME_KEY) !== "off";
  }
  return chimeCache;
}

export function writeTurnChime(on: boolean) {
  writeStored(CHIME_KEY, on ? "on" : "off");
  chimeCache = null;
  window.dispatchEvent(new Event(CHIME_EVENT));
}

function subscribeTurnChime(listener: () => void) {
  const changed = () => {
    chimeCache = null;
    listener();
  };
  window.addEventListener(CHIME_EVENT, changed);
  window.addEventListener("storage", changed);
  return () => {
    window.removeEventListener(CHIME_EVENT, changed);
    window.removeEventListener("storage", changed);
  };
}

export function useTurnChime(): boolean {
  return useSyncExternalStore(subscribeTurnChime, readTurnChime, () => true);
}

// One query, kept (for the window it came from): hooks read it on every
// render, and its `matches` follows the device's setting by itself.
let reduce: MediaQueryList | null = null;
let reduceFor: Window | null = null;
function reduceQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  if (!reduce || reduceFor !== window) {
    reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    reduceFor = window;
  }
  return reduce;
}
function osReducesMotion(): boolean {
  return reduceQuery()?.matches ?? false;
}

// Reduced motion is the master switch: when the OS asks for it, or the
// reader picks Still, the board plays captions and ring changes only,
// whatever the effects mode says. Every script that asks whether to move
// asks here (scripts/test-display-prefs.mjs holds them to it), so Still
// reaches them as the device's setting does.
export function prefersReducedMotion(): boolean {
  return osReducesMotion() || readMotionChoice() === "still";
}

// Whether decorative motion should stand down right now: the OS asks for
// reduced motion, or this device is set to low effects. Read at the moment
// of the motion (a toss, a smooth scroll), so a change in Settings counts
// at once.
export function prefersStillMotion(): boolean {
  return prefersReducedMotion() || readEffectsMode() === "low";
}

// Haptics through the app shell when it offers them; a no-op on the web.
export function haptic(kind: "hit" | "crit" | "turn" | "tap") {
  try {
    window.odm?.haptic?.(kind);
  } catch {
    // The shell said it could and could not; nothing to do.
  }
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  layMotionRoot();
  reduceQuery()?.addEventListener?.("change", layMotionRoot);
  // Motion picked in another tab.
  window.addEventListener("storage", (event) => {
    if (event.key !== null && event.key !== KEY) return;
    modeCache = null;
    layMotionRoot();
  });
}
