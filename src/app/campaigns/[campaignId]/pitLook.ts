import { TERRAIN } from "@/lib/battlemap/types";

// How a pit (TERRAIN.pit, "&") looks, as one list of shapes both boards
// paint: the play board in SVG (battleMapPit.tsx) and the map editor on its
// canvas (pitDraw.ts). A pit is ten feet deep, so unlike the gorge
// (battleMapCanyon.tsx) its floor is plain to see: packed earth and pebbles
// under short walls, a lit lip, and cut rungs where a wall can be climbed.
// Pit squares side by side share one hole, walls only round its rim.
//
// Every number is in a square of 32 units.

type Near = (dx: number, dy: number) => string;

// A fade across a box, from its first edge to its last: "down" from the top,
// "right" from the left, and so on.
type Fade = { way: "down" | "up" | "right" | "left"; stops: ReadonlyArray<readonly [number, string, number]> };

export type PitShape =
  | { kind: "box"; x: number; y: number; w: number; h: number; fill: string }
  | { kind: "fade"; x: number; y: number; w: number; h: number; fade: PitFadeName }
  | { kind: "dot"; cx: number; cy: number; rx: number; ry: number; fill: string; opacity: number }
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number; stroke: string; opacity: number; width: number };

const FAR = 11;
const SIDE = 5;
const NEAR = 7;

export const PIT_FADES = {
  // The far wall, which we look down at: lit at the lip, dark at its foot.
  north: { way: "down", stops: [[0, "#7b6b54", 1], [0.35, "#54483a", 1], [0.88, "#2a231b", 1], [1, "#1a1510", 0.6]] },
  west: { way: "right", stops: [[0, "#4f4436", 1], [0.8, "#241e17", 0.95], [1, "#1a1510", 0]] },
  east: { way: "left", stops: [[0, "#6a5c49", 1], [0.8, "#2b241c", 0.95], [1, "#1a1510", 0]] },
  // The near rim's shadow over the floor.
  south: { way: "up", stops: [[0, "#000000", 0.75], [1, "#000000", 0]] },
  // What the walls keep off the floor below them.
  foot: { way: "down", stops: [[0, "#000000", 0.5], [1, "#000000", 0]] },
} as const satisfies Record<string, Fade>;
export type PitFadeName = keyof typeof PIT_FADES;

export const PIT_FLOOR = "#3b3024";

// The same jitter for a square wherever it is drawn (canyonDraw.ts).
function jitter(x: number, y: number, salt: number): number {
  const n = Math.sin((x + salt * 57.3) * 269.5 + (y - salt * 19.7) * 183.3) * 43758.5453;
  return n - Math.floor(n);
}

export function pitShapes(x: number, y: number, near: Near): PitShape[] {
  // Unexplored or off the map: nothing is known of a rim there.
  const rim = (dx: number, dy: number) => near(dx, dy) !== TERRAIN.pit && near(dx, dy) !== " ";
  const n = rim(0, -1);
  const s = rim(0, 1);
  const w = rim(-1, 0);
  const e = rim(1, 0);
  const out: PitShape[] = [{ kind: "box", x: 0, y: 0, w: 32, h: 32, fill: PIT_FLOOR }];
  for (let k = 0; k < 6; k += 1) {
    const size = 0.8 + jitter(x, y, 30 + k) * 1.7;
    out.push({
      kind: "dot",
      cx: 4 + jitter(x, y, 10 + k) * 24,
      cy: 5 + jitter(x, y, 20 + k) * 23,
      rx: size,
      ry: size * 0.7,
      fill: k % 2 ? "#6d5d48" : "#211a13",
      opacity: 0.65,
    });
  }
  if (n) out.push({ kind: "fade", x: 0, y: FAR, w: 32, h: 6, fade: "foot" });
  if (s) out.push({ kind: "fade", x: 0, y: 32 - NEAR, w: 32, h: NEAR, fade: "south" });
  if (w) out.push({ kind: "fade", x: 0, y: 0, w: SIDE, h: 32, fade: "west" });
  if (e) out.push({ kind: "fade", x: 32 - SIDE, y: 0, w: SIDE, h: 32, fade: "east" });
  if (n) {
    out.push({ kind: "fade", x: 0, y: 0, w: 32, h: FAR, fade: "north" });
    for (const at of [3.4, 6.6]) {
      const dip = (jitter(x, y, 40 + at) - 0.5) * 1.2;
      out.push({ kind: "line", x1: 0, y1: at, x2: 32, y2: at + dip, stroke: "#000000", opacity: 0.35, width: 0.7 });
    }
  } else {
    // An inside corner of the rim: the far wall runs on round it.
    if (!w && rim(-1, -1)) out.push({ kind: "fade", x: 0, y: 0, w: SIDE, h: FAR, fade: "north" });
    if (!e && rim(1, -1)) out.push({ kind: "fade", x: 32 - SIDE, y: 0, w: SIDE, h: FAR, fade: "north" });
  }
  // The way out: rungs cut into the far wall at the hole's west end.
  if (n && w) {
    for (const at of [2.6, 5.4, 8.2]) {
      out.push({ kind: "line", x1: 9, y1: at + 0.7, x2: 16, y2: at + 0.7, stroke: "#000000", opacity: 0.55, width: 1.3 });
      out.push({ kind: "line", x1: 9, y1: at, x2: 16, y2: at, stroke: "#d8c49c", opacity: 0.9, width: 1 });
    }
  }
  if (n) out.push({ kind: "line", x1: 0, y1: 0.7, x2: 32, y2: 0.7, stroke: "#e3d3b2", opacity: 0.85, width: 1.4 });
  if (w) out.push({ kind: "line", x1: 0.7, y1: 0, x2: 0.7, y2: 32, stroke: "#d2c19f", opacity: 0.65, width: 1.3 });
  if (e) out.push({ kind: "line", x1: 31.3, y1: 0, x2: 31.3, y2: 32, stroke: "#c4b391", opacity: 0.55, width: 1.3 });
  if (s) out.push({ kind: "line", x1: 0, y1: 31.3, x2: 32, y2: 31.3, stroke: "#c4b391", opacity: 0.6, width: 1.3 });
  return out;
}
