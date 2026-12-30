import type { XY } from "@/lib/overworld/logic";
import { brushTiles, MAX_STROKES } from "@/lib/overworld/paint";
import { textKey } from "@/lib/language/text-logic";

// The kingdoms of a region map (issue 1590): which land each one holds, so
// the map can draw its border and its name and the GM can be told whose land
// the party stands on. A border line (features.ts) is only a line: nothing
// knows what is inside it.
//
// Kept as the terrain is, one character per tile, because the questions
// asked of it are the terrain's questions: what is under this tile, and what
// does this brush cover. A kingdom's id is that character. World facts like
// the roads and the labels, so every member sees them.
//
// Pure by design: the impure rim is src/lib/db/overworld.ts.

type T = (key: string, vars?: Record<string, string | number>) => string;

// `ruler` is the faction that rules the land (a faction's id), absent while
// nobody has said: the painted kingdom is the land itself, so who rules it
// is said here and no place entry is made for it. A place inside can name
// its own ruler, which wins there (src/lib/world/ruler-logic.ts).
// `rulerName` is only in what a screen is sent (src/lib/db/overworld.ts
// overworldView), never stored.
export type Kingdom = { id: string; name: string; color: string; ruler?: string; rulerName?: string };
// `grid` is "" until some land is claimed.
export type OverworldKingdoms = { list: Kingdom[]; grid: string };

export const NO_KINGDOM = ".";
const IDS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export const KINGDOM_LIMITS = { count: 40, nameLength: 60 } as const;

// Handed out in turn, so two kingdoms made one after the other never look
// alike. Kept away from the terrain's own greens and blues.
export const KINGDOM_COLORS = [
  "#e0564f",
  "#f0b429",
  "#a873e8",
  "#ff8a3d",
  "#e86fb4",
  "#3fc1b0",
  "#f4ead0",
  "#6f8cff",
  "#c98b5a",
  "#c7e04f",
  "#8f3f5c",
  "#7fd3f7",
] as const;

export const EMPTY_KINGDOMS: OverworldKingdoms = { list: [], grid: "" };

export function kingdomName(raw: unknown): string {
  return String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, KINGDOM_LIMITS.nameLength).trim();
}

function nextColor(list: readonly Kingdom[]): string {
  const used = new Set(list.map((kingdom) => kingdom.color));
  return KINGDOM_COLORS.find((color) => !used.has(color)) ?? KINGDOM_COLORS[list.length % KINGDOM_COLORS.length];
}

function colorOf(raw: unknown, list: readonly Kingdom[]): string {
  return typeof raw === "string" && /^#[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : nextColor(list);
}

function rulerOf(raw: unknown): { ruler?: string } {
  const ruler = typeof raw === "string" ? raw.trim().slice(0, 64) : "";
  return ruler ? { ruler } : {};
}

const blank = (width: number, height: number) => NO_KINGDOM.repeat(width * height);

// Anything in, kingdoms that fit this map out. Applied at every boundary: the
// stored row, a bundle and an Azgaar file. A grid of another size is not this
// map's, so it claims nothing; its kingdoms keep their names.
export function normalizeKingdoms(raw: unknown, width: number, height: number): OverworldKingdoms {
  const source = (raw ?? {}) as { list?: unknown; grid?: unknown };
  if (!Array.isArray(source.list)) {
    return EMPTY_KINGDOMS;
  }
  const list: Kingdom[] = [];
  for (const entry of source.list) {
    const kingdom = (entry ?? {}) as Partial<Record<keyof Kingdom, unknown>>;
    const name = kingdomName(kingdom.name);
    const id = typeof kingdom.id === "string" ? kingdom.id : "";
    if (!name || id.length !== 1 || !IDS.includes(id) || list.some((other) => other.id === id)) {
      continue;
    }
    list.push({ id, name, color: colorOf(kingdom.color, list), ...rulerOf(kingdom.ruler) });
    if (list.length >= KINGDOM_LIMITS.count) {
      break;
    }
  }
  if (!list.length) {
    return EMPTY_KINGDOMS;
  }
  if (typeof source.grid !== "string" || source.grid.length !== width * height) {
    return { list, grid: "" };
  }
  const known = new Set(list.map((kingdom) => kingdom.id));
  let held = false;
  let grid = "";
  for (const mark of source.grid) {
    const kept = known.has(mark) ? mark : NO_KINGDOM;
    held ||= kept !== NO_KINGDOM;
    grid += kept;
  }
  return { list, grid: held ? grid : "" };
}

