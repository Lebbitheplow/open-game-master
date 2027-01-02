import {
  TERRAIN,
  blocksMove,
  tileIndex,
  type AmbientLight,
  type MapLight,
  type XY,
} from "@/lib/battlemap/types";
import { nearestOpenTile } from "@/lib/battlemap/paint";

// Seeded procedural battle-map generation. Deterministic under the seed so
// a map can always be regenerated from its encounter. The place's scene kind
// (one of the ambience bed ids, stored on the location) picks the terrain,
// the default light and rough ground, in any language; a person building a
// map can also name the theme and the light outright.

export type MapTheme = "cave" | "forest" | "swamp" | "riverside" | "interior" | "field";

export type GeneratedMap = {
  width: number;
  height: number;
  terrain: string;
  ambient: AmbientLight;
  theme: MapTheme;
  lights: MapLight[];
  pcSpawns: XY[];
  enemySpawns: XY[];
};

export type GenerateInput = {
  seed: number;
  width?: number;
  height?: number;
  // The place's scene kind (an ambience bed id), or null for a place nobody
  // classified: an open field.
  scene?: string | null;
  pcCount: number;
  enemyCount: number;
  // How far the nearest enemy stands from the party as the fight opens, in
  // tiles, when the story has already said (a blow struck at arm's length
  // must not open across the field). Absent, an ambush and a fight indoors
  // open CLOSE_OPENING_TILES apart, and anything else on opposite edges.
  enemyDistanceTiles?: number;
  // Ground kept clear behind the party on a wide board, in tiles, for one who
  // stands farther from the enemies than the rest (boardForOpening).
  behindTiles?: number;
  // And past the nearest enemy, for enemies who stand well behind it.
  beyondTiles?: number;
  // The words named one room, a closet or a great hall: no wall across it.
  oneRoom?: boolean;
  // One side caught the other unawares (start_encounter's ambush or
  // surprised): it struck from close by.
  ambush?: boolean;
  // Overrides for a person building a map on purpose: when the DM says "cave,
  // dark" outright, their answer wins over the scene's.
  theme?: MapTheme;
  ambient?: AmbientLight;
};

export const MAP_THEMES: MapTheme[] = [
  "cave",
  "forest",
  "swamp",
  "riverside",
  "interior",
  "field",
];

// The size band generateBattleMap clamps to, published so a size control can
// offer exactly the range the generator will honour. 64 is the largest board the engine holds (uvtt.ts UVTT_SIZE), and what a
// longbow shot takes.
export const MAP_SIZE = { minWidth: 12, maxWidth: 64, minHeight: 10, maxHeight: 40 } as const;

// The board most fights open on, and the one under the open sky: a hundred
// feet across held no shot longer than 85, so a hero who drew on a camp from
// 120 feet off stood in its firelight (player report, 2026-12-31).
export const BOARD = { width: 20, height: 15 } as const;
const FIELD_WIDTH = 30;
// Past this the two sides stand about the board's middle, ground behind each.
const WIDE = 24;

// How far apart a fight in the open begins when nothing says: what opposite
// edges of the smaller board gave. The room a wider one adds is behind the two
// sides, to fall back into, and not more ground to walk in the first round.
const FIELD_OPENING_TILES = 12;
// And in the dark: near enough that a torch shows them.
const FIELD_DARK_TILES = 6;

// The columns the party stands in on a wide board, and the ground kept behind
// the nearest enemy for the rest of its side.
const PARTY_COLUMNS = 4;
const FOE_COLUMNS = 3;

// A place the story calls cramped or vast: a cellar held the board of a great
// hall, and the hall the board of a cellar. An alley or a clearing keeps the
// plain board and loses the room an open field has.
export type RoomSize = "small" | "large";
const SMALL_ROOM = { width: 12, height: 10 } as const;
const LARGE_ROOM = { width: 28, height: 20 } as const;
// How near a fight in a cramped room begins when nothing says: fifteen feet.
const SMALL_ROOM_TILES = 3;
// Floor for every square the two sides fill: the plain board is right for
// some eighteen creatures, and a horde or a dragon takes a bigger one.
const FLOOR_EACH = 13;

