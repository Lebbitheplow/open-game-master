import { TERRAIN, inBounds, isDrop, isOpening, sealsPassage, tileIndex, type XY } from "@/lib/battlemap/types";
import { footprintIndexes, footprintTiles, type Footprint } from "@/lib/battlemap/footprint";
import { nearestStand, restandOn, type Standing } from "@/lib/battlemap/ground-change";
import { doorKey, parseDoorKey, type DoorStates } from "@/lib/battlemap/scene";
import { BRUSH_CHARS } from "@/lib/battlemap/paint";
import { FRESH_STATE, type MovingPart, type PartState } from "@/lib/battlemap/moving-parts";
import { goesBySquare } from "@/lib/battlemap/part-state";

// What a moving part does to the board when it goes off, and when it goes
// back: the squares' new ground, the doors on them, and where everyone who
// was standing there ends up. Pure, and it writes nothing: the runner
// (src/lib/dm/moving-parts-run.ts) asks who leapt clear, applies the plan and
// drops whoever is left over the opening.

export type PartBoard = {
  // The drawing (doors, unseen walls and all) and the ground the engine walks.
  drawn: string;
  ground: string;
  width: number;
  height: number;
  doors: DoorStates;
};

// `leaps`: a creature that saved to leap clear, set down beside the opening
// rather than in it.
export type PartStanding = Standing & { leaps?: boolean };
type Move = { id: string; x: number; y: number };

export type PartPlan = {
  terrain: string;
  doors: DoorStates;
  squares: PartState["squares"];
  heldDoors: DoorStates;
  moves: Move[];
  // The squares that changed now, for the picture of it.
  changed: number[];
  // Whoever is over a pit that just opened: they fall in and stay there.
  // The drop is settled by its own rule (drops.ts).
  pitfall: string[];
};

export type PlanOutcome = PartPlan | { error: string } | { nothing: true };

const xyOf = (index: number, width: number): XY => ({ x: index % width, y: Math.floor(index / width) });
const NEAR = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

// The square block a turning part turns: the square its own squares fill, or
// the smallest square around them.
export function turningBlock(part: MovingPart): { x: number; y: number; size: number } {
  const xs = part.tiles.map((tile) => tile.x);
  const ys = part.tiles.map((tile) => tile.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, size: Math.max(Math.max(...xs) - x, Math.max(...ys) - y) + 1 };
}

// A quarter turn clockwise about the block, for the top left corner of
// something `footprint` squares across; `back` undoes one.
export function quarterTurn(block: { x: number; y: number; size: number }, at: XY, footprint: Footprint, back = false): XY {
  const dx = at.x - block.x;
  const dy = at.y - block.y;
  const far = block.size - footprint;
  return back ? { x: block.x + dy, y: block.y + far - dx } : { x: block.x + far - dy, y: block.y + dx };
}

// Where something standing `at` rides when the part travels or turns (`back`:
// as it returns, a room that turned three times all three), or null when the
// part leaves it where it is.
export function rideOf(part: MovingPart, width: number, back = false): (at: XY, footprint: Footprint) => XY | null {
  const does = part.does;
  if (does.kind === "move") {
    const [dx, dy] = back ? [-does.dx, -does.dy] : [does.dx, does.dy];
    const own = new Set(part.tiles.map((tile) => (back ? tileIndex(width, tile.x + does.dx, tile.y + does.dy) : tileIndex(width, tile.x, tile.y))));
    return (at, footprint) => (footprintIndexes(width, at, footprint).every((index) => own.has(index)) ? { x: at.x + dx, y: at.y + dy } : null);
  }
  if (does.kind === "turn") {
    const block = turningBlock(part);
    const turns = back ? part.state.fired % 4 : 1;
    return (at, footprint) =>
      at.x >= block.x && at.y >= block.y && at.x + footprint <= block.x + block.size && at.y + footprint <= block.y + block.size
        ? Array.from({ length: turns }).reduce<XY>((spot) => quarterTurn(block, spot, footprint, back), at)
        : null;
  }
  return () => null;
}

