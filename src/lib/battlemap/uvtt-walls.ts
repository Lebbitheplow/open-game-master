// The ground a Universal VTT file's lines describe (uvtt.ts reads the file).
//
// A UVTT wall is a LINE, drawn between two tiles. A wall here is a TILE. The
// lines are first laid onto the grid's own lines, then every region they
// close off is found, and only then does a line that has open ground on both
// sides take one of the two rows of tiles beside it.
//
// Doors and windows are not in the walls at all: the file leaves a gap there
// and lists each opening apart, as a portal with its two ends. Until those
// were read, the outside flooded in through the first window of any building
// and the import refused it, and no door ever landed.
//
// Pure, like uvtt.ts, so scripts/test-map-uvtt.mjs drives both.

import { TERRAIN } from "@/lib/battlemap/types";

export type LinePoint = { x: number; y: number };
export type Portal = { ends: [LinePoint, LinePoint] | null; position: LinePoint | null; door: boolean };

export type Ground = {
  tiles: string[];
  // Whether the ground outside the walls is somewhere to walk.
  open: boolean;
  doors: number;
  windows: number;
  // Openings with no open ground on one side of them: a window onto rock, a
  // door off the map.
  doorsLost: number;
  windowsLost: number;
  // Tiles that became wall because a line had open ground on both sides.
  thickened: number;
  // Stretches of wall, a tile each, with a passage one tile wide on both
  // sides: standing there would have closed one of them.
  wallsLost: number;
};

// What stands on a grid line; 0 is nothing.
const WALL = 1;
const WINDOW = 2;
const DOOR = 3;

// A share of the drawn walls with open air on both sides, past which the
// outside is ground the drawing goes on into: fences, a yard, a dungeon whose
// passages run off the page.
const LOOSE_WALLS = 0.25;
// This many closed shapes with no way into any of them, in a file without one
// door or window, are the outlines of rocks in a field and not rooms.
const ROCK_OUTLINES = 3;
// A closed shape this small with no way in is a pillar, not a room.
const PILLAR_TILES = 4;

// The grid's own lines. "v" is the line x beside row y, between tiles
// (x-1, y) and (x, y); "h" is the line y above column x, between (x, y-1) and
// (x, y).
type Lines = { width: number; height: number; v: Uint8Array; h: Uint8Array };
type Edge = { across: "v" | "h"; x: number; y: number };

export type WallTrace = Lines & { work: number };

export function newTrace(width: number, height: number): WallTrace {
  return { width, height, v: new Uint8Array((width + 1) * height), h: new Uint8Array(width * (height + 1)), work: 0 };
}

const vAt = (lines: Lines, x: number, y: number) => y * (lines.width + 1) + x;
const hAt = (lines: Lines, x: number, y: number) => y * lines.width + x;

function read(lines: Lines, edge: Edge): number {
  return edge.across === "v" ? lines.v[vAt(lines, edge.x, edge.y)] : lines.h[hAt(lines, edge.x, edge.y)];
}

function write(lines: Lines, edge: Edge, kind: number) {
  if (edge.across === "v") lines.v[vAt(lines, edge.x, edge.y)] = kind;
  else lines.h[hAt(lines, edge.x, edge.y)] = kind;
}

// The stretch of the segment a-b that lies inside the box [minX, maxX] x
// [minY, maxY], as the fractions of the way from a to b where it enters and
// leaves (Liang-Barsky), or null when the segment misses the box.
function spanInBox(a: LinePoint, b: LinePoint, minX: number, minY: number, maxX: number, maxY: number): [number, number] | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let enter = 0;
  let leave = 1;
  for (const [p, q] of [
    [-dx, a.x - minX],
    [dx, maxX - a.x],
    [-dy, a.y - minY],
    [dy, maxY - a.y],
  ]) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > leave) return null;
      enter = Math.max(enter, t);
    } else {
      if (t < enter) return null;
      leave = Math.min(leave, t);
    }
  }
  return [enter, leave];
}

