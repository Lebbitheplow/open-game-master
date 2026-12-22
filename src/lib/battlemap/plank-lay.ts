import { TERRAIN } from "@/lib/battlemap/types";

// How the boards of a moving part lie (BoardPlanks.tsx): which painted tile
// they are, and which way a bridge runs. Pure.

export type MapGenre = string | null | undefined;

// By setting, as skins.ts names them: a trapdoor in a server hall is no oak.
const PLATES: Record<string, string> = {
  cyberpunk: "/assets/tiles/floor/cp-deck-plating.webp",
  steampunk: "/assets/tiles/floor/sp-iron-plate-3.webp",
  post_apocalyptic: "/assets/tiles/floor/pa-rusted-plate.webp",
};
export const plankTile = (genre: MapGenre): string => PLATES[(genre ?? "").replace(/-/g, "_")] ?? "/assets/tiles/floor/wood-plank-dark-2.webp";

// Decks side by side are one bridge. `across`: it is walked from side to side
// of the map, so its boards stand upright.
export type Span = { x: number; y: number; width: number; height: number; squares: number[]; across: boolean };

const OPEN = new Set<string>([TERRAIN.water, TERRAIN.chasm, TERRAIN.pit, TERRAIN.wall, " "]);

export function spans(decks: readonly number[], terrain: string, width: number): Span[] {
  const left = new Set(decks);
  const out: Span[] = [];
  for (const start of decks) {
    if (!left.delete(start)) {
      continue;
    }
    const squares = [start];
    // Which ways off it there is footing, east to west and north to south.
    let sideways = 0;
    let upright = 0;
    for (const index of squares) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = (index % width) + dx;
        const next = index + dx + dy * width;
        if (x < 0 || x >= width || next < 0 || next >= terrain.length || squares.includes(next)) {
          continue;
        }
        if (left.delete(next)) {
          squares.push(next);
        } else if (!OPEN.has(terrain[next])) {
          if (dx) {
            sideways += 1;
          } else {
            upright += 1;
          }
        }
      }
    }
    const xs = squares.map((index) => index % width);
    const ys = squares.map((index) => Math.floor(index / width));
    const box = { x: Math.min(...xs), y: Math.min(...ys) };
    const size = { width: Math.max(...xs) - box.x + 1, height: Math.max(...ys) - box.y + 1 };
    out.push({ ...box, ...size, squares: squares.sort((a, b) => a - b), across: sideways === upright ? size.width >= size.height : sideways > upright });
  }
  return out;
}

// Each square's way in that bridge, for the bridge on its way: how its boards
// lie, and how far it slides as one piece from the bank it is worked from.
export type Laid = { across: boolean; dx: number; dy: number };

export function laid(decks: readonly number[], terrain: string, width: number): Map<number, Laid> {
  return new Map(
    spans(decks, terrain, width).flatMap((span) =>
      span.squares.map((index): [number, Laid] => [index, { across: span.across, dx: span.across ? -span.width : 0, dy: span.across ? 0 : -span.height }]),
    ),
  );
}