// The squares the part would change if it went off now, and to what. `only`:
// the squares stepped on, for a part that goes one square at a time.
export function partTargets(part: MovingPart, board: PartBoard, only?: readonly number[]): Map<number, string> | { error: string } {
  const { width, height, drawn } = board;
  const own = part.tiles.map((tile) => tileIndex(width, tile.x, tile.y));
  const out = new Map<number, string>();
  const put = (index: number, ch: string) => {
    // A locked door told to be a door is a change too: it opens.
    if (drawn[index] !== ch || (ch === TERRAIN.door && board.doors[doorKey(index % width, Math.floor(index / width))])) {
      out.set(index, ch);
    }
  };
  const does = part.does;
  switch (does.kind) {
    case "ground":
      own.filter((index) => !does.each || !only || only.includes(index)).forEach((index) => put(index, BRUSH_CHARS[does.to]));
      return out;
    case "grow": {
      const ch = BRUSH_CHARS[does.to];
      if (part.state.fired === 0) {
        own.forEach((index) => put(index, ch));
        return out;
      }
      for (const from of new Set([...own, ...part.state.squares.map(([index]) => index)])) {
        if (drawn[from] !== ch) {
          continue;
        }
        const { x, y } = xyOf(from, width);
        for (const [dx, dy] of NEAR) {
          const [nx, ny] = [x + dx, y + dy];
          const next = tileIndex(width, nx, ny);
          const open = nx > 0 && ny > 0 && nx < width - 1 && ny < height - 1;
          // Walls and shut doors hold it back, and it pours away over a drop.
          if (open && !sealsPassage(board.ground[next]) && !isDrop(board.ground[next])) {
            put(next, ch);
          }
        }
      }
      return out;
    }
    case "close": {
      const ch = BRUSH_CHARS[does.to];
      const left = new Set(own.filter((index) => drawn[index] !== ch));
      for (const index of left) {
        const { x, y } = xyOf(index, width);
        const rim = NEAR.some(([dx, dy]) => !left.has(tileIndex(width, x + dx, y + dy)));
        if (rim) {
          put(index, ch);
        }
      }
      return out;
    }
    case "move": {
      const landing = part.tiles.map((tile) => ({ x: tile.x + does.dx, y: tile.y + does.dy }));
      if (landing.some((at) => at.x < 1 || at.y < 1 || at.x > width - 2 || at.y > height - 2)) {
        return { error: "It would travel off the edge of the map." };
      }
      own.forEach((index) => out.set(index, BRUSH_CHARS[does.leaves]));
      part.tiles.forEach((tile, k) => out.set(tileIndex(width, landing[k].x, landing[k].y), drawn[tileIndex(width, tile.x, tile.y)]));
      return out;
    }
    case "turn": {
      const block = turningBlock(part);
      if (block.size < 2 || block.x < 1 || block.y < 1 || block.x + block.size > width - 1 || block.y + block.size > height - 1) {
        return { error: "The turning block does not fit on the map." };
      }
      for (const from of footprintTiles(block, block.size as Footprint)) {
        // Every square, alike or not: a bare room turns whoever stands in it.
        const to = quarterTurn(block, from, 1);
        out.set(tileIndex(width, to.x, to.y), drawn[tileIndex(width, from.x, from.y)]);
      }
      return out;
    }
    default:
      return out;
  }
}

// Who would be over the opening if these squares changed: on foot, with half
// or more of its space over it (the drop's own measure, drop-logic.ts).
export function overOpening(targets: ReadonlyMap<number, string>, width: number, token: PartStanding): boolean {
  if (!token.falls) {
    return false;
  }
  const own = footprintIndexes(width, token, token.footprint);
  return own.filter((index) => isOpening(targets.get(index) ?? "")).length * 2 >= own.length;
}

// The part's squares as it leaves them, carrying whoever rides it.
export function planPart(part: MovingPart, board: PartBoard, standing: PartStanding[], only?: readonly number[]): PlanOutcome {
  const targets = partTargets(part, board, only);
  if ("error" in targets) {
    return targets;
  }
  if (!targets.size) {
    return { nothing: true };
  }
  const { width } = board;
  const ride = rideOf(part, width);
  const doors: DoorStates = {};
  const heldDoors: DoorStates = { ...part.state.doors };
  for (const [key, state] of Object.entries(board.doors)) {
    const at = parseDoorKey(key);
    const touched = at !== null && targets.has(tileIndex(width, at.x, at.y));
    const goes = at ? ride(at, 1) : null;
    if (goes) {
      doors[doorKey(goes.x, goes.y)] = state;
    } else if (!touched) {
      doors[key] = state;
    }
    if ((touched || goes) && !(key in heldDoors) && !part.state.on) {
      heldDoors[key] = state;
    }
  }
  const squares = new Map(part.state.squares.map((entry) => [entry[0], entry]));
  for (const [index, ch] of targets) {
    squares.set(index, [index, squares.get(index)?.[1] ?? board.drawn[index], ch]);
  }
  return finish(board, targets, doors, heldDoors, [...squares.values()].sort((a, b) => a[0] - b[0]), standing, ride);
}

