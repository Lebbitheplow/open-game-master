import { computeFov } from "@/lib/battlemap/los";
import {
  ENGINE_GROUND,
  TERRAIN,
  blocksMoveFor,
  chebyshev,
  inBounds,
  isMirror,
  isUnseen,
  tileIndex,
  type XY,
} from "@/lib/battlemap/types";

// What a party knows of the unseen platforms and walls a GM painted, and
// what it sees in the mirrors (docs/mirror-canyon-audit-2026-12-13.md).
//
// The engine runs the true ground (scene.ts effectiveTerrain). A party plans
// its walks on the ground it knows: an unseen platform it has not found is
// the drop to it, an unseen wall is the ground around it. The server then
// walks the true ground, so an unseen wall stops the walk where it stands
// and a step onto what looked like the drop either finds a platform or
// falls (src/lib/dm/drops.ts). Lit squares, their costs and the board a
// player is drawn all come from the known ground, so none of them gives an
// unseen square away.
//
// Pure by design, for scripts/test-mirror-canyon.mjs.

// Whether a painted terrain holds anything this module has a say in.
export function hasUnseen(drawn: string): boolean {
  return drawn.includes(TERRAIN.platform) || drawn.includes(TERRAIN.unseenwall);
}

export function hasMirrors(drawn: string): boolean {
  return drawn.includes(TERRAIN.mirrorwall) || drawn.includes(TERRAIN.mirrorpool);
}

const NEIGHBOURS: ReadonlyArray<readonly [number, number]> = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];

// What an unseen wall looks like before it is found: the ground around it.
// Each run of unseen walls takes the ground most of its neighbours show, an
// unseen platform counting as the drop it looks like, so a wall hung in the
// canyon's air looks like the canyon and one across a corridor looks like
// the corridor's floor. Walls and mirrors around it are no ground to copy.
export function apparentWalls(drawn: string, width: number, height: number): Map<number, string> {
  const out = new Map<number, string>();
  const seen = new Set<number>();
  for (let start = 0; start < drawn.length; start += 1) {
    if (drawn[start] !== TERRAIN.unseenwall || seen.has(start)) {
      continue;
    }
    const run: number[] = [];
    const votes = new Map<string, number>();
    const queue = [start];
    seen.add(start);
    while (queue.length) {
      const index = queue.pop() as number;
      run.push(index);
      const x = index % width;
      const y = Math.floor(index / width);
      for (const [dx, dy] of NEIGHBOURS) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inBounds(width, height, nx, ny)) {
          continue;
        }
        const next = tileIndex(width, nx, ny);
        const ch = drawn[next];
        if (ch === TERRAIN.unseenwall) {
          if (!seen.has(next)) {
            seen.add(next);
            queue.push(next);
          }
          continue;
        }
        const looks = ch === TERRAIN.platform ? TERRAIN.chasm : ch;
        if (looks === TERRAIN.wall || looks === TERRAIN.mirrorwall || looks === TERRAIN.door || looks === TERRAIN.lowwall) {
          continue;
        }
        votes.set(looks, (votes.get(looks) ?? 0) + 1);
      }
    }
    // The most votes; a tie goes to the drop, then to clear ground.
    let best: string = TERRAIN.floor;
    let most = 0;
    for (const [ch, count] of votes) {
      if (count > most || (count === most && ch === TERRAIN.chasm)) {
        best = ch;
        most = count;
      }
    }
    for (const index of run) {
      out.set(index, best);
    }
  }
  return out;
}

// The squares a party has found that are still unseen ones on the GM's
// drawing: a found square the GM has since painted over is forgotten.
export function normalizeFound(raw: unknown, drawn: string): number[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out = new Set<number>();
  for (const entry of raw) {
    const index = Number(entry);
    if (Number.isInteger(index) && index >= 0 && index < drawn.length && isUnseen(drawn[index])) {
      out.add(index);
    }
  }
  return [...out].sort((a, b) => a - b);
}

