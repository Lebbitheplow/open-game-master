import { getFloor, setFloor, type Floor } from "@/lib/db/campaigns";
import { listDepartures } from "@/lib/db/departures";
import { listAwaySheets, listSheets } from "@/lib/db/sheets";
import { floorAfterRelease } from "@/lib/dm/encounter-tools";
import { spotlightWaiting, spotlightWithout } from "@/lib/dm/spotlight-logic";

// The floor after a chapter rewind or a turn taken back (issue 997). Both
// put the floor back as it stood, and a player may have left the table
// since: a spotlight restored on them alone waited on nobody, and a fight's
// floor restored on their turn kept everyone else out of a turn the order
// (src/lib/db/departures.ts sweepAwayFromRestored) had already passed on.
// The floor stops naming the departed: a spotlight goes on waiting for the
// others it named, and gives way when nobody is left; a fight's floor is
// read again from its pointer. Returns the floor it set, or null when the
// floor named nobody who has left.
export function floorWithoutDeparted(campaignId: string): Floor | null {
  const gone = new Set(listDepartures(campaignId).map((departure) => departure.userId));
  if (!gone.size) {
    return null;
  }
  const floor = getFloor(campaignId);
  const inner = floor.mode === "hold" ? floor.next : floor;
  if (inner.mode === "open" || !inner.userIds.some((userId) => gone.has(userId))) {
    return null;
  }
  let next: Floor = floorAfterRelease(campaignId);
  if (inner.mode === "spotlight") {
    const goneIds = listAwaySheets(campaignId).map((sheet) => sheet.id);
    const sheets = listSheets(campaignId);
    let spot: typeof inner | null = inner;
    for (const userId of gone) {
      spot = spot ? spotlightWithout(spot, userId, goneIds, sheets) : null;
    }
    if (spot && spotlightWaiting(spot)) {
      next = spot;
    }
  }
  // A hold stays a hold: the lead releases into what is under it.
  const set: Floor = floor.mode === "hold" && next.mode !== "hold" ? { mode: "hold", next } : next;
  setFloor(campaignId, set);
  return set;
}
