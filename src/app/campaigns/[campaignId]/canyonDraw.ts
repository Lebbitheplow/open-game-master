import { apparentWalls } from "@/lib/battlemap/unseen";
import { TERRAIN } from "@/lib/battlemap/types";

// The mirror canyon's marks on the map editor's canvas
// (docs/mirror-canyon-audit-2026-12-13.md), split from terrainDraw.ts. The
// editor shows the GM's own drawing, so every unseen platform and wall is
// drawn here, faded with the marks that say players cannot see it. The play
// board draws the same pieces in SVG (battleMapCanyon.tsx): a gorge with its
// cliff faces, a floating stone slab, a pane of force, a framed mirror and a
// still glassy pool, so what a brush lays down looks like what the table sees.

// What each unseen wall stands over, as the server reads it (unseen.ts
// apparentWalls): the drop for one hung in the canyon's air, floor for one
// across a corridor. Empty when the map has none, so an ordinary map pays
// nothing.
export function canyonGround(terrain: string, width: number, height: number): Map<number, string> {
  return terrain.indexOf(TERRAIN.unseenwall) >= 0 ? apparentWalls(terrain, width, height) : new Map();
}

// The character a square is drawn as underneath its marks: an unseen wall is
// the ground it stands over, everything else itself.
export function groundChar(ch: string, index: number, under: ReadonlyMap<number, string>): string {
  if (ch !== TERRAIN.unseenwall) {
    return ch;
  }
  const ground = under.get(index);
  return ground === TERRAIN.chasm ? TERRAIN.chasm : TERRAIN.floor;
}

function dropLike(terrain: string, index: number, under: ReadonlyMap<number, string>): boolean {
  const ch = terrain[index];
  return ch === TERRAIN.chasm || ch === TERRAIN.platform || (ch === TERRAIN.unseenwall && under.get(index) === TERRAIN.chasm);
}

// The same per-square jitter wherever a square is drawn.
function jitter(x: number, y: number, salt: number): number {
  const n = Math.sin((x + salt * 57.3) * 269.5 + (y - salt * 19.7) * 183.3) * 43758.5453;
  return n - Math.floor(n);
}

export type CanyonSquare = {
  terrain: string;
  width: number;
  height: number;
  x: number;
  y: number;
  tile: number;
  under: ReadonlyMap<number, string>;
  // Over the painted picture, which already shows the gorge and the mirrors:
  // only the slabs and the panes it never paints are drawn.
  overPicture?: boolean;
};

// Draws a square's canyon marks, if it has any.
export function drawCanyonMarks(context: CanvasRenderingContext2D, square: CanyonSquare) {
  const { terrain, width, height, x, y, tile, under } = square;
  const index = y * width + x;
  const ch = terrain[index];
  const px = x * tile;
  const py = y * tile;
  const near = (dx: number, dy: number) => {
    const nx = x + dx;
    const ny = y + dy;
    return nx < 0 || ny < 0 || nx >= width || ny >= height ? " " : terrain[ny * width + nx];
  };
  if (!square.overPicture && dropLike(terrain, index, under)) {
    drawGorge(context, square);
  }
  if (ch === TERRAIN.platform) {
    context.save();
    context.globalAlpha = 0.45;
    drawSlab(context, px, py, tile);
    context.restore();
    drawHiddenEdge(context, px, py, tile);
    drawHiddenBadge(context, px + tile * 0.83, py + tile * 0.17, tile);
  } else if (ch === TERRAIN.unseenwall) {
    context.save();
    context.globalAlpha = 0.5;
    drawForcePane(context, px, py, tile, near);
    context.restore();
    if ([[-1, 0], [0, -1], [-1, -1], [1, -1]].every(([dx, dy]) => near(dx, dy) !== TERRAIN.unseenwall)) {
      drawHiddenBadge(context, px + tile * 0.83, py + tile * 0.17, tile);
    }
  } else if (!square.overPicture && ch === TERRAIN.mirrorwall) {
    drawMirrorPanes(context, px, py, tile, near);
  } else if (!square.overPicture && ch === TERRAIN.mirrorpool) {
    drawPool(context, px, py, tile, near);
  }
}