// A new kingdom (no id), or a new name for one. `null` when it cannot be.
export function nameKingdom(
  kingdoms: OverworldKingdoms,
  input: { id?: string; name: string },
): OverworldKingdoms | null {
  const name = kingdomName(input.name);
  if (!name) {
    return null;
  }
  if (input.id) {
    return kingdoms.list.some((kingdom) => kingdom.id === input.id)
      ? { ...kingdoms, list: kingdoms.list.map((kingdom) => (kingdom.id === input.id ? { ...kingdom, name } : kingdom)) }
      : null;
  }
  const id = [...IDS].find((candidate) => !kingdoms.list.some((kingdom) => kingdom.id === candidate));
  if (!id || kingdoms.list.length >= KINGDOM_LIMITS.count) {
    return null;
  }
  return { ...kingdoms, list: [...kingdoms.list, { id, name, color: nextColor(kingdoms.list) }] };
}

// Who rules a kingdom's land: a faction's id, or "" for nobody said. `null`
// when the kingdom is no longer on the map.
export function ruleKingdom(kingdoms: OverworldKingdoms, id: string, ruler: string): OverworldKingdoms | null {
  if (!kingdoms.list.some((kingdom) => kingdom.id === id)) {
    return null;
  }
  return {
    ...kingdoms,
    list: kingdoms.list.map((kingdom) =>
      kingdom.id === id ? { id: kingdom.id, name: kingdom.name, color: kingdom.color, ...rulerOf(ruler) } : kingdom,
    ),
  };
}

// The same kingdoms where their rulers have other ids (a copy into another
// campaign, a bundle): `to` answers what a ruler became there, or null for
// one that did not come along, whose land is then nobody's to rule yet.
export function moveKingdomRulers(raw: unknown, to: (ruler: string) => string | null): unknown {
  const source = (raw ?? {}) as { list?: unknown };
  if (!Array.isArray(source.list)) {
    return raw;
  }
  return {
    ...source,
    list: source.list.map((entry) => {
      const kingdom = (entry ?? {}) as Record<string, unknown>;
      if (typeof kingdom.ruler !== "string" || !kingdom.ruler) return entry;
      const { ruler, ...rest } = kingdom;
      const moved = to(ruler);
      return moved ? { ...rest, ruler: moved } : rest;
    }),
  };
}

// The kingdoms of a map read in again (azgaar.ts), each with the ruler this
// table gave the one of the same name before: a map file says nothing of who
// rules, so an author who drew on in the generator and read the map back had
// to say it all again. A "Kingdom 3" the file left unnamed is numbered by its
// size, so it is no name to know a land by.
export function carryRulers(previous: OverworldKingdoms, next: OverworldKingdoms): OverworldKingdoms {
  const rulers = new Map(previous.list.flatMap((kingdom) => (kingdom.ruler ? [[textKey(kingdom.name), kingdom.ruler] as const] : [])));
  return rulers.size
    ? { ...next, list: next.list.map((kingdom) => ({ ...rulerOf(/^Kingdom \d+$/.test(kingdom.name) ? undefined : rulers.get(textKey(kingdom.name))), ...kingdom })) }
    : next;
}

// The kingdom goes and its land is nobody's.
export function dropKingdom(kingdoms: OverworldKingdoms, id: string): OverworldKingdoms {
  const list = kingdoms.list.filter((kingdom) => kingdom.id !== id);
  if (!list.length) {
    return EMPTY_KINGDOMS;
  }
  const grid = kingdoms.grid.split(id).join(NO_KINGDOM);
  return { list, grid: /[^.]/.test(grid) ? grid : "" };
}

// `kingdom` is an id, or NO_KINGDOM to give the land up.
export type KingdomStroke = { x: number; y: number; kingdom: string; radius?: number };

