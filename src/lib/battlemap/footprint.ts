// How many squares a creature takes up. A Large ogre is two by two and
// cannot squeeze down a one-tile corridor; the pathfinder, the projection
// and the renderer all ask this module rather than each guessing from the
// size word. Pure and dependency-free.

import { blocksMove, isDrop, tileAt, tileIndex, type XY } from "@/lib/battlemap/types";

export type Footprint = 1 | 2 | 3 | 4;

export function footprintForSize(size: string | undefined | null): Footprint {
  switch ((size ?? "").trim().toLowerCase()) {
    case "large":
      return 2;
    case "huge":
      return 3;
    case "gargantuan":
      return 4;
    default:
      return 1;
  }
}

// The squares an enemy's token fills: its own size, or its mount's while it
// rides one, since the pair stands on the rider's token in the mount's space
// (issue 1055, ruling 1; EncounterEnemy.pairSize).
export function enemyFootprint(enemy: { stats: { size?: string }; pairSize?: string } | null | undefined): Footprint {
  return footprintForSize(enemy?.pairSize ?? enemy?.stats.size);
}

// The squares a character's token fills: one, or their mount's space while
// they ride, since the pair stands on the rider's token (issue 1055: "A Large
// horse that fills one square is wrong the same way"). A pony under a
// halfling is Medium and still one square.
export function riderFootprint(mount: { size?: string } | null | undefined): Footprint {
  return footprintForSize(mount?.size);
}

// The top-left squares a space of this size can have and still cover the
// square `at`, nearest first: `at` itself, then the ones up and to the left.
// Where a token that grows (a rider mounting) may come to stand without the
// creature on it leaving its square.
export function anchorsCovering(at: XY, footprint: Footprint): XY[] {
  const anchors: XY[] = [];
  for (let dy = 0; dy < footprint; dy += 1) {
    for (let dx = 0; dx < footprint; dx += 1) {
      anchors.push({ x: at.x - dx, y: at.y - dy });
    }
  }
  return anchors.sort((a, b) => at.x - a.x + (at.y - a.y) - (at.x - b.x + (at.y - b.y)));
}

// The tiles a creature standing at (x, y) with this footprint occupies. The
// anchor is the top-left square; a footprint of 1 is the tile itself.
export function footprintTiles(at: XY, footprint: Footprint): XY[] {
  const tiles: XY[] = [];
  for (let dy = 0; dy < footprint; dy += 1) {
    for (let dx = 0; dx < footprint; dx += 1) {
      tiles.push({ x: at.x + dx, y: at.y + dy });
    }
  }
  return tiles;
}

export function footprintIndexes(width: number, at: XY, footprint: Footprint): number[] {
  return footprintTiles(at, footprint).map((tile) => tileIndex(width, tile.x, tile.y));
}

// How many of these squares a walk cut short may keep: up to the last one
// where its whole space is free, since passing through a friend's square is
// allowed and stopping in it is not. Zero: it stays where it set out.
export function stepsToRest(width: number, walked: readonly XY[], footprint: Footprint, taken: ReadonlySet<number>): number {
  let steps = walked.length;
  while (steps > 0 && footprintIndexes(width, walked[steps - 1], footprint).some((index) => taken.has(index))) {
    steps -= 1;
  }
  return steps;
}

// Whether every tile of the footprint is inside the map.
export function footprintFits(
  width: number,
  height: number,
  at: XY,
  footprint: Footprint,
): boolean {
  return at.x >= 0 && at.y >= 0 && at.x + footprint <= width && at.y + footprint <= height;
}

// The centre of a footprint in tile units, for drawing and for distance.
export function footprintCentre(at: XY, footprint: Footprint): XY {
  return { x: at.x + (footprint - 1) / 2, y: at.y + (footprint - 1) / 2 };
}

// Squares between two creatures of any size: the Chebyshev distance between
// the nearest squares each occupies, zero when they overlap. Anchor to anchor
// put a Large creature's far side two squares from a character standing
// against it, and refused the rapier (issue #186).
export function footprintDistance(a: XY, aFootprint: Footprint, b: XY, bFootprint: Footprint): number {
  const gap = (lo: number, loSize: number, hi: number, hiSize: number) =>
    Math.max(0, hi - (lo + loSize - 1), lo - (hi + hiSize - 1));
  return Math.max(gap(a.x, aFootprint, b.x, bFootprint), gap(a.y, aFootprint, b.y, bFootprint));
}

// The square of a footprint nearest to a point: where a sight line or a
// cover reading to a large creature is drawn to.
export function nearestFootprintTile(at: XY, footprint: Footprint, toward: XY): XY {
  const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
  return {
    x: clamp(toward.x, at.x, at.x + footprint - 1),
    y: clamp(toward.y, at.y, at.y + footprint - 1),
  };
}

// Which side of a creature's space another creature lies on, per axis: -1
// before it, 0 level with it, 1 past it. Two creatures flank a third when
// their sides are opposite: opposite edges or opposite corners of its space.
export function footprintSide(spot: XY, spotFootprint: Footprint, at: XY, footprint: Footprint): XY {
  const side = (lo: number, size: number, otherLo: number, otherSize: number) =>
    lo + size - 1 < otherLo ? -1 : lo > otherLo + otherSize - 1 ? 1 : 0;
  return {
    x: side(spot.x, spotFootprint, at.x, footprint),
    y: side(spot.y, spotFootprint, at.y, footprint),
  };
}

// Why a creature `footprint` squares a side cannot stand with its corner at
// `at`: a square of it off the board, on a wall, or in someone else's space
// (`occupied`, every other token's whole space). Null when it fits. A push
// or a throw that read the corner alone set a Large creature, or a rider on
// a Large mount, half inside whoever stood past its far squares.
//
// `forced`: a shove, a push, a pull or a throw, which may carry a creature
// out over the drop; it falls there (src/lib/dm/drops.ts). A creature placed
// of its own accord (a teleport beside an ally) never lands on open air.
export function spaceRefusal(
  board: { terrain: string; width: number; height: number },
  occupied: ReadonlySet<number>,
  at: XY,
  footprint: Footprint,
  forced = false,
): "edge" | "wall" | "taken" | null {
  const squares = footprintTiles(at, footprint);
  if (squares.some((square) => square.x < 0 || square.y < 0 || square.x >= board.width || square.y >= board.height)) {
    return "edge";
  }
  const solid = (ch: string) => blocksMove(ch) && !(forced && isDrop(ch));
  if (squares.some((square) => solid(tileAt(board.terrain, board.width, square.x, square.y)))) {
    return "wall";
  }
  return squares.some((square) => occupied.has(tileIndex(board.width, square.x, square.y))) ? "taken" : null;
}