// The gorge seen from above: the dim floor far below, the cliff faces under
// each rim (widest on the north, the far wall we look down at), the near
// rim's shadow, and a lit rocky lip.
function drawGorge(context: CanvasRenderingContext2D, square: CanyonSquare) {
  const { terrain, width, height, x, y, tile, under } = square;
  const px = x * tile;
  const py = y * tile;
  const ledge = (nx: number, ny: number) => nx >= 0 && ny >= 0 && nx < width && ny < height && !dropLike(terrain, ny * width + nx, under);
  const rim = { n: ledge(x, y - 1), s: ledge(x, y + 1), w: ledge(x - 1, y), e: ledge(x + 1, y), nw: ledge(x - 1, y - 1), ne: ledge(x + 1, y - 1) };
  context.save();
  context.fillStyle = "#070a11";
  context.fillRect(px, py, tile, tile);
  // Dim boulders far below, under a cold haze.
  context.fillStyle = "rgba(30, 40, 56, 0.7)";
  for (let k = 0; k < 2; k += 1) {
    context.beginPath();
    context.ellipse(px + tile * (0.2 + jitter(x, y, 20 + k) * 0.6), py + tile * (0.2 + jitter(x, y, 30 + k) * 0.6), tile * 0.16, tile * 0.08, 0, 0, Math.PI * 2);
    context.fill();
  }
  context.fillStyle = "rgba(31, 51, 86, 0.16)";
  context.fillRect(px, py, tile, tile);
  const faceN = tile * 0.47;
  const side = tile * 0.25;
  const band = (x0: number, y0: number, x1: number, y1: number, stops: Array<[number, string]>, rect: [number, number, number, number]) => {
    const g = context.createLinearGradient(x0, y0, x1, y1);
    for (const [at, colour] of stops) g.addColorStop(at, colour);
    context.fillStyle = g;
    context.fillRect(...rect);
  };
  const strata = (horizontal: boolean, depth: number, flip: boolean) => {
    context.lineWidth = Math.max(0.6, tile / 40);
    for (const at of horizontal ? [0.1, 0.2, 0.29, 0.38] : [0.075, 0.155]) {
      const d = at * tile;
      if (d > depth - 1) continue;
      context.strokeStyle = `rgba(0, 0, 0, ${0.6 * (1 - d / depth)})`;
      context.beginPath();
      if (horizontal) {
        context.moveTo(px, py + d);
        context.quadraticCurveTo(px + tile / 2, py + d + (jitter(x, y, 40) - 0.5) * tile * 0.05, px + tile, py + d);
      } else {
        const lx = flip ? px + tile - d : px + d;
        context.moveTo(lx, py);
        context.quadraticCurveTo(lx + (jitter(x, y, 41) - 0.5) * tile * 0.05, py + tile / 2, lx, py + tile);
      }
      context.stroke();
    }
  };
  if (rim.s) {
    band(0, py + tile, 0, py + tile * 0.69, [[0, "rgba(0,0,0,0.8)"], [1, "rgba(0,0,0,0)"]], [px, py + tile * 0.69, tile, tile * 0.31]);
  }
  if (rim.w) {
    band(px, 0, px + side, 0, [[0, "#5d5446"], [0.55, "rgba(42,37,31,0.7)"], [1, "rgba(7,9,15,0)"]], [px, py, side, tile]);
    strata(false, side, false);
  }
  if (rim.e) {
    band(px + tile, 0, px + tile - side, 0, [[0, "#7a6d59"], [0.55, "rgba(51,45,37,0.7)"], [1, "rgba(7,9,15,0)"]], [px + tile - side, py, side, tile]);
    strata(false, side, true);
  }
  const northStops: Array<[number, string]> = [[0, "#8f816b"], [0.22, "#62574a"], [0.6, "rgba(43,38,31,0.85)"], [1, "rgba(7,9,15,0)"]];
  if (rim.n) {
    band(0, py, 0, py + faceN, northStops, [px, py, tile, faceN]);
    strata(true, faceN, false);
  }
  if (!rim.n && !rim.w && rim.nw) band(0, py, 0, py + faceN, northStops, [px, py, side, faceN]);
  if (!rim.n && !rim.e && rim.ne) band(0, py, 0, py + faceN, northStops, [px + tile - side, py, side, faceN]);
  const line = Math.max(1, tile / 22);
  context.lineWidth = line;
  const lips: Array<[boolean, number, number, number, number, string]> = [
    [rim.n, px, py + line / 2, px + tile, py + line / 2, "rgba(236, 223, 196, 0.8)"],
    [rim.w, px + line / 2, py, px + line / 2, py + tile, "rgba(221, 208, 181, 0.65)"],
    [rim.s, px, py + tile - line / 2, px + tile, py + tile - line / 2, "rgba(205, 191, 163, 0.6)"],
    [rim.e, px + tile - line / 2, py, px + tile - line / 2, py + tile, "rgba(203, 189, 159, 0.55)"],
  ];
  for (const [on, x1, y1, x2, y2, colour] of lips) {
    if (!on) continue;
    context.strokeStyle = colour;
    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    context.stroke();
  }
  context.restore();
}