// The grid lines a segment runs along: a path from grid corner to grid
// corner, each the one nearest the segment there. Two segments that share an
// end share its corner, so a closed drawing stays closed however far off the
// grid it was drawn; a segment at a slant comes out as a staircase, the only
// thing a square grid can say about one. The turns it took are added to
// `work`, and stay within the board's size however far the segment runs.
function edgesAlong(trace: WallTrace, a: LinePoint, b: LinePoint): Edge[] {
  const { width, height } = trace;
  const edges: Edge[] = [];
  const vertical = (x: number, y: number) => {
    if (x >= 0 && x <= width && y >= 0 && y < height) edges.push({ across: "v", x, y });
  };
  const horizontal = (x: number, y: number) => {
    if (x >= 0 && x < width && y >= 0 && y <= height) edges.push({ across: "h", x, y });
  };
  const from = { x: Math.round(a.x), y: Math.round(a.y) };
  const to = { x: Math.round(b.x), y: Math.round(b.y) };
  if (from.x === to.x || from.y === to.y) {
    // Along one grid line, the common case by far, with nothing to sample.
    // Only the stretch over the board is walked.
    const upright = from.x === to.x;
    const [start, end] = upright ? [from.y, to.y] : [from.x, to.x];
    const last = Math.min(upright ? height : width, Math.max(start, end));
    for (let at = Math.max(0, Math.min(start, end)); at < last; at += 1) {
      if (upright) vertical(from.x, at);
      else horizontal(at, from.y);
      trace.work += 1;
    }
    return edges;
  }
  const steps = Math.max(2, Math.ceil(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) * 16));
  const span = spanInBox(a, b, -1, -1, width + 1, height + 1);
  if (!span) return edges;
  const corner = (step: number) => ({
    x: Math.round(a.x + ((b.x - a.x) * step) / steps),
    y: Math.round(a.y + ((b.y - a.y) * step) / steps),
  });
  // A step either side of the span, so rounding never drops its ends.
  const first = Math.max(1, Math.floor(span[0] * steps) - 1);
  const last = Math.min(steps, Math.ceil(span[1] * steps) + 1);
  let here = corner(first - 1);
  for (let step = first; step <= last; step += 1) {
    const next = corner(step);
    if (next.x !== here.x) horizontal(Math.min(here.x, next.x), here.y);
    if (next.y !== here.y) vertical(next.x, Math.min(here.y, next.y));
    here = next;
    trace.work += 1;
  }
  return edges;
}

export function traceWall(trace: WallTrace, a: LinePoint, b: LinePoint) {
  for (const edge of edgesAlong(trace, a, b)) write(trace, edge, WALL);
}

// Where a portal stands. One narrower than a tile can round to a single
// corner, the wall having closed over it; it takes the line nearest its
// middle.
function portalEdges(trace: WallTrace, ends: [LinePoint, LinePoint]): Edge[] {
  const [a, b] = ends;
  const along = edgesAlong(trace, a, b);
  if (along.length) return along;
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const flat = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const edge: Edge = flat
    ? { across: "h", x: Math.floor(middle.x), y: Math.round(middle.y) }
    : { across: "v", x: Math.round(middle.x), y: Math.floor(middle.y) };
  const inside = edge.x >= 0 && edge.y >= 0 && edge.x < trace.width + (flat ? 0 : 1) && edge.y < trace.height + (flat ? 1 : 0);
  return inside ? [edge] : [];
}

// The two tiles a grid line parts: before it (left or above) and after it.
// -1 is off the board.
function sides(lines: Lines, edge: Edge): [number, number] {
  const { width, height } = lines;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? -1 : y * width + x);
  return edge.across === "v" ? [at(edge.x - 1, edge.y), at(edge.x, edge.y)] : [at(edge.x, edge.y - 1), at(edge.x, edge.y)];
}

function onBorder(lines: Lines, tile: number): boolean {
  const x = tile % lines.width;
  const y = (tile - x) / lines.width;
  return x === 0 || y === 0 || x === lines.width - 1 || y === lines.height - 1;
}

function* allEdges(lines: Lines): Generator<Edge> {
  for (let x = 0; x <= lines.width; x += 1) for (let y = 0; y < lines.height; y += 1) yield { across: "v", x, y };
  for (let y = 0; y <= lines.height; y += 1) for (let x = 0; x < lines.width; x += 1) yield { across: "h", x, y };
}