function roomFor(
  base: { width: number; height: number },
  crowd: { squares: number; largest: number },
): { width: number; height: number } {
  const inner = { width: base.width - 2, height: base.height - 2 };
  const grow = Math.sqrt(Math.max(1, (crowd.squares * FLOOR_EACH) / (inner.width * inner.height)));
  // Ground for the biggest of them to turn on and be walked around.
  const turn = crowd.largest > 1 ? crowd.largest * 4 : 0;
  return {
    width: Math.max(Math.ceil(inner.width * grow), turn) + 2,
    height: Math.min(MAP_SIZE.maxHeight, Math.max(Math.ceil(inner.height * grow), turn) + 2),
  };
}

// How a fight that opens `tiles` apart is laid out: the board that holds it,
// by its place, its crowd and its distance, and the ground behind the party for
// whoever hangs back `farther` than that, on either side.
// Along its height for a building whose door faces north or south.
export function boardForOpening(
  theme: MapTheme,
  opening: { tiles?: number; farther?: number; foesFarther?: number; close?: boolean; dark?: boolean; upright?: boolean; building?: boolean; room?: RoomSize; squares?: number; largest?: number },
): { width: number; height: number; tiles: number | undefined; behind: number; beyond: number } {
  const open = theme !== "interior" && theme !== "cave" && !opening.building;
  const plain = opening.building || !opening.room ? { width: open ? FIELD_WIDTH : BOARD.width, height: BOARD.height } : open ? (opening.room === "small" ? BOARD : { width: FIELD_WIDTH, height: LARGE_ROOM.height }) : opening.room === "small" ? SMALL_ROOM : LARGE_ROOM;
  const size = roomFor(plain, { squares: opening.squares ?? 0, largest: opening.largest ?? 1 });
  // A big cave opens at a field's distance, not edge to edge.
  const spacious = open || (theme === "cave" && !opening.building && size.width > WIDE);
  const cramped = plain === SMALL_ROOM && opening.tiles === undefined;
  const tiles = opening.tiles ?? (cramped ? SMALL_ROOM_TILES : spacious && !opening.close ? (opening.dark ? FIELD_DARK_TILES : FIELD_OPENING_TILES) : undefined);
  // All of it behind the party: an enemy can stand in the column beside theirs
  // and still be its distance off, up or down the board.
  const behind = opening.farther ?? 0;
  // Past the nearest enemy, as far as the ones behind it stand.
  const beyond = Math.max(0, (opening.foesFarther ?? 0) - (tiles ?? CLOSE_OPENING_TILES));
  const needed = cramped && !behind && !beyond ? 0 : 2 + behind + PARTY_COLUMNS + (tiles ?? CLOSE_OPENING_TILES) + beyond + FOE_COLUMNS;
  if (opening.upright) {
    return { width: size.width, height: Math.min(MAP_SIZE.maxHeight, Math.max(size.height, needed)), tiles, behind, beyond };
  }
  return { width: Math.min(MAP_SIZE.maxWidth, Math.max(size.width, needed)), height: size.height, tiles, behind, beyond };
}

export function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The terrain each scene kind is fought on. A scene missing here is an open
// field, which is also what a place with no scene gets.
const SCENE_THEMES: Partial<Record<string, MapTheme>> = {
  dungeon: "cave",
  cave: "cave",
  crypt: "cave",
  sewer: "cave",
  mine: "cave",
  temple: "interior",
  tavern: "interior",
  tavern_quiet: "interior",
  castle_hall: "interior",
  prison: "interior",
  haunted_house: "interior",
  seaside_cave: "cave",
  enchanted_forest: "forest",
  harbour: "riverside",
  keep: "interior",
  library: "interior",
  forge: "interior",
  arcane: "interior",
  alchemy_lab: "interior",
  engine_room: "interior",
  kitchen: "interior",
  stable: "interior",
  starship: "interior",
  train_car: "interior",
  workshop: "interior",
  forest: "forest",
  deep_forest: "forest",
  jungle: "forest",
  swamp: "swamp",
  river: "riverside",
  waterfall: "riverside",
  coast: "riverside",
  ship: "riverside",
  underwater: "riverside",
};

