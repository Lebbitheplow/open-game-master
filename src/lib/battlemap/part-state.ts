import type { MovingPart, PartEffect } from "@/lib/battlemap/moving-parts";

// What the state of a moving part (moving-parts.ts) allows, apart from the
// model and its checks: the board asks these on every table's first load.

export const goesBySquare = (does: PartEffect): boolean => does.kind === "ground" && does.each;

// Whether being set off now would do anything: not switched off, not already
// on its way, and not spent.
export function canGoOff(part: MovingPart): boolean {
  if (part.state.off || part.state.due !== null) {
    return false;
  }
  if (goesBySquare(part.does)) {
    return true;
  }
  if (part.after === "again" || part.after === "toggles") {
    return true;
  }
  return !part.state.on && (part.after !== "once" || part.state.fired === 0);
}

// Whether the players know of it: in plain sight, found, or seen going off.
export const partKnown = (part: MovingPart): boolean => part.shown || part.state.found || part.state.seen;

// Whether someone at the table can work it by hand.
export const partUsable = (part: MovingPart): boolean => part.on.kind === "use" && partKnown(part) && canGoOff(part);
