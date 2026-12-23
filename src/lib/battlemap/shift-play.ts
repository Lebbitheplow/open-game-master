import type { PartShift } from "@/lib/battlemap/view-parts";
import type { PartStyle } from "@/lib/battlemap/moving-parts";
import { TERRAIN, isOpening } from "@/lib/battlemap/types";

// What a board plays when its ground changes under everyone (moving parts,
// moving-parts.ts): which squares became something else between the terrain
// it last drew and the one it was just handed, and how. Pure: BoardShift.tsx
// draws it. Everything here is read off the viewer's own terrain, so it can
// show nothing their board does not already hold.

export type ShiftCell = {
  index: number;
  was: string;
  now: string;
  // The ground comes back over an opening rather than leaving one.
  shuts: boolean;
  // Milliseconds behind the first square.
  delay: number;
};

export type ShiftPlay = {
  key: string;
  style: PartStyle;
  cells: ShiftCell[];
  ride: PartShift["ride"];
};

// How long the slowest look takes, with the last square's delay: when the
// board may forget it.
export const SHIFT_MS = 1500;
const STAGGER_MS = 55;
const STAGGER_MAX = 520;

const open = (ch: string) => isOpening(ch) || ch === TERRAIN.water;

// The square nearest to a changed one that already was what it became: the
// board borrows its picture until the new one is painted. Null where the map
// has no such square.
export function borrowFrom(cell: ShiftCell, cells: readonly ShiftCell[], terrain: string, width: number): number | null {
  const changed = new Set(cells.map(({ index }) => index));
  const [x, y] = [cell.index % width, Math.floor(cell.index / width)];
  let best: number | null = null;
  let reach = Infinity;
  for (let index = 0; index < terrain.length; index += 1) {
    const away = Math.hypot((index % width) - x, Math.floor(index / width) - y);
    if (terrain[index] === cell.now && away < reach && !changed.has(index)) {
      best = index;
      reach = away;
    }
  }
  return best;
}

export function shiftPlay(
  before: { terrain: string; n: number },
  after: { terrain: string; width: number; shift: PartShift | null },
): ShiftPlay | null {
  const { terrain, width, shift } = after;
  if (before.terrain === terrain || before.terrain.length !== terrain.length) {
    return null;
  }
  const went = shift !== null && shift.n !== before.n;
  const cells: Omit<ShiftCell, "delay">[] = [];
  for (let index = 0; index < terrain.length; index += 1) {
    const was = before.terrain[index];
    const now = terrain[index];
    // Unexplored before or after: a square the party only now sees, or none.
    if (was === now || was === " " || now === " ") {
      continue;
    }
    // Without a part behind it the ground was painted, or a hidden square was
    // found, which have their own looks; only a hole opening is always seen
    // to open (a trap somebody set, set-traps.ts).
    if (went || now === TERRAIN.pit) {
      cells.push({ index, was, now, shuts: open(was) && !open(now) });
    }
  }
  if (!cells.length) {
    return null;
  }
  const at = (index: number) => [index % width, Math.floor(index / width)] as const;
  const middle = cells.reduce(([sx, sy], { index }) => [sx + at(index)[0] / cells.length, sy + at(index)[1] / cells.length], [0, 0]);
  const far = (index: number) => Math.hypot(at(index)[0] - middle[0], at(index)[1] - middle[1]);
  const nearest = Math.min(...cells.map((cell) => far(cell.index)));
  return {
    key: `${shift?.n ?? 0}:${cells[0].index}:${cells.length}`,
    style: went ? shift.style : "flip",
    ride: went ? shift.ride : null,
    // Outward from the middle, so a floor goes like a wave and not a blink.
    cells: cells.map((cell) => ({ ...cell, delay: Math.min(STAGGER_MAX, Math.round((far(cell.index) - nearest) * STAGGER_MS)) })),
  };
}
