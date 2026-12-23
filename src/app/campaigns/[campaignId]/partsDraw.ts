import type { MovingPart } from "@/lib/battlemap/moving-parts";
import type { XY } from "@/lib/battlemap/types";

// The moving parts on the map editor's canvas: a violet dashed edge round the
// squares that change, a ring on every lever and plate, and a thread between
// the two, so a map with three levers says which gate each one works.

export type PartMark = { part: MovingPart; held: boolean };

const centre = (squares: readonly XY[]): XY => ({
  x: squares.reduce((sum, at) => sum + at.x + 0.5, 0) / squares.length,
  y: squares.reduce((sum, at) => sum + at.y + 0.5, 0) / squares.length,
});

export function drawParts(context: CanvasRenderingContext2D, marks: readonly PartMark[], tile: number) {
  for (const { part, held } of marks) {
    const has = new Set(part.tiles.map((at) => `${at.x},${at.y}`));
    context.save();
    context.globalAlpha = held ? 1 : 0.7;
    context.fillStyle = held ? "rgba(212, 171, 58, 0.22)" : "rgba(139, 92, 246, 0.16)";
    part.tiles.forEach((at) => context.fillRect(at.x * tile, at.y * tile, tile, tile));
    context.strokeStyle = held ? "#f4d77a" : "#c4b5fd";
    context.lineWidth = held ? 2 : 1.5;
    context.setLineDash([5, 3]);
    context.beginPath();
    for (const { x, y } of part.tiles) {
      const side = (dx: number, dy: number, x1: number, y1: number, x2: number, y2: number) => {
        if (!has.has(`${x + dx},${y + dy}`)) {
          context.moveTo(x1 * tile, y1 * tile);
          context.lineTo(x2 * tile, y2 * tile);
        }
      };
      side(0, -1, x, y, x + 1, y);
      side(0, 1, x, y + 1, x + 1, y + 1);
      side(-1, 0, x, y, x, y + 1);
      side(1, 0, x + 1, y, x + 1, y + 1);
    }
    context.stroke();
    const middle = centre(part.tiles);
    for (const pad of part.pads) {
      context.beginPath();
      context.moveTo((pad.x + 0.5) * tile, (pad.y + 0.5) * tile);
      context.lineTo(middle.x * tile, middle.y * tile);
      context.lineWidth = 1;
      context.stroke();
    }
    context.setLineDash([]);
    for (const pad of part.pads) {
      context.beginPath();
      context.arc((pad.x + 0.5) * tile, (pad.y + 0.5) * tile, tile * 0.32, 0, Math.PI * 2);
      context.fillStyle = "rgba(12, 10, 9, 0.75)";
      context.fill();
      context.lineWidth = 2;
      context.stroke();
      context.beginPath();
      if (part.on.kind === "use") {
        // A lever: a foot and a leaning arm.
        context.moveTo((pad.x + 0.38) * tile, (pad.y + 0.66) * tile);
        context.lineTo((pad.x + 0.62) * tile, (pad.y + 0.66) * tile);
        context.moveTo((pad.x + 0.5) * tile, (pad.y + 0.66) * tile);
        context.lineTo((pad.x + 0.63) * tile, (pad.y + 0.34) * tile);
      } else {
        context.rect((pad.x + 0.37) * tile, (pad.y + 0.37) * tile, tile * 0.26, tile * 0.26);
      }
      context.stroke();
    }
    context.restore();
  }
}
