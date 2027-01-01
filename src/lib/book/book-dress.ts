"use client";

import type { AppearanceTheme } from "@/lib/appearance-themes";
import { tableLook } from "@/lib/theme-mode";
import { encoded, loadPicture } from "./book-download";
import type { BookAsset } from "./book-pdf";
import { lookInks, lookSources, PAPER, type BookArt, type BookLook, type MadeLook } from "./book-look-logic";

// The browser half of a book's look (book-look-logic.ts): the campaign's
// theme fetched, cut to the sizes it is printed at and faded into the paper
// here, since a PDF embeds neither WebP nor a gradient over a texture.

export type BookDress = { look: BookLook; images: Map<string, BookAsset> };

// A page is 612 points wide: these are 125 to 250 dots to the inch.
const PAPER_SIZE = [850, 1100] as const;
const BAND_SIZE = [1400, 361] as const;
const PANEL_WIDTH = 1500;
const TEXTURE_SIDE = 1000;
const FRAME_SIDE = 720;
const CORNER_SIDE = 420;

type Sheet = { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D };

function sheetOf(width: number, height: number): Sheet {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas to draw on.");
  return { canvas, context };
}

// Fetched rather than named to an <img>: the apps answer a host's path only
// through fetch, and a picture from another origin would lock the canvas.
async function served(path: string): Promise<HTMLImageElement | null> {
  if (!path) return null;
  try {
    const response = await fetch(path, { credentials: "include" });
    if (!response.ok) return null;
    const url = URL.createObjectURL(await response.blob());
    try {
      return await loadPicture(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    // A piece of the look is never worth the book: it is left out.
    return null;
  }
}

// The picture laid over the whole sheet, `zoom` times as large as it must
// be, its spare width cut from the left (`across` 0) to the right (1).
function cover({ canvas, context }: Sheet, image: HTMLImageElement, across = 0.5, zoom = 1): void {
  const scale = Math.max(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight) * zoom;
  const [width, height] = [image.naturalWidth * scale, image.naturalHeight * scale];
  context.drawImage(image, (canvas.width - width) * across, (canvas.height - height) / 2, width, height);
}

const PAPER_CSS = `rgb(${PAPER.map((part) => Math.round(part * 255)).join(",")})`;

// Aged paper: the scroll's grain, faint enough to read on, and browned edges.
function paperSheet(grain: HTMLImageElement): Sheet {
  const sheet = sheetOf(...PAPER_SIZE);
  const { canvas, context } = sheet;
  context.fillStyle = PAPER_CSS;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.globalAlpha = 0.16;
  context.fillStyle = context.createPattern(grain, "repeat") ?? PAPER_CSS;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.globalAlpha = 1;
  const edge = 90;
  for (const [x0, y0, x1, y1] of [[0, 0, edge, 0], [canvas.width, 0, canvas.width - edge, 0], [0, 0, 0, edge], [0, canvas.height, 0, canvas.height - edge]]) {
    const shade = context.createLinearGradient(x0, y0, x1, y1);
    shade.addColorStop(0, "rgba(150, 105, 45, 0.24)");
    shade.addColorStop(0.35, "rgba(150, 105, 45, 0.08)");
    shade.addColorStop(1, "rgba(150, 105, 45, 0)");
    context.fillStyle = shade;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  return sheet;
}

// Scenery that fades into the very paper it will lie on.
function bandSheet(scenery: HTMLImageElement, paper: Sheet | null, across: number): Sheet {
  const out = sheetOf(...BAND_SIZE);
  const art = sheetOf(...BAND_SIZE);
  cover(art, scenery, across, 1.45);
  art.context.globalCompositeOperation = "destination-in";
  const fade = art.context.createLinearGradient(0, 0, 0, art.canvas.height);
  fade.addColorStop(0, "rgba(0, 0, 0, 1)");
  fade.addColorStop(0.42, "rgba(0, 0, 0, 0.95)");
  fade.addColorStop(0.66, "rgba(0, 0, 0, 0.5)");
  fade.addColorStop(0.84, "rgba(0, 0, 0, 0.08)");
  fade.addColorStop(1, "rgba(0, 0, 0, 0)");
  art.context.fillStyle = fade;
  art.context.fillRect(0, 0, art.canvas.width, art.canvas.height);
  out.context.fillStyle = PAPER_CSS;
  out.context.fillRect(0, 0, out.canvas.width, out.canvas.height);
  if (paper) {
    const tall = (out.canvas.height / out.canvas.width) * paper.canvas.width;
    out.context.drawImage(paper.canvas, 0, 0, paper.canvas.width, tall, 0, 0, out.canvas.width, out.canvas.height);
  }
  out.context.drawImage(art.canvas, 0, 0);
  return out;
}

function fitted(image: HTMLImageElement, side: number): Sheet {
  // A drawing with no size of its own (an SVG frame) is drawn square.
  const [w, h] = [image.naturalWidth || side, image.naturalHeight || side];
  const scale = side / Math.max(w, h);
  const sheet = sheetOf(w * scale, h * scale);
  sheet.context.drawImage(image, 0, 0, sheet.canvas.width, sheet.canvas.height);
  return sheet;
}

// The theme a book is asked to wear; its campaign's own without one.
export type WornTheme = { theme: AppearanceTheme; made: MadeLook | null };

// `parts`: a card wears the paper and the frame, and has no cover to bind.
export async function bookDress(parts: "book" | "card" = "book", worn?: WornTheme | null): Promise<BookDress> {
  const { theme, made } = worn ?? tableLook();
  const from = lookSources(theme, made);
  const images = new Map<string, BookAsset>();
  const art: BookArt = {};
  const keep = async (name: string, sheet: Sheet, format: "png" | "jpg"): Promise<string | undefined> => {
    const asset = await encoded(sheet.canvas, format);
    if (!asset) return undefined;
    images.set(`look:${name}`, asset);
    return `look:${name}`;
  };
  const whole = parts === "book";
  const only = (path: string) => (whole ? served(path) : Promise.resolve(null));
  const same = from.coverCorner === from.corner;
  const [grain, frame, texture, panel, scenery, corner, cornerLower, coverCorner, coverCornerLower, medallion, compass, mark] = await Promise.all([
    served("/assets/ui/parchment-body.webp"),
    served(from.frame),
    only(from.texture),
    only(from.panel),
    only(from.band),
    only(from.corner),
    only(from.cornerLower),
    same ? null : only(from.coverCorner),
    same ? null : only(from.coverCornerLower),
    only("/assets/ui/portrait-medallion.webp"),
    only("/assets/ui/compass-rose.webp"),
    only("/assets/ui/d20-mark.svg"),
  ]);
  const paper = grain ? paperSheet(grain) : null;
  if (paper) art.paper = await keep("paper", paper, "jpg");
  if (frame) {
    const src = await keep("frame", fitted(frame, FRAME_SIDE), "png");
    if (src) art.frame = { src, slice: from.slice };
  }
  if (texture) {
    const sheet = sheetOf(TEXTURE_SIDE * 0.77, TEXTURE_SIDE);
    cover(sheet, texture);
    art.texture = await keep("texture", sheet, "jpg");
  }
  if (panel) {
    const sheet = sheetOf(PANEL_WIDTH, PANEL_WIDTH * 0.415);
    // Right of the middle, where the theme's scenes keep what they show.
    cover(sheet, panel, 0.75);
    art.panel = await keep("panel", sheet, "jpg");
  }
  if (scenery) {
    const bands: string[] = [];
    for (const [index, across] of [1, 0, 0.5].entries()) {
      const src = await keep(`band-${index}`, bandSheet(scenery, paper, across), "jpg");
      if (src) bands.push(src);
    }
    art.bands = bands;
  }
  if (corner) art.corner = await keep("corner", fitted(corner, CORNER_SIDE), "png");
  if (cornerLower) art.cornerLower = await keep("corner-lower", fitted(cornerLower, CORNER_SIDE), "png");
  art.coverCorner = coverCorner ? await keep("cover-corner", fitted(coverCorner, CORNER_SIDE), "png") : same ? art.corner : undefined;
  art.coverCornerLower = coverCornerLower ? await keep("cover-corner-lower", fitted(coverCornerLower, CORNER_SIDE), "png") : same ? art.cornerLower : undefined;
  if (medallion) art.medallion = await keep("medallion", fitted(medallion, 384), "png");
  if (compass) art.compass = await keep("compass", fitted(compass, 256), "png");
  if (mark) art.mark = await keep("mark", fitted(mark, 192), "png");
  return { look: { ...lookInks(theme, made), art }, images };
}
