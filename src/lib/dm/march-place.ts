// Where the map has a party that has walked on. travel moves nobody on the
// map, so after 42 miles east the last place on record was the camp of two
// days before, and move_party named it again with the new camp's layout: the
// new camp was filed at the old one, its story, its light and its loot with it
// (full arc run 2026-12-28, #31). The clock keeps where the march set out and
// how far it has come; the first call that would file somewhere new under the
// old place's name is asked about once, before anything is recorded.
import { getClock, setMarchSetOut } from "@/lib/db/clock";
import { getCurrentLocation, getLocationByName } from "@/lib/db/locations";
import type { ToolError } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";

// Two hours at a normal pace: nearer than this the party may well be in the
// country around the place it left.
const AWAY_MILES = 6;

// The whole party has walked `miles` more. Returns what the travel result
// says of the map, "" while they are still near the place they set out from.
export function marchedOn(campaignId: string, miles: number): string {
  const here = getCurrentLocation(campaignId);
  if (!here || miles <= 0) {
    return "";
  }
  const before = getClock(campaignId).setOut;
  const walked = Math.round((miles + (before?.placeId === here.id ? before.miles : 0)) * 10) / 10;
  setMarchSetOut(campaignId, { placeId: here.id, miles: walked });
  return walked >= AWAY_MILES ? ` The map still has them at ${here.name}, ${walked} miles back: where they stop now is another place, with a name of its own (move_party).` : "";
}

// Asked once: the walk is forgotten with the question, so the same call sent
// again stands (they did turn back), and so does whatever the table does next.
export function filedAtSetOut(campaignId: string, call: { tool: string; name: string; layout: string }): ToolError | null {
  const setOut = getClock(campaignId).setOut;
  const here = setOut ? getCurrentLocation(campaignId) : null;
  if (!setOut || !here || here.id !== setOut.placeId || setOut.miles < AWAY_MILES) {
    return null;
  }
  const returns = call.tool === "move_party" && getLocationByName(campaignId, call.name)?.id === here.id;
  const redraws = call.tool === "update_location" && call.layout.trim() !== "" && textKey(call.layout) !== textKey(here.layoutDescription);
  if (!returns && !redraws) {
    return null;
  }
  setMarchSetOut(campaignId, null);
  return {
    error: `The party has walked ${setOut.miles} miles since ${here.name}, so where they stand now is another place, and this call would file it as ${here.name}. Nothing was recorded. Call move_party with a name for the place they have reached (a camp or a stretch of road has one too: "Camp on the salt flats") and its layout. If they did come back to ${here.name}, send the same call again.`,
    retry: true,
  };
}
