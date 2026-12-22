// What a die sounds like as it lands: a short click, louder and brighter the
// harder it hit, higher when it struck another die than when it struck the
// felt. The tray (DiceOverlay.tsx) reports the collisions of the throw on
// screen, so the clatter is the dice the table is watching; the sound itself
// is dice-sound.ts. Pure, for scripts/test-dice-sound.mjs.

export type DieHit = {
  // The tray's own units a second; a hard throw lands at some 8000.
  speed: number;
  against: "table" | "die";
  // 0 to 1, drawn by the caller, so no two clicks are the same.
  chance: number;
};

export type DieClick = { gain: number; frequency: number; seconds: number };

// Below this a die is settling, not landing.
const SPEED_FLOOR = 250;
const SPEED_FULL = 8000;
// A handful of dice reports dozens of touches in one frame. Clicks closer
// than this run into a buzz.
const GAP_MS = 28;

// The click for a hit, or null when it is too soft or too soon to be heard.
// `volume` is the listener's own sound level, 0 to 1.
export function dieClick(hit: DieHit, volume: number, now: number, last: number): DieClick | null {
  if (!(volume > 0) || !(hit.speed >= SPEED_FLOOR) || now - last < GAP_MS) return null;
  const force = Math.min(1, hit.speed / SPEED_FULL);
  const base = hit.against === "die" ? 2900 : 1500;
  return {
    // Squared: loudness is heard in steps of that kind, and a soft roll at
    // the end of a throw should tick rather than knock.
    gain: 0.5 * volume * (0.12 + 0.88 * force * force),
    frequency: base * (0.85 + 0.3 * hit.chance) * (0.9 + 0.2 * force),
    seconds: hit.against === "die" ? 0.045 : 0.07,
  };
}