// One brush pass. The sea is left alone unless `sea`, so a wide brush can run
// along a coast without claiming the water; the screen asks for the sea when
// the stroke started on it, and always over a picture, whose own coast the
// tiles underneath know nothing of.
export function paintKingdoms(
  t: T,
  input: {
    kingdoms: OverworldKingdoms;
    terrain: string;
    width: number;
    height: number;
    strokes: KingdomStroke[];
    sea?: boolean;
  },
): { kingdoms: OverworldKingdoms; changed: number } | { error: string } {
  const { kingdoms, terrain, width, height, strokes } = input;
  if (!strokes.length) {
    return { error: t("Nothing was painted.") };
  }
  if (strokes.length > MAX_STROKES) {
    return { error: t("That is too much to paint in one go.") };
  }
  const known = new Set([NO_KINGDOM, ...kingdoms.list.map((kingdom) => kingdom.id)]);
  const tiles = (kingdoms.grid || blank(width, height)).split("");
  let changed = 0;
  for (const stroke of strokes) {
    if (!known.has(stroke.kingdom)) {
      return { error: t("That kingdom is no longer on this map.") };
    }
    brushTiles(stroke, width, height, (index) => {
      // Giving land up always takes, or sea claimed once could never go back.
      if (terrain[index] === "w" && !input.sea && stroke.kingdom !== NO_KINGDOM) {
        return;
      }
      if (tiles[index] !== stroke.kingdom) {
        tiles[index] = stroke.kingdom;
        changed += 1;
      }
    });
  }
  if (!changed) {
    return { error: t("That was already what the map looked like.") };
  }
  const grid = tiles.join("");
  return { kingdoms: { ...kingdoms, grid: /[^.]/.test(grid) ? grid : "" }, changed };
}

// The same kingdoms on a map of another size: land past a smaller edge goes,
// as a pin past it does.
export function fitKingdoms(
  kingdoms: OverworldKingdoms,
  from: { width: number; height: number },
  to: { width: number; height: number },
): OverworldKingdoms {
  if (!kingdoms.grid || (from.width === to.width && from.height === to.height)) {
    return kingdoms;
  }
  let grid = "";
  for (let y = 0; y < to.height; y += 1) {
    for (let x = 0; x < to.width; x += 1) {
      grid += x < from.width && y < from.height ? (kingdoms.grid[y * from.width + x] ?? NO_KINGDOM) : NO_KINGDOM;
    }
  }
  return normalizeKingdoms({ list: kingdoms.list, grid }, to.width, to.height);
}

export function kingdomAt(kingdoms: OverworldKingdoms | undefined, width: number, at: XY | null): Kingdom | null {
  if (!kingdoms?.grid || !at || at.x < 0 || at.x >= width || at.y < 0) {
    return null;
  }
  const mark = kingdoms.grid[at.y * width + at.x];
  return kingdoms.list.find((kingdom) => kingdom.id === mark) ?? null;
}

const COMPASS = ["east", "southeast", "south", "southwest", "west", "northwest", "north", "northeast"] as const;
export type Bearing = (typeof COMPASS)[number];

export function bearingTo(from: XY, to: XY): Bearing {
  const eighth = Math.round((Math.atan2(to.y - from.y, to.x - from.x) * 4) / Math.PI);
  return COMPASS[(eighth + 8) % 8];
}

// The kingdoms whose land lies within `reach` tiles of a spot, nearest first,
// each with the way to it: what a GM needs to know which border is close.
export function kingdomsNear(
  kingdoms: OverworldKingdoms,
  size: { width: number; height: number },
  at: XY,
  reach: number,
): Array<{ kingdom: Kingdom; tiles: number; bearing: Bearing }> {
  if (!kingdoms.grid) {
    return [];
  }
  const own = kingdomAt(kingdoms, size.width, at)?.id;
  const nearest = new Map<string, { distance: number; at: XY }>();
  for (let y = Math.max(0, at.y - reach); y <= Math.min(size.height - 1, at.y + reach); y += 1) {
    for (let x = Math.max(0, at.x - reach); x <= Math.min(size.width - 1, at.x + reach); x += 1) {
      const mark = kingdoms.grid[y * size.width + x];
      const distance = Math.hypot(x - at.x, y - at.y);
      if (mark === NO_KINGDOM || mark === own || distance > reach) {
        continue;
      }
      const best = nearest.get(mark);
      if (!best || distance < best.distance) {
        nearest.set(mark, { distance, at: { x, y } });
      }
    }
  }
  return kingdoms.list
    .flatMap((kingdom) => {
      const found = nearest.get(kingdom.id);
      return found ? [{ kingdom, tiles: Math.max(1, Math.round(found.distance)), bearing: bearingTo(at, found.at) }] : [];
    })
    .sort((a, b) => a.tiles - b.tiles);
}

