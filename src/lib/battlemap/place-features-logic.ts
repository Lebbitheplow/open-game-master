// The place's own features on its battle map.
//
// A fight's board was drawn from a seed and the place's scene word
// ("dungeon") alone. The place's layout text, which the GM wrote and the
// table had read, was never looked at: "a flooded gallery of black brick at
// chest depth" was fought on dry stone, "boat bays line the west wall ... at
// the far end a narrower stair descends into black water" in a bare cave,
// "reading desks stand in a grid" with no desk to hide behind (arc run
// 2026-12-26, F43 and F78).
//
// This reads that text for what a board can hold and lays it on the drawn
// board in the terrain the engine already runs: water (and wading ground),
// low cover (a desk, a pew, a boat: nothing walks through it, everything
// sees over it, half cover behind it), pillars, rubble, and a label for each,
// doors and stairs included, so the players and the GM can point at them.
//
// Sound, and no more: English words only (a layout in another language lays
// nothing, and the board is as it was); nothing the text does not name is
// invented; no piece stands where it would cut a combatant off; a side with
// no room for a feature gives it the nearest ground that has; stairs and
// doors are named, not built (the board has no level change, and a door in
// its outer wall would lead nowhere).
//
// Pure: the tile primitives and nothing else, for
// scripts/test-place-features.mjs.
import { TERRAIN, tileIndex } from "@/lib/battlemap/types";

type XY = { x: number; y: number };

export type FeatureKind = "water" | "shallows" | "cover" | "pillar" | "rubble" | "landmark";
export type FeatureWhere = "north" | "south" | "east" | "west" | "far" | "near" | "centre" | "walls" | "any";
// How much of it: one piece, a few, a grid of them; for water, the whole
// floor, a band along one side, or a pool.
export type FeatureSpread = "one" | "few" | "grid" | "flood" | "edge" | "pool" | "band";
export type PlaceFeature = { kind: FeatureKind; label: string; where: FeatureWhere; spread: FeatureSpread };

type Entry = { pattern: RegExp; kind: FeatureKind; label: string; spread?: FeatureSpread; where?: FeatureWhere };

const DEEP = "chest|waist|neck|shoulder";
const SHALLOW = /\b(?:knee|shin|thigh)[- ]deep\b|\bto the (?:knee|shin|thigh)s?\b|\bat (?:knee|shin) depth\b/i;