// The part back as it was drawn. A square the GM has painted since keeps the
// GM's paint. Refused while someone stands in what would close over them.
export function planBack(part: MovingPart, board: PartBoard, standing: PartStanding[]): PlanOutcome {
  const { width } = board;
  const targets = new Map<number, string>();
  for (const [index, was, now] of part.state.squares) {
    if (board.drawn[index] === now) {
      targets.set(index, was);
    }
  }
  const relocks = Object.keys(part.state.doors).length > 0;
  if (!targets.size && !relocks) {
    return { nothing: true };
  }
  const inside = standing.find((token) =>
    footprintIndexes(width, token, token.footprint).some((index) => board.drawn[index] === TERRAIN.pit && targets.has(index) && targets.get(index) !== TERRAIN.pit),
  );
  if (inside) {
    return { error: "Someone is down in the opening." };
  }
  const doors: DoorStates = {};
  for (const [key, state] of Object.entries(board.doors)) {
    const at = parseDoorKey(key);
    if (at && !targets.has(tileIndex(width, at.x, at.y))) {
      doors[key] = state;
    }
  }
  Object.assign(doors, part.state.doors);
  return finish(board, targets, doors, {}, [], standing, rideOf(part, width, true));
}

// The parts of a board as they were drawn, and the ground, the locks and the
// lights they moved put back: a board saved to the library is the map, not
// the moment.
export function asDrawn<Light extends XY>(parts: readonly MovingPart[], board: PartBoard, lights: readonly Light[]): { parts: MovingPart[]; terrain: string; doors: DoorStates; lights: Light[] } {
  let now = board;
  let lit = [...lights];
  // Newest first, so squares two parts changed come back in order.
  for (const part of parts.filter((entry) => entry.state.on).sort((a, b) => b.state.turn - a.state.turn)) {
    const back = planBack(part, now, []);
    if (!("error" in back) && !("nothing" in back)) {
      now = { ...now, drawn: back.terrain, doors: back.doors };
    }
    const ride = rideOf(part, board.width, true);
    lit = lit.map((light) => ({ ...light, ...(ride(light, 1) ?? {}) }));
  }
  return { parts: parts.map((part) => ({ ...part, state: { ...FRESH_STATE } })), terrain: now.drawn, doors: now.doors, lights: lit };
}

function finish(
  board: PartBoard,
  targets: Map<number, string>,
  doors: DoorStates,
  heldDoors: DoorStates,
  squares: PartState["squares"],
  standing: PartStanding[],
  ride: (at: XY, footprint: Footprint) => XY | null,
): PlanOutcome {
  const { width, height } = board;
  const drawn = board.drawn.split("");
  const after = board.ground.split("");
  for (const [index, ch] of targets) {
    drawn[index] = ch;
    const at = xyOf(index, width);
    after[index] = ch === TERRAIN.door && doors[doorKey(at.x, at.y)] ? TERRAIN.wall : ch;
  }
  const ground = after.join("");
  const placed = new Map<string, XY>();
  for (const token of standing) {
    const goes = ride(token, token.footprint);
    if (goes && footprintTiles(goes, token.footprint).every((tile) => inBounds(width, height, tile.x, tile.y))) {
      placed.set(token.id, goes);
    }
  }
  // Those who rode it are where it took them; whoever stood there gives way.
  const held = new Set<number>();
  for (const token of standing) {
    const at = placed.get(token.id);
    if (at) {
      footprintIndexes(width, at, token.footprint).forEach((index) => held.add(index));
    }
  }
  const everyone = new Set(held);
  for (const token of standing) {
    if (!placed.has(token.id)) {
      footprintIndexes(width, token, token.footprint).forEach((index) => everyone.add(index));
    }
  }
  // What a creature that leaps clear, or is shouldered aside, will not land in.
  const clear = ground.replace(/[_&]/g, TERRAIN.wall);
  for (const token of standing) {
    if (placed.has(token.id)) {
      continue;
    }
    const own = footprintIndexes(width, token, token.footprint);
    const crowded = own.some((index) => held.has(index));
    if (!crowded && !(token.leaps && overOpening(targets, width, token))) {
      continue;
    }
    own.forEach((index) => everyone.delete(index));
    held.forEach((index) => everyone.add(index));
    const spot = nearestStand(clear, width, height, token, token.footprint, everyone);
    if (spot) {
      placed.set(token.id, spot);
    }
    footprintIndexes(width, spot ?? token, token.footprint).forEach((index) => everyone.add(index));
  }
  const now = standing.map((token) => ({ ...token, ...(placed.get(token.id) ?? {}) }));
  const pushed = restandOn(ground, width, height, now);
  if ("error" in pushed) {
    return pushed;
  }
  for (const move of pushed) {
    placed.set(move.id, { x: move.x, y: move.y });
  }
  const moves = standing.flatMap((token): Move[] => {
    const at = placed.get(token.id);
    return at && (at.x !== token.x || at.y !== token.y) ? [{ id: token.id, x: at.x, y: at.y }] : [];
  });
  const opened = new Map([...targets].filter(([index, ch]) => ch === TERRAIN.pit && board.drawn[index] !== TERRAIN.pit));
  const pitfall = standing.filter((token) => !placed.has(token.id) && overOpening(opened, width, token)).map((token) => token.id);
  return {
    terrain: drawn.join(""),
    doors,
    squares,
    heldDoors,
    moves,
    changed: [...targets.keys()].sort((a, b) => a - b),
    pitfall,
  };
}