// Ground that slows every step: sand, snow, rubble, scree, mud.
const ROUGH_SCENES = new Set(["desert", "tundra", "ruins", "mine", "mountain", "swamp", "wasteland"]);

export function sceneRough(scene: string | null | undefined): boolean {
  return Boolean(scene && ROUGH_SCENES.has(scene));
}

export function sceneTheme(scene: string | null | undefined): MapTheme {
  return (scene && SCENE_THEMES[scene]) || "field";
}

// The light a board starts in: dark underground, dim indoors, bright in the
// open. An outdoor board's light follows the campaign clock and the sky once
// it is drawn (src/lib/battlemap/daylight.ts).
export function defaultAmbient(theme: MapTheme): AmbientLight {
  return theme === "cave" ? "dark" : theme === "interior" ? "dim" : "bright";
}

// A low wall across part of the field, broken by a gap of two tiles, so it
// shapes a fight without cutting the board in half.
function carveFence(tiles: string[], width: number, height: number, rng: () => number) {
  const vertical = rng() < 0.5;
  const along = vertical ? height : width;
  const across = vertical ? width : height;
  const at = 2 + Math.floor(rng() * Math.max(1, across - 4));
  const start = 1 + Math.floor(rng() * Math.max(1, Math.floor(along / 3)));
  const end = Math.min(along - 2, start + Math.floor(along / 2));
  const gap = start + Math.floor((end - start) / 2);
  for (let i = start; i <= end; i += 1) {
    if (i === gap || i === gap + 1) {
      continue;
    }
    const x = vertical ? at : i;
    const y = vertical ? i : at;
    const idx = tileIndex(width, x, y);
    if (tiles[idx] === TERRAIN.floor) {
      tiles[idx] = TERRAIN.lowwall;
    }
  }
}

// Cellular-automata cave: random walls smoothed into organic pockets.
function carveCave(tiles: string[], width: number, height: number, rng: () => number) {
  const wall = (x: number, y: number) =>
    x <= 0 || y <= 0 || x >= width - 1 || y >= height - 1 || tiles[tileIndex(width, x, y)] === TERRAIN.wall;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      if (rng() < 0.42) {
        tiles[tileIndex(width, x, y)] = TERRAIN.wall;
      }
    }
  }
  for (let pass = 0; pass < 4; pass += 1) {
    const next = [...tiles];
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        let neighbors = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if ((dx || dy) && wall(x + dx, y + dy)) {
              neighbors += 1;
            }
          }
        }
        next[tileIndex(width, x, y)] = neighbors >= 5 ? TERRAIN.wall : TERRAIN.floor;
      }
    }
    for (let i = 0; i < tiles.length; i += 1) {
      tiles[i] = next[i];
    }
  }
}

function scatterBlobs(
  tiles: string[],
  width: number,
  height: number,
  rng: () => number,
  ch: string,
  count: number,
  maxSize: number,
) {
  for (let n = 0; n < count; n += 1) {
    const cx = 2 + Math.floor(rng() * (width - 4));
    const cy = 2 + Math.floor(rng() * (height - 4));
    const size = 1 + Math.floor(rng() * maxSize);
    for (let dy = 0; dy < size; dy += 1) {
      for (let dx = 0; dx < size; dx += 1) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < width - 1 && y < height - 1) {
          tiles[tileIndex(width, x, y)] = ch;
        }
      }
    }
  }
}