export type KingdomShape = {
  kingdom: Kingdom;
  tiles: number;
  // Runs of held tiles, row by row, and the sides where its land ends.
  runs: Array<{ x: number; y: number; length: number }>;
  edges: Array<{ x: number; y: number; side: "top" | "right" | "bottom" | "left" }>;
  // Where its name may be written, best first: the held tiles nearest the
  // middle of its largest piece, so the name of a kingdom with an island lies
  // on the mainland and never on a neighbour a crescent wraps round.
  seats: XY[];
};

// Enough to step a name past a town in the middle of the land.
const MOST_SEATS = 120;

// What the map draws, worked out once per grid (kingdomDraw.ts).
export function kingdomShapes(kingdoms: OverworldKingdoms, width: number, height: number): KingdomShape[] {
  const { grid, list } = kingdoms;
  if (!grid || grid.length !== width * height) {
    return [];
  }
  const shapes = new Map(
    list.map((kingdom) => [kingdom.id, { kingdom, tiles: 0, runs: [], edges: [], seats: [] } as KingdomShape]),
  );
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? NO_KINGDOM : grid[y * width + x]);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const mark = at(x, y);
      const shape = shapes.get(mark);
      if (!shape) {
        continue;
      }
      shape.tiles += 1;
      const last = shape.runs[shape.runs.length - 1];
      if (last && last.y === y && last.x + last.length === x) {
        last.length += 1;
      } else {
        shape.runs.push({ x, y, length: 1 });
      }
      if (at(x, y - 1) !== mark) shape.edges.push({ x, y, side: "top" });
      if (at(x + 1, y) !== mark) shape.edges.push({ x, y, side: "right" });
      if (at(x, y + 1) !== mark) shape.edges.push({ x, y, side: "bottom" });
      if (at(x - 1, y) !== mark) shape.edges.push({ x, y, side: "left" });
    }
  }
  seatNames(shapes, grid, width, height);
  return [...shapes.values()].filter((shape) => shape.tiles > 0);
}

function seatNames(shapes: Map<string, KingdomShape>, grid: string, width: number, height: number) {
  const seen = new Uint8Array(grid.length);
  const largest = new Map<string, number>();
  for (let start = 0; start < grid.length; start += 1) {
    const mark = grid[start];
    if (seen[start] || mark === NO_KINGDOM) {
      continue;
    }
    const piece = [start];
    seen[start] = 1;
    for (let next = 0; next < piece.length; next += 1) {
      const index = piece[next];
      const x = index % width;
      const y = Math.floor(index / width);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const other = (y + dy) * width + x + dx;
        if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height || seen[other] || grid[other] !== mark) {
          continue;
        }
        seen[other] = 1;
        piece.push(other);
      }
    }
    const shape = shapes.get(mark);
    if (!shape || piece.length <= (largest.get(mark) ?? 0)) {
      continue;
    }
    largest.set(mark, piece.length);
    const middleX = piece.reduce((sum, index) => sum + (index % width), 0) / piece.length;
    const middleY = piece.reduce((sum, index) => sum + Math.floor(index / width), 0) / piece.length;
    shape.seats = piece
      .map((index) => ({ x: index % width, y: Math.floor(index / width) }))
      .map((at) => ({ at, distance: (at.x - middleX) ** 2 + (at.y - middleY) ** 2 }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, MOST_SEATS)
      .map(({ at }) => at);
  }
}
