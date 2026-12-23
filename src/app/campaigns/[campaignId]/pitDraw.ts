import { PIT_FADES, pitShapes } from "@/app/campaigns/[campaignId]/pitLook";
import { TERRAIN } from "@/lib/battlemap/types";

// A pit on the map editor's canvas (the shapes: pitLook.ts), drawn over the
// flat fill and over the painted picture alike, which never paints one
// (render/painted.ts).

function rgba(hex: string, opacity: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${opacity})`;
}

export function drawPit(context: CanvasRenderingContext2D, square: { terrain: string; width: number; height: number; x: number; y: number; tile: number }) {
  const { terrain, width, height, x, y, tile } = square;
  if (terrain[y * width + x] !== TERRAIN.pit) {
    return;
  }
  const near = (dx: number, dy: number) => {
    const nx = x + dx;
    const ny = y + dy;
    return nx < 0 || ny < 0 || nx >= width || ny >= height ? " " : terrain[ny * width + nx];
  };
  context.save();
  context.translate(x * tile, y * tile);
  context.scale(tile / 32, tile / 32);
  for (const shape of pitShapes(x, y, near)) {
    switch (shape.kind) {
      case "box":
        context.fillStyle = shape.fill;
        context.fillRect(shape.x, shape.y, shape.w, shape.h);
        break;
      case "fade": {
        const { way, stops } = PIT_FADES[shape.fade];
        const flat = way === "right" || way === "left";
        const near0 = way === "down" || way === "right";
        const start = flat ? shape.x + (near0 ? 0 : shape.w) : shape.y + (near0 ? 0 : shape.h);
        const end = flat ? shape.x + (near0 ? shape.w : 0) : shape.y + (near0 ? shape.h : 0);
        const fill = flat ? context.createLinearGradient(start, 0, end, 0) : context.createLinearGradient(0, start, 0, end);
        stops.forEach(([at, colour, opacity]) => fill.addColorStop(at, rgba(colour, opacity)));
        context.fillStyle = fill;
        context.fillRect(shape.x, shape.y, shape.w, shape.h);
        break;
      }
      case "dot":
        context.fillStyle = rgba(shape.fill, shape.opacity);
        context.beginPath();
        context.ellipse(shape.cx, shape.cy, shape.rx, shape.ry, 0, 0, Math.PI * 2);
        context.fill();
        break;
      case "line":
        context.strokeStyle = rgba(shape.stroke, shape.opacity);
        context.lineWidth = shape.width;
        context.beginPath();
        context.moveTo(shape.x1, shape.y1);
        context.lineTo(shape.x2, shape.y2);
        context.stroke();
        break;
    }
  }
  context.restore();
}