// Whether every pad is stood on (`all`), or any of them is. An object counts
// as the weight it is (a crate pushed onto a plate), except the plate or
// lever drawn on the pad itself.
const PAD_STAMPS = new Set(["pressure-plate", "lever", "portcullis-lever", "rug", "rug-round", "trapdoor-open", "sewer-grate"]);
export function padsCovered(
  pads: readonly XY[],
  all: boolean,
  standing: ReadonlyArray<{ x: number; y: number; footprint: Footprint; kind: string; stamp?: string; flying?: boolean }>,
): boolean {
  const covers = (pad: XY) =>
    standing.some(
      (token) =>
        !token.flying &&
        !(token.kind === "prop" && PAD_STAMPS.has(token.stamp ?? "")) &&
        pad.x >= token.x && pad.y >= token.y && pad.x < token.x + token.footprint && pad.y < token.y + token.footprint,
    );
  return pads.length > 0 && (all ? pads.every(covers) : pads.some(covers));
}

// The pads a walk came onto (or left), in the order it did: once for a part
// that goes as a whole, and once for every square of one that goes a square
// at a time, with the squares it was.
export type Tread = { part: MovingPart; at: XY; step: number; squares: number[] };
export function treads(input: {
  parts: readonly MovingPart[];
  width: number;
  footprint: Footprint;
  start: XY;
  walked: readonly XY[];
  // The walker, for the parts that only heed some.
  sets: (part: MovingPart) => boolean;
  padsOf: (part: MovingPart) => readonly XY[];
}): Tread[] {
  const { width, footprint } = input;
  const out: Tread[] = [];
  for (const part of input.parts) {
    const kind = part.on.kind;
    if ((kind !== "step" && kind !== "leave") || !input.sets(part)) {
      continue;
    }
    const pads = new Set(input.padsOf(part).map((pad) => tileIndex(width, pad.x, pad.y)));
    const under = (at: XY) => footprintIndexes(width, at, footprint).filter((index) => pads.has(index));
    let on = under(input.start);
    for (let step = 0; step < input.walked.length; step += 1) {
      const now = under(input.walked[step]);
      if (goesBySquare(part.does)) {
        const squares = kind === "step" ? now.filter((index) => !on.includes(index)) : on.filter((index) => !now.includes(index));
        if (squares.length) {
          out.push({ part, at: input.walked[step], step, squares });
        }
      } else if (kind === "step" ? now.length && !on.length : on.length && !now.length) {
        out.push({ part, at: input.walked[step], step, squares: kind === "step" ? now : on });
        break;
      }
      on = now;
    }
  }
  return out.sort((a, b) => a.step - b.step);
}

// Whether what the part does lands on the very square the walker is on: the
// walk ends there, instead of carrying them past the hole they just opened.
export function landsUnder(part: MovingPart, board: PartBoard, at: XY, footprint: Footprint): boolean {
  if (part.delay > 0) {
    return false;
  }
  if (part.does.kind === "map" || part.does.kind === "creature") {
    return true;
  }
  const own = footprintIndexes(board.width, at, footprint);
  if (part.does.kind === "trap" || part.does.kind === "prop") {
    return part.does.kind === "trap" && part.tiles.some((tile) => own.includes(tileIndex(board.width, tile.x, tile.y)));
  }
  const targets = partTargets(part, board, own);
  return !("error" in targets) && own.some((index) => targets.has(index));
}