type Ground = { engine: string; drawn: string; width: number; height: number; found: ReadonlySet<number> };

// Where the engine still runs a painted square as what the GM painted: a
// spell's wall laid over it (zones.ts withZoneWalls) or an opened door is
// the engine's own business, and the party sees what the engine runs there.
function stillPainted(engine: string, drawn: string, index: number): boolean {
  const ch = drawn[index];
  return (ENGINE_GROUND[ch] ?? ch) === engine[index];
}

// The ground a party plans on: the engine's, with every unseen square it has
// not found turned into what it looks like.
export function knownTerrain(ground: Ground): string {
  if (!hasUnseen(ground.drawn)) {
    return ground.engine;
  }
  const looks = apparentWalls(ground.drawn, ground.width, ground.height);
  const tiles = ground.engine.split("");
  for (let index = 0; index < tiles.length; index += 1) {
    const ch = ground.drawn[index];
    if (!isUnseen(ch) || ground.found.has(index) || !stillPainted(ground.engine, ground.drawn, index)) {
      continue;
    }
    tiles[index] = ch === TERRAIN.platform ? TERRAIN.chasm : (looks.get(index) ?? TERRAIN.floor);
  }
  return tiles.join("");
}

// The ground a player's board is drawn from: the known ground, with what the
// party has found and every mirror drawn as itself, so the board can paint a
// glass platform, a shimmering wall and a mirror's sheen. Nothing in it
// decides a rule.
export function shownTerrain(ground: Ground): string {
  if (!hasUnseen(ground.drawn) && !hasMirrors(ground.drawn)) {
    return ground.engine;
  }
  const tiles = knownTerrain(ground).split("");
  for (let index = 0; index < tiles.length; index += 1) {
    const ch = ground.drawn[index];
    if (!stillPainted(ground.engine, ground.drawn, index)) {
      continue;
    }
    if (isMirror(ch) || (isUnseen(ch) && ground.found.has(index))) {
      tiles[index] = ch;
    }
  }
  return tiles.join("");
}

// Sight passes an unseen wall (it blocks no line, as a wall of force does
// not): the engine's rock goes back to the ground it looks like.
export function seeThroughUnseenWalls(sight: string, drawn: string, width: number, height: number): string {
  if (!drawn.includes(TERRAIN.unseenwall) || sight.length !== drawn.length) {
    return sight;
  }
  const looks = apparentWalls(drawn, width, height);
  const tiles = sight.split("");
  for (const [index, ch] of looks) {
    if (tiles[index] === TERRAIN.wall) {
      tiles[index] = ch;
    }
  }
  return tiles.join("");
}

// The squares a walk may be lit on: those the walker has explored, and the
// first one past them. The rules let anyone walk into the dark, so the next
// step is always offered, and each one taken shows more. Lit any farther,
// the squares drew the rooms nobody had seen: on a scene, which rations no
// movement, the whole floor of the place.
export function stepsInto<T extends readonly [number, ...unknown[]]>(explored: ReadonlySet<number>, width: number, height: number, squares: T[]): T[] {
  return squares.filter(([index]) => {
    if (explored.has(index)) {
      return true;
    }
    const x = index % width;
    const y = Math.floor(index / width);
    return NEIGHBOURS.some(([dx, dy]) => inBounds(width, height, x + dx, y + dy) && explored.has(tileIndex(width, x + dx, y + dy)));
  });
}

// Someone looking: where they stand, the squares they see, and how far their
// darkvision reaches.
export type Looker = { x: number; y: number; visible: ReadonlySet<number>; darkvision: number; truesight?: number; seesInvisible?: boolean };

