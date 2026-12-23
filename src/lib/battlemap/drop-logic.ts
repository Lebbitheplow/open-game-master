import { footprintTiles, type Footprint } from "@/lib/battlemap/footprint";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { TERRAIN, inBounds, isDrop, tileIndex, type XY } from "@/lib/battlemap/types";

// The drop a chasm opens (TERRAIN.chasm): how deep it is and who is over it.
// Pure, for scripts/test-mirror-canyon.mjs; src/lib/dm/drops.ts makes them
// fall.

// How deep a chasm is when its map does not say: deep enough to take a
// creature out of the fight, and 10d6 falling damage (SRD 5.1, Falling).
// A drop a creature can climb out of mid-fight is climb ground, not a chasm.
export const DEFAULT_DROP_FEET = 100;
// Falling damage stops growing at 200 feet (20d6); a GM may still say the
// canyon is deeper.
export const MAX_DROP_FEET = 1000;
export const MIN_DROP_FEET = 10;

// A depth in whole feet, or null for the default.
export function normalizeDropFeet(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") {
    return null;
  }
  const feet = Math.round(Number(raw));
  if (!Number.isFinite(feet)) {
    return null;
  }
  return Math.min(MAX_DROP_FEET, Math.max(MIN_DROP_FEET, feet));
}

export function dropFeetOf(map: { dropFeet?: number | null }): number {
  return map.dropFeet ?? DEFAULT_DROP_FEET;
}

// Whether a painted or engine terrain has a drop at all: every drop rule is
// skipped on a map without one.
export function hasDrop(terrain: string): boolean {
  return terrain.includes(TERRAIN.chasm);
}

// Whether a creature of this footprint standing at `at` is over the drop: half
// or more of its space is open air. A Large creature with two feet on the rim
// hangs on; one pushed three squares out does not.
export function overDrop(terrain: string, width: number, height: number, at: XY, footprint: Footprint = 1): boolean {
  return mostlyOver(terrain, width, height, at, footprint, isDrop);
}

// The same measure over a pit.
export function inPit(terrain: string, width: number, height: number, at: XY, footprint: Footprint = 1): boolean {
  return mostlyOver(terrain, width, height, at, footprint, (ch) => ch === TERRAIN.pit);
}

// What the next square of a push does to a creature: it goes no farther once
// it is out over the drop or in a pit it was not in, and one already down a
// pit is only shoved along its floor, held by the wall.
export function pushedOnto(terrain: string, width: number, height: number, at: XY, next: XY, footprint: Footprint): "wall" | "falls" | "on" {
  const down = inPit(terrain, width, height, at, footprint);
  const below = inPit(terrain, width, height, next, footprint);
  if (down) {
    return below ? "on" : "wall";
  }
  return below || overDrop(terrain, width, height, next, footprint) ? "falls" : "on";
}

function mostlyOver(terrain: string, width: number, height: number, at: XY, footprint: Footprint, is: (ch: string) => boolean): boolean {
  let squares = 0;
  let open = 0;
  for (const tile of footprintTiles(at, footprint)) {
    if (!inBounds(width, height, tile.x, tile.y)) {
      continue;
    }
    squares += 1;
    if (is(terrain[tileIndex(width, tile.x, tile.y)] ?? "")) {
      open += 1;
    }
  }
  return squares > 0 && open * 2 >= squares;
}

// What holds a creature up over the drop without a flying token: Levitate
// holds it where it is. Fly and the rest set the token flying and are read
// from it; Feather Fall only slows a fall, and answers it (last-hit.ts
// openFall) rather than stopping it.
export function heldAloft(conditions: readonly string[]): boolean {
  return conditions.some((entry) => isConditionNamed(entry, "levitate", "levitating"));
}