function roundRect(context: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  context.beginPath();
  context.roundRect(x, y, w, h, r);
}

// A platform: a stone slab floating over the drop, its soft shadow far below,
// its lower edge showing its thickness, a faint cyan glow on its edges.
function drawSlab(context: CanvasRenderingContext2D, px: number, py: number, tile: number) {
  const u = tile / 32;
  context.save();
  context.filter = `blur(${Math.max(1, 2.4 * u)}px)`;
  context.fillStyle = "rgba(0, 0, 0, 0.6)";
  roundRect(context, px + 8 * u, py + 12 * u, 20 * u, 17 * u, 6 * u);
  context.fill();
  context.filter = "none";
  context.fillStyle = "#3b352d";
  roundRect(context, px + 4 * u, py + 6 * u, 24 * u, 22 * u, 3.5 * u);
  context.fill();
  const top = context.createLinearGradient(px + 4 * u, py + 3 * u, px + 28 * u, py + 23 * u);
  top.addColorStop(0, "#a29886");
  top.addColorStop(0.45, "#8a8173");
  top.addColorStop(1, "#6b6356");
  context.fillStyle = top;
  roundRect(context, px + 4 * u, py + 3 * u, 24 * u, 20 * u, 3.5 * u);
  context.fill();
  context.strokeStyle = "rgba(103, 232, 249, 0.3)";
  context.lineWidth = 3 * u;
  context.stroke();
  context.strokeStyle = "rgba(165, 243, 252, 0.8)";
  context.lineWidth = Math.max(0.8, 0.8 * u);
  context.stroke();
  context.restore();
}

