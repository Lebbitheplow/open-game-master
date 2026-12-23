import { TERRAIN } from "@/lib/battlemap/types";

// A pit (TERRAIN.pit, "&") cut into a painted board. It is made of the same
// painted tiles as the ground round it: a wall tile seen from the front for
// the sides of the hole and a floor tile, in shade, for its bottom, chosen per
// skin below. A hole drawn any other way stands out from a painted floor.
// Pit squares side by side share one hole, walls only round its rim. The
// board without the painted sets draws its own (pitLook.ts).

// A tile by its id, and which of its variants when the first will not do.
type PitTile = string | readonly [id: string, variant: number];
export type PitArt = { wall: PitTile; floor: PitTile };

const EARTH: PitArt = { wall: "wall-earth-cut", floor: "mud-flat" };
const MASONRY: PitTile = ["flagstone-granite", 2];

// Keyed by skin id (src/lib/battlemap/skins.ts).
export const PIT_ART: Record<string, PitArt> = {
  "stone-dungeon": { wall: MASONRY, floor: "dirt-packed" },
  cavern: { wall: "wall-cave-rock", floor: "cave-rock-smooth" },
  "forest-floor": EARTH,
  mire: { wall: "wall-earth-cut", floor: "peat-swamp" },
  "river-bank": { wall: "wall-earth-cut", floor: "sand-beach" },
  "open-ground": { wall: "wall-earth-cut", floor: "dirt-cracked" },
  "sunken-crypt": { wall: "wall-sandstone-carved", floor: "flagstone-cracked" },
  "overgrown-ruin": { wall: "wall-sandstone-carved", floor: "mud-flat" },
  "volcanic-deep": { wall: "wall-volcanic", floor: "ash-grey" },
  "ship-deck": { wall: "wall-wood-plank", floor: "wood-plank-dark" },
  temple: { wall: "wall-sandstone-carved", floor: "marble-polished" },
  sewer: { wall: "hr-wall-mould-brick", floor: "mud-flat" },
  frozen: { wall: "wall-ice", floor: "ice-sheet" },
  desert: { wall: "wall-adobe", floor: "sand-desert" },
  laboratory: { wall: MASONRY, floor: "slate-tile" },
  tavern: { wall: "hr-wall-boarded", floor: "wood-plank-dark" },
  "cp-street": { wall: "cp-wall-concrete-barrier", floor: "cp-concrete-plaza" },
  "cp-corp": { wall: "cp-wall-chrome", floor: "cp-server-floor" },
  "cp-yard": { wall: "cp-wall-container", floor: "cp-concrete-plaza" },
  "sp-foundry": { wall: "sp-wall-iron-lattice", floor: "sp-iron-plate" },
  "sp-street": { wall: "sp-wall-brick-soot", floor: "sp-cobbles-gaslit" },
  "pa-highway": { wall: "wall-earth-cut", floor: "pa-dead-earth" },
  "pa-bunker": { wall: "pa-wall-corrugated", floor: "pa-bunker-concrete" },
  "hr-manor": { wall: "hr-wall-mould-brick", floor: "hr-boards-rotten" },
  "hr-flesh": { wall: "hr-wall-flesh", floor: "hr-flesh-floor" },
  "my-townhouse": { wall: "wall-brick-red", floor: "wood-plank-dark" },
  "my-alley": { wall: "wall-brick-red", floor: "my-cobbles-wet" },
};

export const pitArt = (skinId: string): PitArt => PIT_ART[skinId] ?? EARTH;

export const pitTile = (tile: PitTile): { id: string; variant: number } => (typeof tile === "string" ? { id: tile, variant: 0 } : { id: tile[0], variant: tile[1] });

type Board = { terrain: string; width: number; height: number };
// Which sides of a square are the hole's own, and whether a wall beside it
// turns away at its far corners.
export type PitSides = { x: number; y: number; n: boolean; s: boolean; w: boolean; e: boolean; nw: boolean; ne: boolean };

