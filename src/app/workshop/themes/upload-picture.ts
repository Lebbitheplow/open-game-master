"use client";

import { backgroundOf, colorsFrom, crop, prepareCorner, prepareFrame, type PictureProblem, type Pixels } from "@/lib/custom-themes/picture";
import type { CustomThemeSlot } from "@/lib/custom-themes/definition";
import type { ThemeColors } from "@/lib/custom-themes/palette";

// An uploaded picture on its way into a theme slot (docs/custom-themes.md):
// read, made to fit the slot, shrunk and kept. The work on the pixels is in
// src/lib/custom-themes/picture.ts; this is the browser's half of it.

const WORK_SIDE = 1536;
const PIECE_SIDE = 1024;
const TILE_HALF = 640;
const SCENE_WIDTH = 1920;

export type SlotProblem = PictureProblem | "unreadable" | "clear";
export type KeptPicture = { url: string; frameSlice?: number; colors: ThemeColors | null };
export type PictureOutcome = { kept: KeptPicture } | { problem: SlotProblem } | { error: string };

function canvasOf(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("no canvas");
  context.imageSmoothingQuality = "high";
  return { canvas, context };
}

function pixelsOf(bitmap: ImageBitmap, longest: number): Pixels {
  const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
  const { canvas, context } = canvasOf(bitmap.width * scale, bitmap.height * scale);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

function canvasFrom(picture: Pixels, width: number, height: number) {
  const source = canvasOf(picture.width, picture.height);
  source.context.putImageData(new ImageData(new Uint8ClampedArray(picture.data), picture.width, picture.height), 0, 0);
  const { canvas, context } = canvasOf(width, height);
  context.drawImage(source.canvas, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// A square from the middle, mirrored both ways, so its edges always meet
// whatever the generator made of "seamless".
function tileOf(picture: Pixels) {
  const side = Math.min(picture.width, picture.height);
  const middle = crop(picture, { left: Math.floor((picture.width - side) / 2), top: Math.floor((picture.height - side) / 2), width: side, height: side });
  const half = Math.min(TILE_HALF, side);
  const square = canvasFrom(middle, half, half);
  const { canvas, context } = canvasOf(half * 2, half * 2);
  for (const [flipX, flipY] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    context.setTransform(flipX, 0, 0, flipY, flipX < 0 ? half * 2 : 0, flipY < 0 ? half * 2 : 0);
    context.drawImage(square, 0, 0);
  }
  return canvas;
}

const blobOf = (canvas: HTMLCanvasElement, type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
const dataUrlOf = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

// Safari cannot write WebP and hands back a PNG. That is right for a piece
// with a clear background, but a whole scene would pass the upload limit.
async function encode(canvas: HTMLCanvasElement, solid: boolean): Promise<Blob | null> {
  const webp = await blobOf(canvas, "image/webp");
  return webp?.type === "image/webp" || !solid ? webp : blobOf(canvas, "image/jpeg");
}

export async function keepThemePicture(slot: CustomThemeSlot, file: File, unreachable: string): Promise<PictureOutcome> {
  let canvas: HTMLCanvasElement;
  let frameSlice: number | undefined;
  let colors: ThemeColors | null;
  try {
    const bitmap = await createImageBitmap(file);
    if (slot === "frame" || slot === "corner" || slot === "cornerLower") {
      const pixels = pixelsOf(bitmap, WORK_SIDE);
      const prepared = slot === "frame" ? prepareFrame(pixels) : prepareCorner(pixels, slot === "cornerLower");
      if ("problem" in prepared) return { problem: prepared.problem };
      canvas = canvasFrom(prepared.picture, PIECE_SIDE, PIECE_SIDE);
      frameSlice = prepared.frameSlice;
      colors = colorsFrom(prepared.picture);
    } else {
      const picture = pixelsOf(bitmap, slot === "backdrop" ? SCENE_WIDTH : WORK_SIDE);
      if (backgroundOf(picture) === "clear") return { problem: "clear" };
      canvas = slot === "backdrop" ? canvasFrom(picture, picture.width, picture.height) : tileOf(picture);
      colors = colorsFrom(picture);
    }
    bitmap.close();
  } catch {
    return { problem: "unreadable" };
  }
  const blob = await encode(canvas, slot === "texture" || slot === "backdrop");
  if (!blob) return { problem: "unreadable" };
  try {
    const response = await fetch("/api/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataUrl: await dataUrlOf(blob), name: `theme-${slot}`, type: blob.type }),
    });
    const body = (await response.json().catch(() => ({}))) as { url?: string; error?: string };
    return response.ok && body.url ? { kept: { url: body.url, frameSlice, colors } } : { error: body.error ?? unreachable };
  } catch {
    return { error: unreachable };
  }
}