// The unseen squares a party's eyes find on this look: what a mirror it sees
// shows, what truesight or See Invisibility shows directly. A mirror shows
// what lies in its own line of sight, and the square shown must be lit, or
// within the looker's darkvision by the whole way the light travels (to the
// mirror and on to the square).
export function sightFinds(input: {
  drawn: string;
  // Sight terrain: what stops a line (unseen walls already see-through).
  sight: string;
  width: number;
  height: number;
  lit: ReadonlySet<number>;
  lookers: Looker[];
  found: ReadonlySet<number>;
}): number[] {
  const { drawn, sight, width, height, lit, lookers, found } = input;
  const unseen: number[] = [];
  const mirrors: number[] = [];
  for (let index = 0; index < drawn.length; index += 1) {
    if (isUnseen(drawn[index]) && !found.has(index)) {
      unseen.push(index);
    } else if (isMirror(drawn[index])) {
      mirrors.push(index);
    }
  }
  if (!unseen.length || !lookers.length) {
    return [];
  }
  const out = new Set<number>();
  const at = (index: number): XY => ({ x: index % width, y: Math.floor(index / width) });
  const mirrorSight = new Map<number, Set<number>>();
  const fromMirror = (index: number): Set<number> => {
    let seen = mirrorSight.get(index);
    if (!seen) {
      // The mirror's own face is where its line starts: a polished wall is
      // still a wall to every line but its own.
      const tiles = sight.split("");
      tiles[index] = TERRAIN.floor;
      const spot = at(index);
      seen = computeFov(tiles.join(""), width, height, spot.x, spot.y, Math.max(width, height));
      mirrorSight.set(index, seen);
    }
    return seen;
  };
  for (const looker of lookers) {
    for (const square of unseen) {
      const spot = at(square);
      const distance = chebyshev(looker.x, looker.y, spot.x, spot.y);
      if (looker.visible.has(square) && ((looker.truesight ?? 0) >= distance || looker.seesInvisible)) {
        out.add(square);
      }
    }
    for (const mirror of mirrors) {
      if (!looker.visible.has(mirror)) {
        continue;
      }
      const face = at(mirror);
      const toMirror = chebyshev(looker.x, looker.y, face.x, face.y);
      const shown = fromMirror(mirror);
      for (const square of unseen) {
        if (out.has(square) || !shown.has(square)) {
          continue;
        }
        const spot = at(square);
        const travelled = toMirror + chebyshev(face.x, face.y, spot.x, spot.y);
        if (lit.has(square) || travelled <= looker.darkvision) {
          out.add(square);
        }
      }
    }
  }
  return [...out];
}

// The unseen squares within reach of a hand (or a pole): what the Search
// action feels out.
export function withinReach(drawn: string, width: number, height: number, from: XY, tiles: number, found: ReadonlySet<number>): number[] {
  const out: number[] = [];
  for (let dy = -tiles; dy <= tiles; dy += 1) {
    for (let dx = -tiles; dx <= tiles; dx += 1) {
      const x = from.x + dx;
      const y = from.y + dy;
      if (!inBounds(width, height, x, y)) {
        continue;
      }
      const index = tileIndex(width, x, y);
      if (isUnseen(drawn[index]) && !found.has(index)) {
        out.push(index);
      }
    }
  }
  return out;
}

// A walk planned on the known ground, taken on the true ground: it stops on
// the square before the first one the true ground refuses (an unseen wall
// walked or flown into), which is found by the bump. Every unseen platform
// stood on along the way is found too.
export function walkTrueGround(input: {
  engine: string;
  drawn: string;
  width: number;
  path: XY[];
  flying: boolean;
}): { walked: XY[]; bumped: XY | null; felt: number[] } {
  const walked: XY[] = [];
  const felt: number[] = [];
  for (const step of input.path) {
    const index = tileIndex(input.width, step.x, step.y);
    if (blocksMoveFor(input.engine[index] ?? TERRAIN.wall, input.flying) && input.drawn[index] === TERRAIN.unseenwall) {
      felt.push(index);
      return { walked, bumped: step, felt };
    }
    if (input.drawn[index] === TERRAIN.platform && !input.flying) {
      felt.push(index);
    }
    walked.push(step);
  }
  return { walked, bumped: null, felt };
}
