import { kingdomShapes, type KingdomShape, type OverworldKingdoms } from "@/lib/overworld/kingdoms";
import { boxesOverlap, type Box } from "@/lib/overworld/label-layout";

// Kingdoms on the region map (issue 1590): a wash of the kingdom's colour, a
// line just inside its border, so two neighbours each keep their own line
// where they meet, and its name across the middle of its land. Its own file,
// apart from the tiles (overworldDraw.ts) and the dots (regionPlaces.ts).

// The least a name is written at, in screen pixels.
const LEAST_SIZE = 10;

type Drawn = { shape: KingdomShape; land: Path2D; border: Path2D };

// The map redraws every 90 ms for the party's pulse; the shapes only change
// with the land, so they are worked out once for each map the server sends.
const worked = new WeakMap<OverworldKingdoms, { tile: number; drawn: Drawn[] }>();

function shapesOf(kingdoms: OverworldKingdoms, size: { width: number; height: number }, tile: number): Drawn[] {
  const known = worked.get(kingdoms);
  if (known?.tile === tile) {
    return known.drawn;
  }
  const inset = 1.5;
  const drawn = kingdomShapes(kingdoms, size.width, size.height).map((shape) => {
    const land = new Path2D();
    for (const run of shape.runs) {
      land.rect(run.x * tile, run.y * tile, run.length * tile, tile);
    }
    const border = new Path2D();
    for (const { x, y, side } of shape.edges) {
      const [left, top, right, bottom] = [x * tile, y * tile, (x + 1) * tile, (y + 1) * tile];
      if (side === "top" || side === "bottom") {
        const at = side === "top" ? top + inset : bottom - inset;
        border.moveTo(left, at);
        border.lineTo(right, at);
      } else {
        const at = side === "left" ? left + inset : right - inset;
        border.moveTo(at, top);
        border.lineTo(at, bottom);
      }
    }
    return { shape, land, border };
  });
  worked.set(kingdoms, { tile, drawn });
  return drawn;
}

type MapPart = { width: number; height: number; kingdoms?: OverworldKingdoms };

// Under the roads and the dots.
export function drawKingdomLand(context: CanvasRenderingContext2D, map: MapPart, tile: number) {
  if (!map.kingdoms?.grid) {
    return;
  }
  context.save();
  context.lineCap = "square";
  for (const { shape, land, border } of shapesOf(map.kingdoms, map, tile)) {
    context.fillStyle = shape.kingdom.color;
    context.globalAlpha = 0.2;
    context.fill(land);
    // Dark under the colour, so a pale border reads on snow and a dark one
    // on forest.
    context.globalAlpha = 0.45;
    context.strokeStyle = "#14100a";
    context.lineWidth = 4.5;
    context.stroke(border);
    context.globalAlpha = 0.95;
    context.strokeStyle = shape.kingdom.color;
    context.lineWidth = 2.5;
    context.stroke(border);
  }
  context.restore();
}

// "GRAND DUCHY OF VELL" in one line runs over the neighbours: a long name
// breaks at the space nearest its middle.
function linesOf(name: string): string[] {
  const text = name.toLocaleUpperCase();
  if (text.length <= 14) {
    return [text];
  }
  const middle = text.length / 2;
  const breaks = [...text.matchAll(/ /g)].map((match) => match.index);
  if (!breaks.length) {
    return [text];
  }
  const at = breaks.reduce((best, index) => (Math.abs(index - middle) < Math.abs(best - middle) ? index : best));
  return [text.slice(0, at), text.slice(at + 1)];
}

// Over the dots, with the words the GM wrote on the map. A name keeps off
// `taken` (the towns' dots, the GM's words) and off the other kingdoms', as
// the places' names do; one with no room waits for a closer look, and the
// key under the map has it meanwhile. Returns where the names lie, for the
// places' names to keep off in turn.
export function drawKingdomNames(
  context: CanvasRenderingContext2D,
  map: MapPart,
  tile: number,
  { px, taken, all }: { px: number; taken: Box[]; all: boolean },
): Box[] {
  if (!map.kingdoms?.grid) {
    return [];
  }
  const drawn: Box[] = [];
  const inside = (box: Box) => box.x >= 0 && box.y >= 0 && box.x + box.width <= map.width * tile && box.y + box.height <= map.height * tile;
  const free = (box: Box) => inside(box) && ![...taken, ...drawn].some((other) => boxesOverlap(box, other, 2 * px));
  context.save();
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineJoin = "round";
  // The widest land chooses first.
  for (const { shape } of [...shapesOf(map.kingdoms, map, tile)].sort((a, b) => b.shape.tiles - a.shape.tiles)) {
    // A small holding gets a small name, and none is too small to read on
    // screen, however far out the map is.
    const size = Math.max(Math.min(24, Math.max(11, Math.sqrt(shape.tiles) * 1.1)), LEAST_SIZE * px);
    const lines = linesOf(shape.kingdom.name);
    context.font = `700 ${size}px serif`;
    const width = Math.max(...lines.map((line) => context.measureText(line).width));
    const height = lines.length * size * 1.15;
    const boxes = shape.seats.map((seat) => ({ x: seat.x * tile + tile / 2 - width / 2, y: seat.y * tile + tile / 2 - height / 2, width, height }));
    const box = boxes.find(free) ?? (all ? boxes[0] : undefined);
    if (!box) {
      continue;
    }
    drawn.push(box);
    context.lineWidth = size / 5;
    context.strokeStyle = "rgba(20, 16, 10, 0.8)";
    context.fillStyle = "rgba(252, 244, 222, 0.95)";
    lines.forEach((line, index) => {
      const y = box.y + (index + 0.5) * size * 1.15;
      context.strokeText(line, box.x + width / 2, y);
      context.fillText(line, box.x + width / 2, y);
    });
  }
  context.restore();
  return drawn;
}
