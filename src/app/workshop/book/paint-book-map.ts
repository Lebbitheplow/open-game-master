import { drawOverworld, OVERWORLD_TILE, type OverworldData } from "@/app/campaigns/[campaignId]/overworldDraw";
import { stampsOf } from "@/app/campaigns/[campaignId]/useMapPaint";
import { paintCanvas } from "@/lib/battlemap/render/painted";
import { normalizeLabels as battleLabels, type MapProp } from "@/lib/battlemap/scene";
import type { MapSkin } from "@/lib/battlemap/skins";
import { loadPicture } from "@/lib/book/book-download";
import type { BookDrawnMap } from "@/lib/book/book-model";
import { normalizeLabels, normalizePaths } from "@/lib/overworld/features";
import { normalizeKingdoms } from "@/lib/overworld/kingdoms";

// The maps of a PDF book that no picture was ever made of, painted as the
// map tools paint them. Kept beside the workshop's screens rather than in
// src/lib/book, which knows nothing of the map renderers.

type Drawn<K extends BookDrawnMap["kind"]> = Extract<BookDrawnMap, { kind: K }>;

// A name on a map reads at about 8 points on a page 6.5 inches wide: a
// sixtieth of the map's longer side.
const NAME_SHARE = 1 / 60;

function sheet(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } | null {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext("2d");
  return context ? { canvas, context } : null;
}

async function battleMap(map: Drawn<"battle">, side: number): Promise<HTMLCanvasElement | null> {
  const painted = await paintCanvas({
    width: map.width,
    height: map.height,
    terrain: map.terrain,
    theme: map.theme,
    genre: map.genre,
    seedKey: map.seedKey,
    skin: map.skin as MapSkin,
    stamps: stampsOf(map.props as MapProp[]),
    pits: true,
    quality: "full",
  });
  if (!painted) return null;
  const scale = Math.min(1, side / Math.max(painted.width, painted.height));
  const out = sheet(painted.width * scale, painted.height * scale);
  if (!out) return null;
  const { canvas, context } = out;
  context.drawImage(painted, 0, 0, canvas.width, canvas.height);
  // The squares, for a GM who counts them off the page.
  const [cellX, cellY] = [canvas.width / map.width, canvas.height / map.height];
  context.strokeStyle = "rgba(0, 0, 0, 0.28)";
  context.lineWidth = Math.max(1, cellX / 32);
  context.beginPath();
  for (let x = 1; x < map.width; x += 1) {
    context.moveTo(x * cellX, 0);
    context.lineTo(x * cellX, canvas.height);
  }
  for (let y = 1; y < map.height; y += 1) {
    context.moveTo(0, y * cellY);
    context.lineTo(canvas.width, y * cellY);
  }
  context.stroke();
  // Every label, the GM's own too: a book is read by whoever runs it.
  const size = Math.max(canvas.width, canvas.height) * NAME_SHARE;
  context.font = `600 ${size}px sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineJoin = "round";
  context.lineWidth = size / 4;
  context.strokeStyle = "rgba(20, 16, 10, 0.85)";
  context.fillStyle = "rgb(250, 240, 220)";
  for (const label of battleLabels(map.labels, map.width, map.height)) {
    // Kept on the page when it stands by the map's edge.
    const half = context.measureText(label.text).width / 2 + size / 4;
    const x = Math.min(Math.max((label.x + 0.5) * cellX, half), Math.max(half, canvas.width - half));
    const y = (label.y + 0.5) * cellY;
    context.strokeText(label.text, x, y);
    context.fillText(label.text, x, y);
  }
  return canvas;
}

async function regionMap(map: Drawn<"region">, side: number): Promise<HTMLCanvasElement | null> {
  const { width, height } = map.map;
  const longest = Math.max(width, height) * OVERWORLD_TILE;
  const scale = side / longest;
  const out = sheet(width * OVERWORLD_TILE * scale, height * OVERWORLD_TILE * scale);
  if (!out) return null;
  const source = map.map as Record<string, unknown>;
  const backdropSrc = typeof source.backdrop === "string" ? source.backdrop : "";
  const backdrop = backdropSrc ? await loadPicture(backdropSrc).catch(() => null) : null;
  const data: OverworldData = {
    map: {
      seed: Number(source.seed) || 0,
      width,
      height,
      terrain: String(source.terrain ?? ""),
      pins: Array.isArray(source.pins) ? (source.pins as OverworldData["map"]["pins"]) : [],
      partyXy: null,
      params: {},
      paths: normalizePaths(source.paths, width, height),
      labels: normalizeLabels(source.labels, width, height),
      kingdoms: normalizeKingdoms(source.kingdoms, width, height),
      backdropPath: "",
    },
    // Every place reads as plainly as the next: nobody has been anywhere yet.
    locations: map.places.map((place) => ({ id: place.id, name: place.name, visited: true, isCurrent: false, connections: place.connections, parentName: place.partOf || null, anchor: { x: place.x, y: place.y } })),
  };
  out.context.scale(scale, scale);
  // The names are 11 pixels at zoom 1 (regionPlaces.ts); this zoom prints
  // them at their share of the page whatever size the map is.
  drawOverworld(out.context, data, { genre: map.genre, backdrop, pulse: 0, allNames: true, zoom: 11 / (longest * NAME_SHARE) });
  return out.canvas;
}

export function paintBookMap(map: BookDrawnMap, side: number): Promise<HTMLCanvasElement | null> {
  return map.kind === "battle" ? battleMap(map, side) : regionMap(map, side);
}