// A water band crossing the map vertically with a 2-tile ford.
function carveRiver(tiles: string[], width: number, height: number, rng: () => number) {
  let x = Math.floor(width * (0.4 + rng() * 0.2));
  const fordY = 2 + Math.floor(rng() * (height - 5));
  for (let y = 0; y < height; y += 1) {
    for (let w = 0; w < 2; w += 1) {
      const col = Math.min(width - 2, Math.max(1, x + w));
      if (y !== fordY && y !== fordY + 1 && y > 0 && y < height - 1) {
        tiles[tileIndex(width, col, y)] = TERRAIN.water;
      }
    }
    if (rng() < 0.35) {
      x += rng() < 0.5 ? -1 : 1;
    }
  }
}

// Interior: pillars on a loose lattice plus one internal wall with a gap.
function carveInterior(tiles: string[], width: number, height: number, rng: () => number, oneRoom = false) {
  for (let y = 3; y < height - 3; y += 4) {
    for (let x = 3; x < width - 3; x += 4) {
      if (rng() < 0.6) {
        tiles[tileIndex(width, x, y)] = TERRAIN.wall;
      }
    }
  }
  if (oneRoom) {
    return;
  }
  const wallX = Math.floor(width * (0.35 + rng() * 0.3));
  const gapY = 1 + Math.floor(rng() * (height - 3));
  for (let y = 1; y < height - 1; y += 1) {
    if (Math.abs(y - gapY) > 1) {
      tiles[tileIndex(width, wallX, y)] = TERRAIN.wall;
    }
  }
}

// How far apart two sides stand, in tiles: the nearest of one to the nearest
// of the other.
export function tilesBetweenSides(party: XY[], enemies: XY[]): number {
  return Math.min(...party.flatMap((pc) => enemies.map((enemy) => Math.max(Math.abs(pc.x - enemy.x), Math.abs(pc.y - enemy.y)))));
}

// Pick `count` distinct open tiles for the enemies at a stated distance from
// the party: the nearest of them exactly that far from the nearest
// character where the ground allows, the rest packed in behind it, none any
// closer. A distance the board cannot hold for all of them gets the farthest
// tiles it has: how far that is turns on the seed's walls and where the party
// landed, so no one number holds for every board. Past it this list came back
// empty and the fight opened with no tokens (issue 741).
function pickSpawnsAtDistance(
  tiles: string[],
  width: number,
  height: number,
  rng: () => number,
  party: XY[],
  distance: number,
  count: number,
  taken: Set<number>,
  // The side of the party the enemies are on, where there is ground on both.
  side?: "left" | "right",
): XY[] {
  const edge = side === "left" ? Math.min(...party.map((spot) => spot.x)) : Math.max(...party.map((spot) => spot.x));
  const open: Array<XY & { away: number }> = [];
  const shut: typeof open = [];
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const idx = tileIndex(width, x, y);
      if (taken.has(idx) || (side === "left" ? x >= edge : side === "right" && x <= edge)) {
        continue;
      }
      const spot = { x, y, away: tilesBetweenSides(party, [{ x, y }]) };
      if (tiles[idx] === TERRAIN.floor) {
        open.push(spot);
      } else if (spot.away >= distance) {
        shut.push(spot);
      }
    }
  }
  // The story's distance outranks the seed's rock. In a narrow tunnel the only
  // floor past the party could lie twice as far as the words say, or nearer
  // than they do (about one small cave in forty), and five feet opened at ten: the ground is cleared there,
  // and the corridor below joins it to the party.
  const beyond = open.filter((spot) => spot.away >= distance);
  const gap = beyond.length && Math.min(...beyond.map((spot) => spot.away)) > distance;
  shut.sort((a, b) => a.away - b.away);
  for (const spot of shut.slice(0, Math.max(gap ? 1 : 0, count - beyond.length))) {
    tiles[tileIndex(width, spot.x, spot.y)] = TERRAIN.floor;
    open.push(spot);
  }
  // Deterministic shuffle, then nearest first: ties fall as the seed has them.
  for (let i = open.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [open[i], open[j]] = [open[j], open[i]];
  }
  open.sort((a, b) => a.away - b.away);
  const atRange = open.findIndex((spot) => spot.away >= distance);
  const start = Math.max(0, Math.min(atRange < 0 ? open.length : atRange, open.length - count));
  const picked = open.slice(start, start + count).map(({ x, y }) => ({ x, y }));
  for (const spot of picked) {
    taken.add(tileIndex(width, spot.x, spot.y));
  }
  return picked;
}

