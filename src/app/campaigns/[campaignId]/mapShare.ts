"use client";

import { paintCanvas } from "@/lib/battlemap/render/painted";
import type { PlayerMapView } from "@/lib/battlemap/view";

// The battle map as a picture to share (docs/sharing.md): painted afresh at
// full quality from the terrain this player was sent, which is already
// blanked outside what their character has explored (src/lib/battlemap/view.ts),
// so the picture shows no more than their fog does. The party's recent walks
// are drawn over it as a gold trail. A map that stands on an imported
// picture (a backdrop) is not offered: that art may be someone else's.
export function canShareMap(view: PlayerMapView | null): boolean {
  return Boolean(view) && !view?.backdrop;
}

// How much of the board this player's character has seen, in whole percent.
export function exploredPercent(view: PlayerMapView): number {
  const total = view.width * view.height;
  return total ? Math.round((view.explored.length / total) * 100) : 0;
}

export async function mapShareCanvas(view: PlayerMapView, genre: string | null | undefined): Promise<HTMLCanvasElement | null> {
  if (!canShareMap(view)) return null;
  const painted = await paintCanvas({
    width: view.width,
    height: view.height,
    terrain: view.terrain,
    theme: view.theme,
    genre,
    seedKey: view.mapId,
    quality: "full",
    pits: true,
    skin: view.skin,
  });
  if (!painted) return null;
  const ctx = painted.getContext("2d");
  if (!ctx) return painted;
  const cell = painted.width / view.width;
  ctx.save();
  ctx.strokeStyle = "rgba(232, 201, 131, 0.85)";
  ctx.lineWidth = Math.max(2, cell * 0.12);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.setLineDash([cell * 0.3, cell * 0.25]);
  for (const token of view.tokens) {
    if (token.kind !== "pc" || !token.walkPath || token.walkPath.length < 2) continue;
    ctx.beginPath();
    token.walkPath.forEach((step, index) => {
      const x = (step.x + 0.5) * cell;
      const y = (step.y + 0.5) * cell;
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
  ctx.restore();
  return painted;
}