// Which region each tile belongs to. Region 0 is everything reachable from
// off the board without crossing a line; the rest are closed off.
function regions(lines: Lines): { of: Int32Array; size: number[] } {
  const { width, height } = lines;
  const of = new Int32Array(width * height).fill(-1);
  const size: number[] = [0];
  const flood = (seeds: number[], region: number) => {
    const queue = seeds;
    while (queue.length) {
      const tile = queue.pop() as number;
      if (of[tile] !== -1) continue;
      of[tile] = region;
      size[region] += 1;
      const x = tile % width;
      const y = (tile - x) / width;
      if (x > 0 && !lines.v[vAt(lines, x, y)]) queue.push(tile - 1);
      if (x < width - 1 && !lines.v[vAt(lines, x + 1, y)]) queue.push(tile + 1);
      if (y > 0 && !lines.h[hAt(lines, x, y)]) queue.push(tile - width);
      if (y < height - 1 && !lines.h[hAt(lines, x, y + 1)]) queue.push(tile + width);
    }
  };
  const seeds: number[] = [];
  for (const edge of allEdges(lines)) {
    const [before, after] = sides(lines, edge);
    if ((before === -1 || after === -1) && !read(lines, edge)) seeds.push(Math.max(before, after));
  }
  flood(seeds, 0);
  for (let tile = 0; tile < of.length; tile += 1) {
    if (of[tile] !== -1) continue;
    size.push(0);
    flood([tile], size.length - 1);
  }
  return { of, size };
}

// A portal standing in a tile of rock between two rooms, the way a dungeon
// with walls a tile thick draws one: that tile is the door.
function thickDoorway(lines: Lines, of: Int32Array, portal: Portal): number | null {
  const at = portal.position;
  if (!at) return null;
  const x = Math.floor(at.x);
  const y = Math.floor(at.y);
  if (x < 0 || y < 0 || x >= lines.width || y >= lines.height) return null;
  const tile = y * lines.width + x;
  if (of[tile] !== 0) return null;
  const room = (inBoard: boolean, next: number) => inBoard && of[next] > 0;
  const throughX = room(x > 0, tile - 1) && room(x < lines.width - 1, tile + 1);
  const throughY = room(y > 0, tile - lines.width) && room(y < lines.height - 1, tile + lines.width);
  return throughX || throughY ? tile : null;
}

export function layGround(trace: WallTrace, portals: readonly Portal[]): Ground {
  const { width, height } = trace;
  // The regions are found with every opening shut: a door parts two rooms as
  // surely as the wall it stands in.
  const shut: Lines = { width, height, v: trace.v.slice(), h: trace.h.slice() };
  const stands = portals.map((portal) => (portal.ends ? portalEdges(trace, portal.ends) : []));
  for (const edge of stands.flat()) write(shut, edge, WALL);
  const { of, size } = regions(shut);

  const lines: Lines = { width, height, v: trace.v, h: trace.h };
  const thick = new Set<number>();
  const standing = portals.map((portal, index) => {
    const tile = portal.door ? thickDoorway(shut, of, portal) : null;
    if (tile === null) return stands[index];
    thick.add(tile);
    return [];
  });
  // Doors last, so a door drawn between two windows keeps its whole width.
  for (const door of [false, true]) {
    portals.forEach((portal, index) => {
      if (portal.door === door) for (const edge of standing[index]) write(lines, edge, door ? DOOR : WINDOW);
    });
  }

  const { solid, open } = solidRegions(lines, of, size, portals.length > 0);
  const tiles = Array.from(of, (region) => (solid.has(region) ? TERRAIN.wall : TERRAIN.floor) as string);
  // The border is the edge of the world, not scenery: the fog projection and
  // the movement code both assume a token cannot walk off it, which is the
  // same promise the generator makes (src/lib/battlemap/generate.ts).
  for (let x = 0; x < width; x += 1) tiles[x] = tiles[(height - 1) * width + x] = TERRAIN.wall;
  for (let y = 0; y < height; y += 1) tiles[y * width] = tiles[y * width + width - 1] = TERRAIN.wall;

  let doors = 0;
  for (const tile of thick) {
    const across = [tile - 1, tile + 1].every((next) => tiles[next] === TERRAIN.floor);
    const down = [tile - width, tile + width].every((next) => tiles[next] === TERRAIN.floor);
    if (tiles[tile] !== TERRAIN.wall || (!across && !down)) continue;
    tiles[tile] = TERRAIN.door;
    doors += 1;
  }
  const { thickened, wallsLost } = standLines(lines, of, tiles);
  closeCorners(lines, of, tiles);

  const wantedDoors = portals.filter((portal) => portal.door).length;
  let windows = 0;
  portals.forEach((portal, index) => {
    const wanted = portal.door ? TERRAIN.door : TERRAIN.lowwall;
    const landed = standing[index].some((edge) => sides(lines, edge).some((tile) => tile >= 0 && tiles[tile] === wanted));
    if (!landed) return;
    if (portal.door) doors += 1;
    else windows += 1;
  });
  return {
    tiles,
    open,
    doors,
    windows,
    doorsLost: wantedDoors - doors,
    windowsLost: portals.length - wantedDoors - windows,
    thickened,
    wallsLost,
  };
}