// BFS flood from one open tile; used for the connectivity guarantee. A fence
// is no way through: read as open ground, one that met a boulder left a
// combatant penned in on about one field in 8,000.
function reachableFrom(tiles: string[], width: number, height: number, start: XY): Set<number> {
  const seen = new Set<number>();
  const queue: XY[] = [start];
  seen.add(tileIndex(width, start.x, start.y));
  while (queue.length) {
    const { x, y } = queue.shift() as XY;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      const idx = tileIndex(width, nx, ny);
      if (
        nx > 0 && ny > 0 && nx < width - 1 && ny < height - 1 &&
        !seen.has(idx) && !blocksMove(tiles[idx])
      ) {
        seen.add(idx);
        queue.push({ x: nx, y: ny });
      }
    }
  }
  return seen;
}

function carveCorridor(tiles: string[], width: number, from: XY, to: XY) {
  let { x, y } = from;
  while (x !== to.x) {
    x += x < to.x ? 1 : -1;
    tiles[tileIndex(width, x, y)] = TERRAIN.floor;
  }
  while (y !== to.y) {
    y += y < to.y ? 1 : -1;
    tiles[tileIndex(width, x, y)] = TERRAIN.floor;
  }
}

// Pick `count` distinct open tiles near an edge column band.
function pickSpawns(
  tiles: string[],
  width: number,
  height: number,
  rng: () => number,
  colStart: number,
  colEnd: number,
  count: number,
  taken: Set<number>,
): XY[] {
  const open: XY[] = [];
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = colStart; x < colEnd; x += 1) {
      const idx = tileIndex(width, x, y);
      if (tiles[idx] === TERRAIN.floor && !taken.has(idx)) {
        open.push({ x, y });
      }
    }
  }
  // Deterministic shuffle.
  for (let i = open.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [open[i], open[j]] = [open[j], open[i]];
  }
  const picked = open.slice(0, count);
  for (const spot of picked) {
    taken.add(tileIndex(width, spot.x, spot.y));
  }
  return picked;
}

// Thirty feet: one move puts a melee fighter beside the nearest enemy. Thugs
// who burst through an inn room's door, goblins who leap from the rocks
// overhead, opened 55 to 80 feet apart on the default board, and every first
// round went on walking (the skirmish and town smokes, 2026-10-20).
export const CLOSE_OPENING_TILES = 6;