export function pitSides({ terrain, width, height }: Board): PitSides[] {
  // Off the map or unexplored: nothing is known of a rim there.
  const rim = (x: number, y: number) => {
    const ch = x < 0 || y < 0 || x >= width || y >= height ? " " : terrain[y * width + x];
    return ch !== TERRAIN.pit && ch !== " ";
  };
  const out: PitSides[] = [];
  for (let index = terrain.indexOf(TERRAIN.pit); index >= 0; index = terrain.indexOf(TERRAIN.pit, index + 1)) {
    const x = index % width;
    const y = Math.floor(index / width);
    const [n, s, w, e] = [rim(x, y - 1), rim(x, y + 1), rim(x - 1, y), rim(x + 1, y)];
    out.push({ x, y, n, s, w, e, nw: !n && !w && rim(x - 1, y - 1), ne: !n && !e && rim(x + 1, y - 1) });
  }
  return out;
}

// How much of a square each wall takes on screen: the far one we look at,
// the two at the sides, and the near one, which its own rim all but hides.
const FAR = 0.4;
const SIDE = 0.17;
const NEAR = 0.06;
// Squares per repeat of the two tiles.
const WALL_SPAN = 1.6;
const FLOOR_SPAN = 2.2;

type Point = readonly [number, number];

export function drawPits(context: CanvasRenderingContext2D, board: Board, cell: number, art: { wall: CanvasImageSource; floor: CanvasImageSource }): void {
  const sides = pitSides(board);
  const [far, side, near] = [FAR * cell, SIDE * cell, NEAR * cell];
  // A tile laid in squares from (x, y), upright or turned for a side wall.
  const laid = (image: CanvasImageSource, span: number, x = 0, y = 0, turned = false) => {
    const tile = document.createElement("canvas");
    tile.width = tile.height = Math.max(1, Math.round(span * cell));
    const own = tile.getContext("2d");
    if (own) {
      own.imageSmoothingQuality = "high";
      own.drawImage(image, 0, 0, tile.width, tile.height);
    }
    const pattern = context.createPattern(tile, "repeat") ?? "#1a1510";
    if (typeof pattern !== "string") {
      pattern.setTransform(new DOMMatrix().translate(x, y).rotate(turned ? 90 : 0));
    }
    return pattern;
  };
  const shape = (points: readonly Point[], fill: string | CanvasPattern | CanvasGradient) => {
    context.beginPath();
    points.forEach(([x, y], k) => (k ? context.lineTo(x, y) : context.moveTo(x, y)));
    context.closePath();
    context.fillStyle = fill;
    context.fill();
  };
  // Shadow from one line to another, by how dark it is at each.
  const shade = ([x0, y0]: Point, [x1, y1]: Point, from: number, to: number) => {
    const fade = context.createLinearGradient(x0, y0, x1, y1);
    fade.addColorStop(0, `rgba(6, 4, 3, ${from})`);
    fade.addColorStop(1, `rgba(6, 4, 3, ${to})`);
    return fade;
  };
  const line = (points: readonly Point[], colour: string, wide: number) => {
    context.strokeStyle = colour;
    context.lineWidth = Math.max(1, wide * cell);
    context.beginPath();
    points.forEach(([x, y], k) => (k % 2 ? context.lineTo(x, y) : context.moveTo(x, y)));
    context.stroke();
  };

  context.save();
  context.lineCap = "square";
  const floor = laid(art.floor, FLOOR_SPAN);
  for (const { x, y, n, s, w, e, nw, ne } of sides) {
    const [l, t, r, b] = [x * cell, y * cell, (x + 1) * cell, (y + 1) * cell];
    context.save();
    context.beginPath();
    context.rect(l, t, cell, cell);
    context.clip();
    shape([[l, t], [r, t], [r, b], [l, b]], floor);
    shape([[l, t], [r, t], [r, b], [l, b]], "rgba(6, 4, 3, 0.5)");
    // What each wall keeps off the floor at its foot.
    if (n) shape([[l, t + far], [r, t + far], [r, t + far + 0.3 * cell], [l, t + far + 0.3 * cell]], shade([0, t + far], [0, t + far + 0.3 * cell], 0.75, 0));
    if (w) shape([[l + side, t], [l + side + 0.3 * cell, t], [l + side + 0.3 * cell, b], [l + side, b]], shade([l + side, 0], [l + side + 0.3 * cell, 0], 0.7, 0));
    if (e) shape([[r - side, t], [r - side - 0.16 * cell, t], [r - side - 0.16 * cell, b], [r - side, b]], shade([r - side, 0], [r - side - 0.16 * cell, 0], 0.5, 0));
    if (s) shape([[l, b], [r, b], [r, b - 0.28 * cell], [l, b - 0.28 * cell]], shade([0, b], [0, b - 0.28 * cell], 0.7, 0));
    // A wall: rim first, then its foot, mitred where two meet. The light
    // falls from the north west, as on the rest of the board.
    const wall = (points: readonly [Point, Point, Point, Point], paint: string | CanvasPattern, lit: readonly [Point, Point, number, number]) => {
      shape(points, paint);
      shape(points, shade(...lit));
      line([points[2], points[3]], "rgba(8, 6, 5, 0.85)", 0.022);
    };
    const footN = t + (n ? far : 0);
    const footS = b - (s ? near : 0);
    if (w) wall([[l, t], [l, b], [l + side, footS], [l + side, footN]], laid(art.wall, WALL_SPAN, l + side, 0, true), [[l, 0], [l + side, 0], 0.42, 0.88]);
    if (e) wall([[r, t], [r, b], [r - side, footS], [r - side, footN]], laid(art.wall, WALL_SPAN, r, 0, true), [[r, 0], [r - side, 0], 0.15, 0.75]);
    if (s) wall([[l, b], [r, b], [r - (e ? side : 0), b - near], [l + (w ? side : 0), b - near]], laid(art.wall, WALL_SPAN, 0, b), [[0, b], [0, b - near], 0.7, 0.92]);
    if (n) {
      wall([[l, t], [r, t], [r - (e ? side : 0), t + far], [l + (w ? side : 0), t + far]], laid(art.wall, WALL_SPAN, 0, t), [[0, t], [0, t + far], 0.05, 0.74]);
      if (w) line([[l, t], [l + side, t + far]], "rgba(8, 6, 5, 0.8)", 0.02);
      if (e) line([[r, t], [r - side, t + far]], "rgba(8, 6, 5, 0.8)", 0.02);
    }
    // Where the rock beside the next square ends: the corner of it, a sliver
    // of its side and of its far face.
    for (const [on, edge, foot, dark] of [[nw, l, l + side, 0.42], [ne, r, r - side, 0.15]] as const) {
      if (!on) continue;
      const cheek: Point[] = [[edge, t], [foot, t], [foot, t + far]];
      const face: Point[] = [[edge, t], [foot, t + far], [edge, t + far]];
      shape(cheek, laid(art.wall, WALL_SPAN, Math.max(edge, foot), 0, true));
      shape(cheek, shade([edge, 0], [foot, 0], dark, dark + 0.5));
      shape(face, laid(art.wall, WALL_SPAN, 0, t));
      shape(face, shade([0, t], [0, t + far], 0.05, 0.74));
      line([[edge, t], [foot, t + far], [foot, t + far], [foot, t], [foot, t + far], [edge, t + far]], "rgba(8, 6, 5, 0.8)", 0.02);
    }
    context.restore();
  }
  // The rim: the ink line and the lit edge the painter gives its walls.
  for (const [colour, wide, inset] of [["#0d0b09", 0.06, 0], ["rgba(255, 243, 224, 0.38)", 0.028, -0.035 * cell]] as const) {
    const edges = sides.flatMap(({ x, y, n, s, w, e }): Point[] => {
      const [l, t, r, b] = [x * cell, y * cell, (x + 1) * cell, (y + 1) * cell];
      return [
        ...(n ? ([[l, t + inset], [r, t + inset]] as Point[]) : []),
        ...(s ? ([[l, b - inset], [r, b - inset]] as Point[]) : []),
        ...(w ? ([[l + inset, t], [l + inset, b]] as Point[]) : []),
        ...(e ? ([[r - inset, t], [r - inset, b]] as Point[]) : []),
      ];
    });
    line(edges, colour, wide);
  }
  context.restore();
}
