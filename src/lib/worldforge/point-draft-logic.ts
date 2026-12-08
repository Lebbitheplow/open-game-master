import type { XY } from "@/lib/worldforge/model";

// A point on a map typed as two numbers (the Atlas's "Across" and "Down"
// fields, src/app/workshop/world/AtlasEdit.tsx), kept apart from the point
// itself so a number can be half typed. Pure.

export type PointAxis = "x" | "y";
export type PointDraft = Record<PointAxis, string>;

// A share of the box as the fields show it: percent, to one decimal.
export const pointPercent = (value: number) => Math.round(value * 1000) / 10;

export const pointDraft = (at: XY): PointDraft => ({ x: String(pointPercent(at.x)), y: String(pointPercent(at.y)) });

// The fields once the point has moved elsewhere (a drag, an arrow key, a
// save coming back from the server): they follow it, but for the number
// being typed. A pin moved with the arrow keys is saved as it moves, and its
// save could come back while the next number was half typed: both fields
// went back to the point, the typed number was gone, and Enter then saved
// nothing.
export function followPoint(draft: PointDraft, at: XY, typing: PointAxis | null): PointDraft {
  const next = pointDraft(at);
  return typing ? { ...next, [typing]: draft[typing] } : next;
}