export function generateBattleMap(input: GenerateInput): GeneratedMap {
  const width = Math.min(MAP_SIZE.maxWidth, Math.max(MAP_SIZE.minWidth, input.width ?? BOARD.width));
  const height = Math.min(MAP_SIZE.maxHeight, Math.max(MAP_SIZE.minHeight, input.height ?? BOARD.height));
  const rng = mulberry32(input.seed);
  const theme = input.theme ?? sceneTheme(input.scene);
  const ambient = input.ambient ?? defaultAmbient(theme);

  const tiles: string[] = new Array(width * height).fill(TERRAIN.floor);
  for (let x = 0; x < width; x += 1) {
    tiles[tileIndex(width, x, 0)] = TERRAIN.wall;
    tiles[tileIndex(width, x, height - 1)] = TERRAIN.wall;
  }
  for (let y = 0; y < height; y += 1) {
    tiles[tileIndex(width, 0, y)] = TERRAIN.wall;
    tiles[tileIndex(width, width - 1, y)] = TERRAIN.wall;
  }

  // As much to fight around on a big board as on a small one. Sizes a board
  // could have before (24x18 at most) are drawn as they were, so a saved seed
  // still gives its map.
  const spread = width > WIDE || height > 18 ? Math.max(1, Math.round((width * height) / (BOARD.width * BOARD.height))) : 1;
  if (theme === "cave") {
    carveCave(tiles, width, height, rng);
    scatterBlobs(tiles, width, height, rng, TERRAIN.difficult, 3 * spread, 2);
  } else if (theme === "forest") {
    scatterBlobs(tiles, width, height, rng, TERRAIN.wall, 8 * spread, 2);
    scatterBlobs(tiles, width, height, rng, TERRAIN.difficult, 5 * spread, 2);
  } else if (theme === "swamp") {
    scatterBlobs(tiles, width, height, rng, TERRAIN.water, 6 * spread, 3);
    scatterBlobs(tiles, width, height, rng, TERRAIN.difficult, 6 * spread, 2);
    scatterBlobs(tiles, width, height, rng, TERRAIN.wall, 4 * spread, 1);
  } else if (theme === "riverside") {
    carveRiver(tiles, width, height, rng);
    scatterBlobs(tiles, width, height, rng, TERRAIN.wall, 4 * spread, 2);
  } else if (theme === "interior") {
    carveInterior(tiles, width, height, rng, input.oneRoom);
  } else {
    scatterBlobs(tiles, width, height, rng, TERRAIN.wall, 5 * spread, 2);
    scatterBlobs(tiles, width, height, rng, TERRAIN.difficult, 3 * spread, 2);
    // A farm fence or a field wall, with a gap: something to fight across.
    if (rng() < 0.45) {
      carveFence(tiles, width, height, rng);
    }
  }
  if (sceneRough(input.scene)) {
    scatterBlobs(tiles, width, height, rng, TERRAIN.difficult, 5 * spread, 2);
  }

  // Spawns: party on one edge band, enemies on the other.
  const flip = rng() < 0.5;
  const band = Math.max(3, Math.floor(width / 4));
  const taken = new Set<number>();
  const opening = input.enemyDistanceTiles ?? (input.ambush || theme === "interior" ? CLOSE_OPENING_TILES : undefined);
  // On a wide board the two sides stand about the middle of it, with ground
  // behind each to fall back into.
  const wide = width > WIDE && opening !== undefined;
  const spare = wide ? width - 2 - PARTY_COLUMNS - Math.round(opening) - FOE_COLUMNS : 0;
  const from = 1 + Math.min(Math.max(0, spare - (input.beyondTiles ?? 0)), Math.max(Math.floor(Math.max(0, spare) / 2), input.behindTiles ?? 0));
  const pcRange: [number, number] = wide
    ? flip ? [width - from - PARTY_COLUMNS, width - from] : [from, from + PARTY_COLUMNS]
    : flip ? [width - 1 - band, width - 1] : [1, 1 + band];
  const enemyRange: [number, number] = flip ? [1, 1 + band] : [width - 1 - band, width - 1];
  let pcSpawns = pickSpawns(tiles, width, height, rng, pcRange[0], pcRange[1], input.pcCount, taken);
  const pickEnemies = (party: XY[]) =>
    opening && party.length
      ? pickSpawnsAtDistance(tiles, width, height, rng, party, Math.max(1, Math.round(opening)), input.enemyCount, taken, wide ? (flip ? "left" : "right") : undefined)
      : pickSpawns(tiles, width, height, rng, enemyRange[0], enemyRange[1], input.enemyCount, taken);
  let enemySpawns = pickEnemies(pcSpawns);

  // Dense generation can starve an edge band; open the center as a fallback.
  if (pcSpawns.length < input.pcCount || enemySpawns.length < input.enemyCount) {
    scatterBlobs(tiles, width, height, () => 0.5, TERRAIN.floor, 0, 0);
    for (let y = Math.floor(height / 3); y < Math.ceil((2 * height) / 3); y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        tiles[tileIndex(width, x, y)] = TERRAIN.floor;
      }
    }
    const moved = pcSpawns.length < input.pcCount;
    if (moved) {
      // Enemies who stand at a distance stand that far from the party's new
      // squares, not from the ones it just left.
      for (const spot of opening ? [...pcSpawns, ...enemySpawns] : []) {
        taken.delete(tileIndex(width, spot.x, spot.y));
      }
      pcSpawns = pickSpawns(tiles, width, height, rng, pcRange[0], pcRange[1], input.pcCount, taken);
    }
    enemySpawns = (moved && opening) || enemySpawns.length < input.enemyCount ? pickEnemies(pcSpawns) : enemySpawns;
  }

  // Connectivity guarantee: every spawn must reach the first PC spawn.
  if (pcSpawns.length) {
    const reached = reachableFrom(tiles, width, height, pcSpawns[0]);
    for (const spot of [...pcSpawns.slice(1), ...enemySpawns]) {
      if (!reached.has(tileIndex(width, spot.x, spot.y))) {
        carveCorridor(tiles, width, pcSpawns[0], spot);
      }
    }
  }

  // Static lights only matter when the field is not already bright.
  const lights: MapLight[] = [];
  if (ambient !== "bright") {
    const count = 2 + Math.floor(rng() * 3);
    for (let n = 0; n < count; n += 1) {
      const x = Math.floor(width / 4) + Math.floor(rng() * (width / 2));
      const y = Math.floor(height / 4) + Math.floor(rng() * (height / 2));
      if (tiles[tileIndex(width, x, y)] !== TERRAIN.wall) {
        lights.push({ x, y, brightRadius: 4, dimRadius: 8 });
      }
    }
  }

  return { width, height, terrain: tiles.join(""), ambient, theme, lights, pcSpawns, enemySpawns };
}