// Which regions are rock, and whether the outside is one of them.
function solidRegions(lines: Lines, of: Int32Array, size: number[], portals: boolean): { solid: Set<number>; open: boolean } {
  let doorOut = false;
  let loose = 0;
  let walls = 0;
  const neighbours = size.map(() => new Set<number>());
  const entered = new Set<number>();
  for (const edge of allEdges(lines)) {
    const kind = read(lines, edge);
    if (!kind) continue;
    const pair = sides(lines, edge);
    const [a, b] = pair.map((tile) => (tile < 0 ? 0 : of[tile]));
    walls += 1;
    if (a === b) {
      if (a === 0) loose += 1;
      continue;
    }
    neighbours[a].add(b);
    neighbours[b].add(a);
    if (kind === WALL) continue;
    entered.add(a).add(b);
    // A door onto the board's edge leads off the map, not to ground on it.
    if (kind === DOOR && pair.some((tile) => tile >= 0 && of[tile] === 0 && !onBorder(lines, tile))) doorOut = true;
  }
  const closed = size.map((_, region) => region).slice(1);
  // Alone: nothing but the outside touches it.
  const alone = (region: number) => neighbours[region].size === 1 && neighbours[region].has(0);
  const outlines = !portals && closed.filter((region) => neighbours[region].has(0)).length >= ROCK_OUTLINES;
  const ground = of.some((region, tile) => region === 0 && !onBorder(lines, tile));
  const open = ground && (doorOut || outlines || loose > walls * LOOSE_WALLS);
  const solid = new Set<number>();
  if (!open) solid.add(0);
  for (const region of closed) {
    if (entered.has(region)) continue;
    // No way in. In open country that is a rock, a hedge or a roofed house.
    // Inside a dungeon only a pillar is taken for one: a larger sealed room
    // is as likely to be a secret one, and the GM needs its floor.
    const pillar = size[region] <= PILLAR_TILES && neighbours[region].size === 1 && !(neighbours[region].has(0) && !open);
    if (pillar || (open && (outlines || alone(region)))) solid.add(region);
  }
  return { solid, open };
}

const isOpen = (tile: string) => tile === TERRAIN.floor;

// Every line with open ground on both sides takes the row of tiles on one of
// them. A room loses a row before a passage is closed: the side with the more
// ground across it gives the tile, and a line with single-file passages on
// both sides is left out and counted.
function standLines(lines: Lines, of: Int32Array, tiles: string[]): { thickened: number; wallsLost: number } {
  const { width, height } = lines;
  // The tile either side of a door, which has to stay walkable.
  const kept = new Set<number>();
  // Open tiles in a row from this one away from the line, before a wall.
  const depth = (tile: number, edge: Edge, side: 0 | 1): number => {
    let count = 0;
    let line = edge.across === "v" ? edge.x : edge.y;
    let here = tile;
    const by = (side === 0 ? -1 : 1) * (edge.across === "v" ? 1 : width);
    while (isOpen(tiles[here])) {
      count += 1;
      line += side === 0 ? -1 : 1;
      if (line <= 0 || line >= (edge.across === "v" ? width : height)) break;
      if (read(lines, edge.across === "v" ? { ...edge, x: line } : { ...edge, y: line })) break;
      here += by;
    }
    return count;
  };
  let thickened = 0;
  let wallsLost = 0;
  for (const run of runsOf(lines)) {
    const cells = run
      .map((edge) => ({ edge, pair: sides(lines, edge) }))
      .filter(({ pair }) => pair.every((tile) => tile >= 0 && tiles[tile] !== TERRAIN.wall));
    // One side for the whole run where it can be, so a wall stays straight.
    const room = ([0, 1] as const).map((side) => {
      const depths = cells.map(({ edge, pair }) => (kept.has(pair[side]) ? 0 : depth(pair[side], edge, side)));
      return {
        side,
        tight: depths.filter((value) => value < 2).length,
        outside: cells.filter(({ pair }) => of[pair[side]] === 0).length,
        least: Math.min(...depths),
      };
    });
    room.sort((a, b) => a.tight - b.tight || b.outside - a.outside || b.least - a.least);
    for (const { edge, pair } of cells) {
      if (!pair.every((tile) => isOpen(tiles[tile]))) continue;
      const side = room.map((entry) => entry.side).find((at) => !kept.has(pair[at]) && depth(pair[at], edge, at) >= 2);
      if (side === undefined) {
        wallsLost += 1;
        continue;
      }
      const kind = read(lines, edge);
      tiles[pair[side]] = kind === DOOR ? TERRAIN.door : kind === WINDOW ? TERRAIN.lowwall : TERRAIN.wall;
      thickened += 1;
      if (kind !== DOOR) continue;
      const beyond = pair[side] + (side === 0 ? -1 : 1) * (edge.across === "v" ? 1 : width);
      kept.add(pair[side === 0 ? 1 : 0]).add(beyond);
    }
  }
  return { thickened, wallsLost };
}