// What a layout names that a board can hold, most telling first: a sentence
// is read for each in turn. Singular and plural are one entry; the reader
// tells them apart.
const ENTRIES: Entry[] = [
  { pattern: new RegExp(`\\b(?:flooded|submerged|awash)\\b|\\b(?:${DEEP})[- ]deep\\b|\\bat (?:${DEEP}) depth\\b|\\bdeep water\\b|\\bwater fills the floor\\b`, "i"), kind: "water", label: "Deep water", spread: "flood" },
  { pattern: /\b(?:descends?|drops?|leads?|steps?|stairs?|runs?|slopes?)\b[^.;]{0,50}\binto (?:the |black |dark |deep |cold |still )*water\b/i, kind: "water", label: "Water", spread: "edge", where: "far" },
  { pattern: /\broom of [a-z ]{0,20}water\b|\bwater['’]?s edge\b/i, kind: "water", label: "Water", spread: "pool", where: "centre" },
  { pattern: /\b(?:pool|cistern|pond|basin|well)s?\b/i, kind: "water", label: "Pool", spread: "pool" },
  { pattern: /\b(?:river|stream|channel|canal|moat|culvert)s?\b/i, kind: "water", label: "Channel", spread: "band" },
  { pattern: /\brubble\b|\bdebris\b|\bcollapsed\b|\bfallen (?:stones?|masonry|beams?|timbers?)\b|\bscree\b|\bbroken (?:brick|stone|masonry)s?\b/i, kind: "rubble", label: "Rubble" },
  { pattern: /\b(?:reading |writing |work)?desks?\b/i, kind: "cover", label: "Desk" },
  { pattern: /\b(?:long |trestle |work)?tables?\b|\bworkbench(?:es)?\b/i, kind: "cover", label: "Table" },
  { pattern: /\bpews?\b|\bbench(?:es)?\b/i, kind: "cover", label: "Pews" },
  { pattern: /\baltar(?: stone)?\b/i, kind: "cover", label: "Altar", spread: "one" },
  { pattern: /\b(?:book)?shel(?:f|ves)\b|\bbookcases?\b/i, kind: "cover", label: "Shelves", where: "walls" },
  { pattern: /\bcrates?\b|\bbarrels?\b|\bcasks?\b|\bsacks\b|\bbales\b/i, kind: "cover", label: "Crates" },
  { pattern: /\bboat bays?\b|\bboats?\b|\bskiffs?\b|\bdingh(?:y|ies)\b/i, kind: "cover", label: "Boats" },
  { pattern: /\bsarcophag(?:us|i)\b|\bcoffins?\b|\btombs?\b|\bbiers?\b/i, kind: "cover", label: "Tomb" },
  { pattern: /\bcarts?\b|\bwagons?\b/i, kind: "cover", label: "Cart" },
  { pattern: /\bcounter\b|\bforge\b|\banvil\b|\bthrone\b|\blectern\b|\bpulpit\b/i, kind: "cover", label: "Counter", spread: "one" },
  { pattern: /\bpillars?\b|\bcolumns?\b|\bpilasters?\b/i, kind: "pillar", label: "Pillars" },
  { pattern: /\b(?:mooring )?posts?\b/i, kind: "pillar", label: "Posts" },
  { pattern: /\bstatues?\b/i, kind: "pillar", label: "Statue" },
  { pattern: /\bdoors?\b|\bdoorway\b|\bthreshold\b/i, kind: "landmark", label: "Door" },
  { pattern: /\bgate(?: arch)?\b|\barch(?:way)?\b/i, kind: "landmark", label: "Arch" },
  { pattern: /\bstairs?\b|\bstairwell\b|\bstair-head\b|\bsteps\b/i, kind: "landmark", label: "Stair" },
];

const WHERE: Array<[RegExp, FeatureWhere]> = [
  [/\bnorth(?:ern)?\b/i, "north"],
  [/\bsouth(?:ern)?\b/i, "south"],
  [/\beast(?:ern)?\b/i, "east"],
  [/\bwest(?:ern)?\b/i, "west"],
  [/\bfar (?:end|side|wall)\b|\bat the (?:far|back)\b|\bback wall\b|\bopposite (?:end|wall|side)\b|\bbeyond\b/i, "far"],
  [/\bnear (?:end|side)\b|\bentrance\b|\bentered by\b|\bbehind (?:them|the party)\b/i, "near"],
  [/\bcent(?:re|er)\b|\bmiddle\b|\bmidst\b/i, "centre"],
  [/\b(?:along|lin(?:e|es|ed|ing)|against) (?:the |each |both |its |either )?(?:walls?|sides?)\b/i, "walls"],
];

const ELSEWHERE = /\b(?:from|to|toward|towards|into|onto|beyond|past)\s+(?:the\s+|a\s+|an\s+)?(?:half-)?$/i;
const MANY = /\bin a grid\b|\bin rows\b|\brows? of\b|\bgrid of\b/i;
const MAX_FEATURES = 8;

// The placement the sentence gives a feature: the placing words nearest the
// feature's own, within a clause's length of it.
function whereIn(sentence: string, at: number): FeatureWhere | null {
  let best: { where: FeatureWhere; distance: number } | null = null;
  for (const [pattern, where] of WHERE) {
    const global = new RegExp(pattern.source, "gi");
    for (const match of sentence.matchAll(global)) {
      const distance = Math.abs((match.index ?? 0) - at);
      if (distance <= 70 && (!best || distance < best.distance)) {
        best = { where, distance };
      }
    }
  }
  return best?.where ?? null;
}

// What the layout names. `name` is the place's own ("The Flooded Gallery"),
// read as a sentence of the layout.
export function readPlaceFeatures(layout: string, name = ""): PlaceFeature[] {
  // The layout's own sentences first: its "flooded to the knee" outranks a
  // name that only says "Flooded".
  const sentences = [...layout.split(/[.;!?\n]+|\s[—–]\s/), name].map((entry) => entry.trim()).filter(Boolean);
  const found: PlaceFeature[] = [];
  for (const sentence of sentences) {
    for (const entry of ENTRIES) {
      const match = entry.pattern.exec(sentence);
      if (!match || found.some((feature) => feature.label === entry.label) || found.length >= MAX_FEATURES) {
        continue;
      }
      // "Reached from the flooded gallery", "opens onto a half-flooded
      // street": water that is somewhere else.
      if (entry.kind === "water" && entry.spread === "flood" && ELSEWHERE.test(sentence.slice(0, match.index))) {
        continue;
      }
      // Ankle-deep water wets boots and nothing else; knee-deep is wading.
      const shallow = entry.kind === "water" && entry.spread === "flood" && SHALLOW.test(sentence);
      if (entry.kind === "water" && entry.spread === "flood" && !shallow && /\bankle[- ]deep\b/i.test(sentence) && !new RegExp(`\\b(?:${DEEP})[- ]deep\\b`, "i").test(sentence)) {
        continue;
      }
      // One body of water a place: a flood covers the pool it also names.
      if (entry.kind === "water" && found.some((feature) => (feature.kind === "water" || feature.kind === "shallows") && feature.spread === "flood")) {
        continue;
      }
      const plural = /s$|i$|ves$/i.test(match[0]) && !/\b(?:stairs|steps)\b/i.test(match[0]);
      const spread: FeatureSpread = entry.spread ?? (MANY.test(sentence) ? "grid" : plural ? "few" : "one");
      found.push({
        kind: shallow ? "shallows" : entry.kind,
        label: shallow ? "Shallow water" : entry.label,
        // A flood is everywhere: where the sentence happens to point is not its place.
        where: spread === "flood" ? "any" : (whereIn(sentence, match.index) ?? entry.where ?? "any"),
        spread,
      });
    }
  }
  return found;
}

// `enemyFootprints`: the squares a side each enemy fills, in the order of
// enemySpawns; one where it is not said.
export type DressInput = { width: number; height: number; terrain: string; pcSpawns: XY[]; enemySpawns: XY[]; enemyFootprints?: readonly number[] };
export type PlacedFeature = { label: string; kind: FeatureKind; tiles: XY[] };
export type Dressed = { terrain: string; labels: Array<{ x: number; y: number; text: string }>; placed: PlacedFeature[] };

const BLOCKERS: readonly string[] = [TERRAIN.wall, TERRAIN.lowwall];

// Lays the features on a drawn board. Deterministic for a seed.
export function dressBoard(input: DressInput, features: readonly PlaceFeature[], seed: number): Dressed {
  const { width, height } = input;
  const tiles = input.terrain.split("");
  const at = (x: number, y: number) => tiles[tileIndex(width, x, y)];
  const inside = (x: number, y: number) => x >= 1 && y >= 1 && x < width - 1 && y < height - 1;
  const spawns = [...input.pcSpawns, ...input.enemySpawns];
  const nearSpawn = (x: number, y: number) => spawns.some((spot) => Math.abs(spot.x - x) <= 1 && Math.abs(spot.y - y) <= 1);
  const mean = (spots: XY[]) => (spots.length ? spots.reduce((sum, spot) => sum + spot.x, 0) / spots.length : 0);
  const partyWest = !input.pcSpawns.length || !input.enemySpawns.length || mean(input.pcSpawns) <= mean(input.enemySpawns);
  let state = seed >>> 0 || 1;
  const rng = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  type Box = { x0: number; x1: number; y0: number; y1: number };
  const box = (where: FeatureWhere): Box => {
    const west: Box = { x0: 1, x1: 3, y0: 1, y1: height - 2 };
    const east: Box = { x0: width - 4, x1: width - 2, y0: 1, y1: height - 2 };
    switch (where) {
      case "west":
        return west;
      case "east":
        return east;
      case "north":
        return { x0: 1, x1: width - 2, y0: 1, y1: 2 };
      case "south":
        return { x0: 1, x1: width - 2, y0: height - 3, y1: height - 2 };
      case "far":
        return partyWest ? east : west;
      case "near":
        return partyWest ? west : east;
      case "walls":
        return { x0: 2, x1: width - 3, y0: 1, y1: 1 };
      default:
        return { x0: Math.floor(width / 3), x1: Math.ceil((2 * width) / 3), y0: Math.floor(height / 3), y1: Math.ceil((2 * height) / 3) };
    }
  };
  const placed: PlacedFeature[] = [];
  const blockerOf = new Map<number, number>();
  const open = (x: number, y: number) => inside(x, y) && at(x, y) === TERRAIN.floor && !nearSpawn(x, y);
  // No blocker beside another feature's, so there is a lane between them.
  const clearOfOthers = (x: number, y: number, mine: number) => {
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const owner = blockerOf.get(tileIndex(width, x + dx, y + dy));
        if (owner !== undefined && owner !== mine) {
          return false;
        }
      }
    }
    return true;
  };
  const whole: Box = { x0: 1, x1: width - 2, y0: 1, y1: height - 2 };
  const spotsIn = (area: Box): XY[] => {
    const spots: XY[] = [];
    for (let y = area.y0; y <= area.y1; y += 1) {
      for (let x = area.x0; x <= area.x1; x += 1) {
        spots.push({ x, y });
      }
    }
    // A seeded shuffle: the same place draws the same board.
    for (let index = spots.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(rng() * (index + 1));
      [spots[index], spots[swap]] = [spots[swap], spots[index]];
    }
    return spots;
  };
  // The rest of the board, nearest that side first. A cave's rock or a crowd
  // of enemies can leave a side with no room at all, and one cave board in
  // fifty (one in two with twenty combatants) opened without the shelves its
  // layout names.
  const spotsBeside = (area: Box): XY[] => {
    const off = (spot: XY) => Math.max(area.x0 - spot.x, spot.x - area.x1, area.y0 - spot.y, spot.y - area.y1);
    return spotsIn(whole).filter((spot) => off(spot) > 0).sort((a, b) => off(a) - off(b));
  };
  const solid = (x: number, y: number) => {
    const index = tileIndex(width, x, y);
    return x < 0 || y < 0 || x >= width || y >= height || BLOCKERS.includes(tiles[index]) || tiles[index] === TERRAIN.chasm || tiles[index] === TERRAIN.pit;
  };
  // The heroes a Huge creature or bigger can get beside, squeezing through
  // gaps one size smaller (SRD 5.1), from the nearest ground to its square
  // that holds it. A lane one square wide lets a Large one through, and no
  // bigger: a grid of desks shut a giant off from everyone on every second board.
  const giants = input.enemySpawns.flatMap((spawn, index) => ((input.enemyFootprints?.[index] ?? 1) > 2 ? [{ spawn, size: input.enemyFootprints![index] }] : []));
  const metBy = ({ spawn, size }: { spawn: XY; size: number }): string => {
    const fits = (x: number, y: number, side: number) => {
      for (let dy = 0; dy < side; dy += 1) {
        for (let dx = 0; dx < side; dx += 1) {
          if (solid(x + dx, y + dy)) {
            return false;
          }
        }
      }
      return true;
    };
    const away = (spot: XY) => Math.max(Math.abs(spot.x - spawn.x), Math.abs(spot.y - spawn.y));
    let seat: XY | null = null;
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        if ((!seat || away({ x, y }) < away(seat)) && fits(x, y, size)) {
          seat = { x, y };
        }
      }
    }
    if (!seat) {
      return "nowhere";
    }
    const side = size - 1;
    const met = new Set<number>();
    const seen = new Set<number>([tileIndex(width, seat.x, seat.y)]);
    const queue = [seat];
    while (queue.length) {
      const here = queue.pop()!;
      input.pcSpawns.forEach((hero, index) => {
        if (hero.x >= here.x - 1 && hero.x <= here.x + side && hero.y >= here.y - 1 && hero.y <= here.y + side) {
          met.add(index);
        }
      });
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const next = { x: here.x + dx, y: here.y + dy };
        const index = tileIndex(width, next.x, next.y);
        if (!seen.has(index) && fits(next.x, next.y, side)) {
          seen.add(index);
          queue.push(next);
        }
      }
    }
    return [...met].sort((a, b) => a - b).join(" ");
  };
  // Who can walk to whom: a mark for each combatant's square, the same mark
  // for two with a way between them.
  const ways = (): string => {
    const group = new Map<number, number>();
    spawns.forEach((spawn, own) => {
      const from = tileIndex(width, spawn.x, spawn.y);
      if (group.has(from)) {
        return;
      }
      group.set(from, own);
      const queue = [spawn];
      while (queue.length) {
        const here = queue.pop()!;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const x = here.x + dx;
          const y = here.y + dy;
          const index = tileIndex(width, x, y);
          if (group.has(index) || solid(x, y)) {
            continue;
          }
          group.set(index, own);
          queue.push({ x, y });
        }
      }
    });
    return [...spawns.map((spawn) => group.get(tileIndex(width, spawn.x, spawn.y))), ...giants.map(metBy)].join(",");
  };
  // As the board was drawn, before anything of the place stands on it.
  const drawnWays = ways();
  const lay = (feature: PlaceFeature, ch: string, pieces: number, length: number, area: Box) => {
    const mine = placed.length;
    const got: XY[] = [];
    let done = 0;
    const blocks = BLOCKERS.includes(ch);
    const layOn = (spots: XY[], most: number) => {
      for (const spot of spots) {
        if (done >= most) {
          break;
        }
        const run = Array.from({ length }, (_, step) => ({ x: spot.x + step, y: spot.y }));
        if (!run.every((tile) => open(tile.x, tile.y) && (!blocks || clearOfOthers(tile.x, tile.y, mine)))) {
          continue;
        }
        // Its own pieces stand apart too.
        if (blocks && got.some((other) => run.some((tile) => Math.abs(other.x - tile.x) <= 1 && Math.abs(other.y - tile.y) <= 1))) {
          continue;
        }
        for (const tile of run) {
          tiles[tileIndex(width, tile.x, tile.y)] = ch;
        }
        // Nobody is walled in: a piece that would part two combatants is not
        // set here, and the next square of its side is tried.
        if (blocks && ways() !== drawnWays) {
          for (const tile of run) {
            tiles[tileIndex(width, tile.x, tile.y)] = TERRAIN.floor;
          }
          continue;
        }
        for (const tile of run) {
          if (blocks) {
            blockerOf.set(tileIndex(width, tile.x, tile.y), mine);
          }
          got.push(tile);
        }
        done += 1;
      }
    };
    layOn(spotsIn(area), pieces);
    // Its side holds none of it: one piece on the nearest ground that does.
    if (!done) {
      layOn(spotsBeside(area), 1);
    }
    if (got.length) {
      placed.push({ label: feature.label, kind: feature.kind, tiles: got });
    }
  };
  const fill = (feature: PlaceFeature, ch: string, area: Box) => {
    const got: XY[] = [];
    const wets = (x: number, y: number) => inside(x, y) && (at(x, y) === TERRAIN.floor || at(x, y) === TERRAIN.difficult);
    const pour = (over: Box) => {
      for (let y = over.y0; y <= over.y1; y += 1) {
        for (let x = over.x0; x <= over.x1; x += 1) {
          if (wets(x, y)) {
            tiles[tileIndex(width, x, y)] = ch;
            got.push({ x, y });
          }
        }
      }
    };
    pour(area);
    // All rock there: a pool on the nearest ground.
    const nearest = got.length ? undefined : spotsBeside(area).find((spot) => wets(spot.x, spot.y));
    if (nearest) {
      pour({ x0: nearest.x - 1, x1: nearest.x + 1, y0: nearest.y - 1, y1: nearest.y + 1 });
    }
    if (got.length) {
      placed.push({ label: feature.label, kind: feature.kind, tiles: got });
    }
  };
  // Furniture and pillars first, on the dry floor they stand on; then the
  // water around them.
  const order = [...features].sort((a, b) => Number(a.kind === "water" || a.kind === "shallows") - Number(b.kind === "water" || b.kind === "shallows"));
  for (const feature of order) {
    const area = box(feature.where);
    const count = feature.spread === "grid" ? 6 : feature.spread === "few" ? 3 : 1;
    const middle: Box = { x0: 4, x1: width - 6, y0: 2, y1: height - 3 };
    switch (feature.kind) {
      case "cover":
        lay(feature, TERRAIN.lowwall, count, 2, feature.where === "any" || feature.spread === "grid" ? middle : area);
        break;
      case "pillar":
        lay(feature, TERRAIN.wall, feature.spread === "one" ? 1 : 4, 1, feature.where === "any" ? middle : area);
        break;
      case "rubble":
        lay(feature, TERRAIN.difficult, 3, 2, feature.where === "any" ? middle : area);
        break;
      case "shallows":
        fill(feature, TERRAIN.difficult, whole);
        break;
      case "water": {
        const centre = box("centre");
        const mid = Math.floor(width / 2);
        fill(
          feature,
          TERRAIN.water,
          feature.spread === "flood"
            ? whole
            : feature.spread === "band"
              ? { x0: mid - 1, x1: mid, y0: 1, y1: height - 2 }
              : feature.spread === "edge"
                ? area
                : feature.where === "any" || feature.where === "centre"
                  ? { x0: centre.x0 + 1, x1: centre.x1 - 1, y0: centre.y0 + 1, y1: centre.y1 - 1 }
                  : area,
        );
        break;
      }
      case "landmark": {
        // Named where it would stand: the open square nearest the middle of
        // that side, or nearest that side when it has none.
        const cy = Math.floor(height / 2);
        const cx = Math.floor(width / 2);
        const stands = (tile: XY) => inside(tile.x, tile.y) && !BLOCKERS.includes(at(tile.x, tile.y));
        const spot = spotsIn(area)
          .filter(stands)
          .sort((a, b) => Math.abs(a.y - cy) + Math.abs(a.x - (feature.where === "north" || feature.where === "south" ? cx : a.x)) - (Math.abs(b.y - cy) + Math.abs(b.x - (feature.where === "north" || feature.where === "south" ? cx : b.x))))[0] ?? spotsBeside(area).find(stands);
        if (spot) {
          placed.push({ label: feature.label, kind: feature.kind, tiles: [spot] });
        }
        break;
      }
    }
  }
  // One label a feature, on its middle square.
  const labels = placed.map((feature) => {
    const tile = feature.tiles[Math.floor(feature.tiles.length / 2)];
    return { x: tile.x, y: tile.y, text: feature.label };
  });
  return { terrain: tiles.join(""), labels, placed };
}

const WHAT: Record<FeatureKind, string> = {
  water: "water (swum at double cost)",
  shallows: "wading water (difficult ground)",
  cover: "half cover behind it, nothing walks through",
  pillar: "blocks movement and sight",
  rubble: "difficult ground",
  landmark: "named on the board",
};

// What start_encounter tells the GM of the board it drew from the place.
export function placedFeaturesLine(placed: readonly PlacedFeature[]): string {
  if (!placed.length) {
    return "";
  }
  const parts = placed.map((feature) => {
    const tile = feature.tiles[Math.floor(feature.tiles.length / 2)];
    const many = feature.tiles.length > 12 ? "across the floor" : `at (${tile.x},${tile.y})`;
    return `${feature.label} ${many}: ${WHAT[feature.kind]}`;
  });
  return `The board holds what this place's layout names. ${parts.join("; ")}. Narrate the fight on this ground; what the layout names and the board lacks is scenery only.`;
}