// One tile for each of `count` tokens: the spawns the map gave, then the open
// ground nearest them. A board with too few spawns stood the rest on the first
// one, and one with none gave the token no tile at all, which threw after the
// encounter and its map were written (issue 741). Only a board with no open
// ground left stacks a token.
export function spotsForTokens(map: Pick<GeneratedMap, "terrain" | "width" | "height">, spawns: XY[], count: number, taken: Set<number>): XY[] {
  const anchor = spawns[0] ?? { x: Math.floor(map.width / 2), y: Math.floor(map.height / 2) };
  const spots = spawns.slice(0, count);
  for (const spot of spots) {
    taken.add(tileIndex(map.width, spot.x, spot.y));
  }
  while (spots.length < count) {
    const spot = nearestOpenTile(map.terrain, map.width, map.height, anchor, taken);
    taken.add(tileIndex(map.width, spot.x, spot.y));
    spots.push(spot);
  }
  return spots;
}

// The open square `tiles` from the nearest enemy, or as near to that as the
// board has, for one who stands farther off than the rest of the party: on the
// party's own side of the fight, and never cut off from it.
export function spotAtDistance(map: Pick<GeneratedMap, "terrain" | "width" | "height">, foes: readonly XY[], party: readonly XY[], tiles: number, taken: ReadonlySet<number>): XY | null {
  if (!foes.length || !party.length) {
    return null;
  }
  const reached = reachableFrom([...map.terrain], map.width, map.height, party[0]);
  let best: { spot: XY; off: number; near: number } | null = null;
  for (const index of reached) {
    const spot = { x: index % map.width, y: Math.floor(index / map.width) };
    if (map.terrain[index] !== TERRAIN.floor || taken.has(index)) {
      continue;
    }
    const off = Math.abs(tilesBetweenSides([spot], [...foes]) - tiles);
    const near = tilesBetweenSides([spot], [...party]);
    if (!best || off < best.off || (off === best.off && near < best.near)) {
      best = { spot, off, near };
    }
  }
  return best?.spot ?? null;
}

