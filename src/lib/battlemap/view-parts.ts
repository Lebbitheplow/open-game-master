import { partTargets, turningBlock } from "@/lib/battlemap/moving-parts-plan";
import { padsOf, type MovingPart, type PartStyle } from "@/lib/battlemap/moving-parts";
import { goesBySquare, partKnown, partUsable } from "@/lib/battlemap/part-state";
import { footprintDistance, type Footprint } from "@/lib/battlemap/footprint";
import { TERRAIN, tileIndex, type XY } from "@/lib/battlemap/types";
import type { DoorStates } from "@/lib/battlemap/scene";

// What a board's moving parts look like to one viewer (the parts themselves:
// moving-parts.ts). A player's board carries only the ones their party can
// see, found or has watched go off, where they have explored: a name, a
// handle to pull and the squares that are giving way. What a part will do,
// and that there is one at all, is the GM's.

export type ViewPart = {
  id: string;
  // "" for one whose name the players have not earned: the board calls it a
  // lever or a plate.
  name: string;
  // How the board marks it: a handle or a plate set apart from what it
  // moves, a way through, or the moving squares themselves.
  mark: "lever" | "plate" | "way" | "ground";
  pads: XY[];
  // Someone could work it, and the viewer's own character stands beside it.
  use: boolean;
  reach: boolean;
  on: boolean;
};

export type ViewParts = {
  parts: ViewPart[];
  // Squares about to change: cracked ground everyone can see.
  cracks: number[];
  // Squares of open water or drop that a sliding part bridges now.
  decks: number[];
  // The newest change, for its look: the board draws it over the squares that
  // became something else.
  shift: PartShift | null;
};

export type PartShift = {
  n: number;
  style: PartStyle;
  // The squares that rode, as they lay before, and where they went: across
  // the board, or round in a quarter turn (1 clockwise, -1 back).
  ride: { from: number[]; dx: number; dy: number; turn: -1 | 0 | 1 } | null;
};

// A part's own name says what it is ("Mimic chest"), so it is told once it
// has gone off in front of them; a lever in plain sight is named, unless what
// it hides is a creature or a trap.
export const nameShown = (part: MovingPart) => part.state.seen || part.state.found || (part.shown && !["creature", "trap", "map"].includes(part.does.kind));

const BRIDGED = new Set<string>([TERRAIN.water, TERRAIN.chasm]);

// Every square a part has a hand in: where it lies, what it changed, and
// where a platform goes.
export function partSquares(part: MovingPart, width: number): number[] {
  const { does } = part;
  const own = part.tiles.map((tile) => tileIndex(width, tile.x, tile.y));
  const landing = does.kind === "move" ? part.tiles.map((tile) => tileIndex(width, tile.x + does.dx, tile.y + does.dy)) : [];
  return [...new Set([...own, ...landing, ...part.state.squares.map(([index]) => index)])];
}

export function viewParts(input: {
  parts: readonly MovingPart[];
  board: { drawn: string; ground: string; width: number; height: number; doors: DoorStates };
  explored: ReadonlySet<number>;
  // The viewer's own character, with the mount's space while they ride.
  mine: (XY & { footprint?: Footprint }) | null;
}): ViewParts | null {
  const { parts, board, explored, mine } = input;
  const seen = (at: XY) => explored.has(tileIndex(board.width, at.x, at.y));
  const shown = parts.filter((part) => partKnown(part) && !part.state.off).flatMap((part): ViewPart[] => {
    const pads = padsOf(part).filter(seen);
    // A floor that already fell in is the hole itself; it needs no mark.
    const marked = part.on.kind === "use" || (part.pads.length > 0 && (part.on.kind === "step" || part.on.kind === "leave")) || part.state.found || part.does.kind === "map";
    return marked && pads.length
      ? [{
          id: part.id,
          name: nameShown(part) ? part.name : "",
          mark: part.does.kind === "map" ? "way" : !part.pads.length ? "ground" : part.on.kind === "use" ? "lever" : "plate",
          pads,
          use: partUsable(part),
          reach: Boolean(mine && pads.some((pad) => footprintDistance(pad, 1, mine, mine.footprint ?? 1) <= 1)),
          on: part.state.on,
        }]
      : [];
  });
  const cracks = new Set<number>();
  for (const part of parts) {
    if (part.state.off) {
      continue;
    }
    part.state.waiting.forEach(([index]) => cracks.add(index));
    if (part.state.due !== null && !goesBySquare(part.does)) {
      const targets = partTargets(part, board);
      if (!("error" in targets) && part.does.kind !== "turn" && part.does.kind !== "move") {
        [...targets.keys()].forEach((index) => cracks.add(index));
      }
    }
  }
  // The newest one on ground this viewer knows: a change out of their sight is
  // not told, nor that anything on this map can change.
  const newest = parts
    .filter((part) => part.state.turn > 0 && partSquares(part, board.width).some((index) => explored.has(index)))
    .reduce<MovingPart | null>((best, part) => (part.state.turn > (best?.state.turn ?? 0) ? part : best), null);
  const known = [...cracks].filter((index) => explored.has(index)).sort((a, b) => a - b);
  const decks = parts
    .filter((part) => part.style === "slide" && part.does.kind === "ground" && part.state.on)
    .flatMap((part) => part.state.squares)
    .filter(([index, was, now]) => BRIDGED.has(was) && now === TERRAIN.floor && board.drawn[index] === now && explored.has(index))
    .map(([index]) => index);
  if (!shown.length && !known.length && !decks.length && !newest) {
    return null;
  }
  return {
    parts: shown,
    cracks: known,
    decks,
    shift: newest ? { n: newest.state.turn, style: newest.style, ride: rideNow(newest, board.width, explored) } : null,
  };
}

function rideNow(part: MovingPart, width: number, explored: ReadonlySet<number>): PartShift["ride"] {
  const seen = (squares: number[]) => squares.filter((index) => explored.has(index));
  const { does, state } = part;
  if (does.kind === "move") {
    const start = part.tiles.map((tile) => (state.on ? tileIndex(width, tile.x, tile.y) : tileIndex(width, tile.x + does.dx, tile.y + does.dy)));
    return { from: seen(start), dx: state.on ? does.dx : 0 - does.dx, dy: state.on ? does.dy : 0 - does.dy, turn: 0 };
  }
  if (does.kind === "turn") {
    const block = turningBlock(part);
    const start = Array.from({ length: block.size ** 2 }, (_, k) => tileIndex(width, block.x + (k % block.size), block.y + Math.floor(k / block.size)));
    return { from: seen(start), dx: 0, dy: 0, turn: state.on ? 1 : -1 };
  }
  return null;
}
