// Throwing a digital die: the player drags the die on their roll card and
// lets it go. Whether that was a throw, and where the die flies, is decided
// here from the pointer's path, so scripts/test-dice-throw.mjs can drive it;
// the component that follows the pointer is src/components/dice/ThrowDie.tsx.
//
// A throw only releases the roll. The server draws every number, as it does
// for the Roll button and for a shake: nothing about the gesture reaches it.

export type ThrowSample = { x: number; y: number; at: number };

export type ThrowRelease = {
  // Let go as a throw: the roll is released.
  thrown: boolean;
  // The pointer's velocity as it let go, in pixels per millisecond.
  vx: number;
  vy: number;
  speed: number;
  // How far from where it was picked up the die was let go, in pixels.
  distance: number;
};

// A flick: this fast as it leaves the hand, however short the drag.
export const THROW_MIN_SPEED = 0.4;
// Or carried: let go this far from its well, however slowly. Wider than the
// die itself, so setting it back down beside the well is not a throw.
export const THROW_MIN_DISTANCE = 96;
// Less than this is a press, not a drag: the die never left the well.
export const THROW_SLOP = 8;
// The stretch of the path the release speed is read from. A hand slows to a
// stop before letting go of something it is only putting down.
export const THROW_SPEED_WINDOW_MS = 90;

export function judgeRelease(samples: readonly ThrowSample[]): ThrowRelease {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || !last) {
    return { thrown: false, vx: 0, vy: 0, speed: 0, distance: 0 };
  }
  const distance = Math.hypot(last.x - first.x, last.y - first.y);
  // The oldest sample still inside the window: the speed over the last
  // moments of the drag, not over the whole of it.
  let from = last;
  for (const sample of samples) {
    if (last.at - sample.at <= THROW_SPEED_WINDOW_MS) {
      from = sample;
      break;
    }
  }
  const elapsed = last.at - from.at;
  const vx = elapsed > 0 ? (last.x - from.x) / elapsed : 0;
  const vy = elapsed > 0 ? (last.y - from.y) / elapsed : 0;
  const speed = Math.hypot(vx, vy);
  const thrown = distance >= THROW_SLOP && (speed >= THROW_MIN_SPEED || distance >= THROW_MIN_DISTANCE);
  return { thrown, vx, vy, speed, distance };
}

export type ThrowFlight = {
  // How far the die travels after it leaves the hand, in pixels.
  dx: number;
  dy: number;
  // Whole turns it spins on the way, signed by the way it was thrown.
  turns: number;
  ms: number;
};

export const THROW_FLIGHT_MS = 420;
const FLIGHT_MIN = 140;
const FLIGHT_MAX = 520;

// Where a thrown die goes: on along the way it was moving, farther for a
// harder throw. A die carried and let go at rest is tossed up the screen,
// toward the table.
export function throwFlight(release: ThrowRelease): ThrowFlight {
  const moving = release.speed > 0.05;
  const ux = moving ? release.vx / release.speed : 0;
  const uy = moving ? release.vy / release.speed : -1;
  const reach = Math.max(FLIGHT_MIN, Math.min(FLIGHT_MAX, release.speed * 380));
  const spin = Math.max(1, Math.min(3, Math.round(release.speed * 2)));
  return {
    dx: ux * reach,
    dy: uy * reach,
    turns: ux < 0 ? -spin : spin,
    ms: THROW_FLIGHT_MS,
  };
}