// The straight stretches of line, those with a door in them first (a door
// needs both its sides clear, so it chooses before anything else does), then
// the longest.
function runsOf(lines: Lines): Edge[][] {
  const runs: Edge[][] = [];
  let run: Edge[] = [];
  for (const edge of allEdges(lines)) {
    const last = run[run.length - 1];
    const goesOn = last && last.across === edge.across && (edge.across === "v" ? last.x === edge.x && last.y + 1 === edge.y : last.y === edge.y && last.x + 1 === edge.x);
    if (!goesOn && run.length) {
      runs.push(run);
      run = [];
    }
    if (read(lines, edge)) run.push(edge);
  }
  if (run.length) runs.push(run);
  const hasDoor = new Map(runs.map((entry) => [entry, entry.some((edge) => read(lines, edge) === DOOR)]));
  return runs.sort((a, b) => Number(hasDoor.get(b)) - Number(hasDoor.get(a)) || b.length - a.length);
}

// Creatures step diagonally past a corner (movement.ts), so where a wall
// turns, the two open tiles it parts must not be left touching there. The one
// outside is filled, or the one with less open ground about it.
function closeCorners(lines: Lines, of: Int32Array, tiles: string[]) {
  const { width, height } = lines;
  const about = (tile: number) =>
    [-width - 1, -width, -width + 1, -1, 1, width - 1, width, width + 1].filter((by) => isOpen(tiles[tile + by] ?? "")).length;
  const besideDoor = (tile: number) => [-width, -1, 1, width].some((by) => tiles[tile + by] === TERRAIN.door);
  for (let y = 1; y < height; y += 1) {
    for (let x = 1; x < width; x += 1) {
      const above = read(lines, { across: "v", x, y: y - 1 });
      const below = read(lines, { across: "v", x, y });
      const left = read(lines, { across: "h", x: x - 1, y });
      const right = read(lines, { across: "h", x, y });
      const [nw, ne, sw, se] = [(y - 1) * width + x - 1, (y - 1) * width + x, y * width + x - 1, y * width + x];
      // Only where the other two tiles are both closed: with one of them open
      // the pair is parted by a wall that was left out on purpose.
      const pairs: Array<[number, number, boolean]> = [
        [nw, se, Boolean((above || right) && (left || below)) && !isOpen(tiles[ne]) && !isOpen(tiles[sw])],
        [ne, sw, Boolean((above || left) && (right || below)) && !isOpen(tiles[nw]) && !isOpen(tiles[se])],
      ];
      for (const [a, b, parted] of pairs) {
        if (!parted || !isOpen(tiles[a]) || !isOpen(tiles[b])) continue;
        const [first, second] = [a, b].sort(
          (p, q) => Number(besideDoor(p)) - Number(besideDoor(q)) || Number(of[q] === 0) - Number(of[p] === 0) || about(p) - about(q),
        );
        tiles[besideDoor(first) ? second : first] = TERRAIN.wall;
      }
    }
  }
}