// An unseen wall: a thin bright core with a soft glow, joined to each
// neighbouring unseen wall so a run reads as one barrier.
function drawForcePane(context: CanvasRenderingContext2D, px: number, py: number, tile: number, near: (dx: number, dy: number) => string) {
  const cx = px + tile / 2;
  const cy = py + tile / 2;
  const wall = (dx: number, dy: number) => near(dx, dy) === TERRAIN.unseenwall;
  const joins: Array<[number, number]> = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as Array<[number, number]>).filter(([dx, dy]) => wall(dx, dy));
  for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as Array<[number, number]>) {
    if (wall(dx, dy) && !wall(dx, 0) && !wall(0, dy)) joins.push([dx, dy]);
  }
  const path = new Path2D();
  if (joins.length === 0) {
    path.moveTo(px + tile * 0.16, cy);
    path.lineTo(px + tile * 0.84, cy);
  } else if (joins.length === 1) {
    const [[dx, dy]] = joins;
    path.moveTo(cx - dx * tile * 0.34, cy - dy * tile * 0.34);
    path.lineTo(cx + (dx * tile) / 2, cy + (dy * tile) / 2);
  } else {
    for (const [dx, dy] of joins) {
      path.moveTo(cx, cy);
      path.lineTo(cx + (dx * tile) / 2, cy + (dy * tile) / 2);
    }
  }
  context.save();
  for (const [colour, widthPart] of [["rgba(56, 189, 248, 0.16)", 0.31], ["rgba(186, 230, 253, 0.3)", 0.14], ["rgba(240, 253, 255, 0.95)", 0.04]] as Array<[string, number]>) {
    context.strokeStyle = colour;
    context.lineWidth = Math.max(1, tile * widthPart);
    context.stroke(path);
  }
  context.restore();
}

// The dashed edge round a square players cannot see.
function drawHiddenEdge(context: CanvasRenderingContext2D, px: number, py: number, tile: number) {
  context.save();
  context.setLineDash([Math.max(2, tile / 10), Math.max(1.5, tile / 16)]);
  context.strokeStyle = "rgba(125, 211, 252, 0.95)";
  context.lineWidth = Math.max(1, tile / 28);
  context.beginPath();
  context.roundRect(px + tile * 0.05, py + tile * 0.05, tile * 0.9, tile * 0.9, tile * 0.09);
  context.stroke();
  context.restore();
}

// The "hidden from players" badge: an eye with a line through it.
function drawHiddenBadge(context: CanvasRenderingContext2D, cx: number, cy: number, tile: number) {
  const r = Math.max(4, tile * 0.15);
  context.save();
  context.fillStyle = "rgba(11, 18, 32, 0.92)";
  context.strokeStyle = "#7dd3fc";
  context.lineWidth = Math.max(0.8, r * 0.17);
  context.beginPath();
  context.arc(cx, cy, r, 0, Math.PI * 2);
  context.fill();
  context.stroke();
  context.strokeStyle = "#e0f2fe";
  context.beginPath();
  context.moveTo(cx - r * 0.62, cy);
  context.quadraticCurveTo(cx, cy - r * 0.55, cx + r * 0.62, cy);
  context.quadraticCurveTo(cx, cy + r * 0.55, cx - r * 0.62, cy);
  context.stroke();
  context.beginPath();
  context.moveTo(cx - r * 0.6, cy + r * 0.6);
  context.lineTo(cx + r * 0.6, cy - r * 0.6);
  context.stroke();
  context.restore();
}