// The square for somebody who stands on their own: as near as the board comes to
// `others` tiles from the party and `foes` from the enemies. Where only the
// first is told they are no nearer the enemies than `least`, where the party is.
export function spotOnTheirOwn(
  map: Pick<GeneratedMap, "terrain" | "width" | "height">,
  foes: readonly XY[],
  party: readonly XY[],
  asked: { others: number | null; foes: number | null; least: number },
  taken: ReadonlySet<number>,
): XY | null {
  if (!foes.length || !party.length) {
    return null;
  }
  let best: { spot: XY; miss: number; stray: number } | null = null;
  for (const index of reachableFrom([...map.terrain], map.width, map.height, party[0])) {
    if (map.terrain[index] !== TERRAIN.floor || taken.has(index)) {
      continue;
    }
    const spot = { x: index % map.width, y: Math.floor(index / map.width) };
    const near = tilesBetweenSides([spot], [...party]);
    const off = tilesBetweenSides([spot], [...foes]);
    const miss = (asked.others === null ? 0 : Math.abs(near - asked.others)) + (asked.foes === null ? Math.max(0, asked.least - off) : Math.abs(off - asked.foes));
    // Of two that serve as well, the one about as far from the enemies as the party.
    const stray = Math.abs(off - asked.least);
    if (!best || miss < best.miss || (miss === best.miss && stray < best.stray)) {
      best = { spot, miss, stray };
    }
  }
  return best?.spot ?? null;
}

// Where the NPCs who travel with the party stand as a fight opens: on the
// open squares nearest the heroes, each beside the next hero in turn. The
// party's spawn spots are spread over the whole height of its edge, so the
// spot a captain was left with could lie a dozen squares from every hero and
// nearer the enemy than the party (about one board in sixty).
export function spotsBesideParty(
  map: Pick<GeneratedMap, "terrain" | "width" | "height">,
  heroSpots: XY[],
  footprints: number[],
  taken: Set<number>,
): XY[] {
  if (!heroSpots.length) {
    return [];
  }
  return footprints.map((footprint, index) => {
    const spot = nearestOpenTile(map.terrain, map.width, map.height, heroSpots[index % heroSpots.length], taken, footprint);
    for (let dy = 0; dy < footprint; dy += 1) {
      for (let dx = 0; dx < footprint; dx += 1) {
        taken.add(tileIndex(map.width, spot.x + dx, spot.y + dy));
      }
    }
    return spot;
  });
}

// Where a party stands on a map this file did not generate: an imported
// dungeon or one the DM drew by hand carries no spawn list, but a scene
// still has to open with everybody somewhere sensible.
//
// Deterministic rather than random, so deploying the same prepared map twice
// puts the party in the same room twice, and grouped rather than scattered,
// because a party that arrives already split up is a fight the DM did not
// choose. The seed tile is the first open ground scanning from the west,
// which on a drawn dungeon is reliably the entrance side.
export function partySpawnTiles(
  terrain: string,
  width: number,
  height: number,
  count: number,
): XY[] {
  if (count <= 0) {
    return [];
  }
  const open = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < width &&
    y < height &&
    !blocksMove(terrain[tileIndex(width, x, y)] ?? TERRAIN.wall);

  let seed: XY | null = null;
  for (let x = 0; x < width && !seed; x += 1) {
    for (let y = 0; y < height; y += 1) {
      if (open(x, y)) {
        seed = { x, y };
        break;
      }
    }
  }
  if (!seed) {
    return [];
  }

  // Breadth-first from the seed, so the group fills the room it starts in
  // before spilling down a corridor.
  const picked: XY[] = [];
  const seen = new Set<number>([tileIndex(width, seed.x, seed.y)]);
  const queue: XY[] = [seed];
  while (queue.length && picked.length < count) {
    const spot = queue.shift() as XY;
    picked.push(spot);
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
      const next = { x: spot.x + dx, y: spot.y + dy };
      const index = tileIndex(width, next.x, next.y);
      if (open(next.x, next.y) && !seen.has(index)) {
        seen.add(index);
        queue.push(next);
      }
    }
  }
  return picked;
}
