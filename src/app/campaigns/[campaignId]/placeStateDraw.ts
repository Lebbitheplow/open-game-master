import type { PlaceStateKind } from "@/lib/world/place-state-logic";

// What has happened to a place, drawn round its dot on the region map (the
// living world): a ring in the colour of the faction behind it, or of the
// state when nobody is named, shaped by the state so it reads without
// colour too. Its own file, apart from the dots and the names
// (regionPlaces.ts), so the map's other changes merge beside it.

export type DrawnPlaceState = { kind: PlaceStateKind; colour: string | null; secret: boolean };

const STATE_COLOURS: Record<PlaceStateKind, string> = {
  held: "rgba(250, 200, 90, 0.95)",
  besieged: "rgba(240, 120, 80, 0.95)",
  razed: "rgba(230, 80, 50, 0.95)",
  ruined: "rgba(170, 160, 150, 0.9)",
  plagued: "rgba(150, 210, 90, 0.95)",
  abandoned: "rgba(150, 150, 160, 0.8)",
};

export function drawPlaceState(
  context: CanvasRenderingContext2D,
  at: { x: number; y: number },
  state: DrawnPlaceState,
  px: number,
  dot: number,
) {
  const colour = state.colour ?? STATE_COLOURS[state.kind];
  const ring = (dot + 4) * px;
  context.save();
  context.strokeStyle = colour;
  context.lineWidth = 2 * px;
  // A siege is a broken ring round the walls; a secret the party has not
  // heard is drawn faint, for the GM's eyes only.
  if (state.kind === "besieged") context.setLineDash([3 * px, 2 * px]);
  if (state.secret) context.globalAlpha = 0.55;
  context.beginPath();
  context.arc(at.x, at.y, ring, 0, Math.PI * 2);
  context.stroke();
  context.setLineDash([]);
  if (state.kind === "held") {
    // A second ring: the place is someone's.
    context.lineWidth = 1 * px;
    context.beginPath();
    context.arc(at.x, at.y, ring + 2.5 * px, 0, Math.PI * 2);
    context.stroke();
  } else if (state.kind === "razed") {
    const arm = (dot + 1) * px;
    context.beginPath();
    context.moveTo(at.x - arm, at.y - arm);
    context.lineTo(at.x + arm, at.y + arm);
    context.moveTo(at.x + arm, at.y - arm);
    context.lineTo(at.x - arm, at.y + arm);
    context.stroke();
  } else if (state.kind === "plagued") {
    context.fillStyle = colour;
    for (let index = 0; index < 3; index += 1) {
      const angle = (index / 3) * Math.PI * 2 - Math.PI / 2;
      context.beginPath();
      context.arc(at.x + Math.cos(angle) * ring, at.y + Math.sin(angle) * ring, 1.6 * px, 0, Math.PI * 2);
      context.fill();
    }
  } else if (state.kind === "ruined" || state.kind === "abandoned") {
    // Grey over the dot: nobody lives there now.
    context.fillStyle = "rgba(40, 36, 32, 0.55)";
    context.beginPath();
    context.arc(at.x, at.y, dot * px, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
}