// A mirror wall: the wall in its own dark tone, and polished silver-blue
// glass in a thin dark frame on each side facing open ground, with crisp
// diagonal glints.
function drawMirrorPanes(context: CanvasRenderingContext2D, px: number, py: number, tile: number, near: (dx: number, dy: number) => string) {
  const open = (dx: number, dy: number) => {
    const c = near(dx, dy);
    return c !== TERRAIN.wall && c !== TERRAIN.mirrorwall && c !== " ";
  };
  const depth = tile * 0.4;
  const inset = tile * 0.05;
  // Along the run's long side only: a pane round a run's end read as a rail.
  const runX = near(-1, 0) === TERRAIN.mirrorwall || near(1, 0) === TERRAIN.mirrorwall;
  const runY = near(0, -1) === TERRAIN.mirrorwall || near(0, 1) === TERRAIN.mirrorwall;
  context.save();
  for (const [nx, ny] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as Array<[number, number]>) {
    if (!open(nx, ny)) continue;
    const horizontal = nx === 0;
    if (horizontal ? runY && !runX : runX && !runY) continue;
    const before = horizontal ? near(-1, 0) === TERRAIN.mirrorwall && open(-1, ny) : near(0, -1) === TERRAIN.mirrorwall && open(nx, -1);
    const after = horizontal ? near(1, 0) === TERRAIN.mirrorwall && open(1, ny) : near(0, 1) === TERRAIN.mirrorwall && open(nx, 1);
    const a = before ? 0 : tile * 0.08;
    const b = after ? tile : tile * 0.92;
    const rect: [number, number, number, number] = horizontal
      ? [px + a, ny > 0 ? py + tile - inset - depth : py + inset, b - a, depth]
      : [nx > 0 ? px + tile - inset - depth : px + inset, py + a, depth, b - a];
    context.fillStyle = "#120e0a";
    context.fillRect(rect[0] - 1.5, rect[1] - 1.5, rect[2] + 3, rect[3] + 3);
    const glass = context.createLinearGradient(rect[0], rect[1], rect[0] + rect[2], rect[1] + rect[3]);
    glass.addColorStop(0, "#eef4fa");
    glass.addColorStop(0.3, "#a9bdd2");
    glass.addColorStop(0.55, "#6a83a0");
    glass.addColorStop(0.8, "#c3d2e2");
    glass.addColorStop(1, "#eef4fa");
    context.fillStyle = glass;
    context.fillRect(...rect);
    context.save();
    context.beginPath();
    context.rect(...rect);
    context.clip();
    context.lineCap = "round";
    const start = px + tile * 0.15;
    for (const [shift, lineWidth, alpha] of [[0, tile / 30, 0.9], [tile * 0.2, tile / 14, 0.4]] as Array<[number, number, number]>) {
      context.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
      context.lineWidth = Math.max(1, lineWidth);
      context.beginPath();
      context.moveTo(start + shift, py + tile);
      context.lineTo(start + shift + tile, py);
      context.stroke();
    }
    context.restore();
  }
  context.restore();
}

// A mirror pool: dark still glass, a bright band of sky across it, a crisp
// silver rim where it meets the shore.
function drawPool(context: CanvasRenderingContext2D, px: number, py: number, tile: number, near: (dx: number, dy: number) => string) {
  context.save();
  const deep = context.createLinearGradient(0, py, 0, py + tile);
  deep.addColorStop(0, "#15263d");
  deep.addColorStop(1, "#050a12");
  context.fillStyle = deep;
  context.fillRect(px, py, tile, tile);
  const sky = context.createLinearGradient(px, py, px + tile, py + tile);
  sky.addColorStop(0.25, "rgba(220, 232, 244, 0.08)");
  sky.addColorStop(0.4, "rgba(238, 245, 252, 0.6)");
  sky.addColorStop(0.5, "rgba(255, 255, 255, 0.15)");
  sky.addColorStop(0.62, "rgba(205, 220, 236, 0.35)");
  sky.addColorStop(0.75, "rgba(205, 220, 236, 0)");
  context.fillStyle = sky;
  context.fillRect(px, py, tile, tile);
  const line = Math.max(1, tile / 24);
  context.lineWidth = line;
  context.strokeStyle = "rgba(241, 246, 251, 0.9)";
  const sides: Array<[boolean, number, number, number, number]> = [
    [near(0, -1) !== TERRAIN.mirrorpool, px, py + line / 2, px + tile, py + line / 2],
    [near(0, 1) !== TERRAIN.mirrorpool, px, py + tile - line / 2, px + tile, py + tile - line / 2],
    [near(-1, 0) !== TERRAIN.mirrorpool, px + line / 2, py, px + line / 2, py + tile],
    [near(1, 0) !== TERRAIN.mirrorpool, px + tile - line / 2, py, px + tile - line / 2, py + tile],
  ];
  for (const [on, x1, y1, x2, y2] of sides) {
    if (!on) continue;
    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    context.stroke();
  }
  context.restore();
}
