import { partTargets } from "@/lib/battlemap/moving-parts-plan";
import { goesBySquare, padsOf, partKnown, partUsable, type MovingPart, type PartStyle } from "@/lib/battlemap/moving-parts";
import { chebyshev, tileIndex, type XY } from "@/lib/battlemap/types";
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
  mark: "lever" | "plate" | "way";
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
  // The newest change, for its look: the board draws it over the squares that
  // became something else.
  shift: { n: number; style: PartStyle } | null;
};

// A part's own name says what it is ("Mimic chest"), so it is told once it
// has gone off; a lever in plain sight is named, unless what it hides is a
// creature or a trap.
const nameShown = (part: MovingPart) => part.state.fired > 0 || part.state.found || !["creature", "trap", "map"].includes(part.does.kind);

export function viewParts(input: {
  parts: readonly MovingPart[];
  board: { drawn: string; ground: string; width: number; height: number; doors: DoorStates };
  explored: ReadonlySet<number>;
  mine: XY | null;
}): ViewParts | null {
  const { parts, board, explored, mine } = input;
  if (!parts.length) {
    return null;
  }
  const seen = (at: XY) => explored.has(tileIndex(board.width, at.x, at.y));
  const shown = parts.filter((part) => partKnown(part) && !part.state.off).flatMap((part): ViewPart[] => {
    const pads = padsOf(part).filter(seen);
    // A floor that already fell in is the hole itself; it needs no mark.
    const marked = part.on.kind === "use" || (part.pads.length > 0 && (part.on.kind === "step" || part.on.kind === "leave")) || part.state.found || part.does.kind === "map";
    return marked && pads.length
      ? [{
          id: part.id,
          name: nameShown(part) ? part.name : "",
          mark: part.on.kind === "use" ? "lever" : part.does.kind === "map" ? "way" : "plate",
          pads,
          use: partUsable(part),
          reach: Boolean(mine && pads.some((pad) => chebyshev(pad.x, pad.y, mine.x, mine.y) <= 1)),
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
  const newest = parts.reduce<MovingPart | null>((best, part) => (part.state.turn > (best?.state.turn ?? 0) ? part : best), null);
  return {
    parts: shown,
    cracks: [...cracks].filter((index) => explored.has(index)).sort((a, b) => a - b),
    shift: newest ? { n: newest.state.turn, style: newest.style } : null,
  };
}
