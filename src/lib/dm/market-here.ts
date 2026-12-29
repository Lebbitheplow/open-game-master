import { getHeroPlace } from "@/lib/db/hero-place";
import { listLocations } from "@/lib/db/locations";
import { listShopsAt } from "@/lib/db/shops";
import { placeTree } from "@/lib/overworld/places";
import { sceneHoldsSettlement } from "@/lib/overworld/settlement";

// Whether a costly material component can be bought where the caster stands
// (issue 1352): the purse buys one at a shop, or in a settlement where the
// trade is, and nowhere else. A diamond for Revivify is not for sale at the
// bottom of a crypt, nor a rod for Plane Shift on the open sea.
//
// The place decides with what the table already records: a shop standing at
// it or at a place it is part of, else the kind of the nearest of those that
// has one (src/lib/overworld/settlement.ts: a dungeon, a forest, a ship hold
// no settlement). A place nobody gave a kind may be a town, so it buys, and
// so does a table with no place yet: nothing says there is no market there.
//
// Returns the name of the place with no market, or null where one is.
export function noMarketHere(campaignId: string, sheetId?: string): string | null {
  const current = getHeroPlace(campaignId, sheetId);
  if (!current) {
    return null;
  }
  const places = listLocations(campaignId);
  const tree = placeTree(places);
  const chain = [current];
  const seen = new Set([current.id]);
  for (let parent = tree.parentOf.get(current.id); parent && !seen.has(parent); parent = tree.parentOf.get(parent)) {
    seen.add(parent);
    const place = places.find((entry) => entry.id === parent);
    if (!place) {
      break;
    }
    chain.push(place);
  }
  if (chain.some((place) => listShopsAt(campaignId, place.id, place.name).length > 0)) {
    return null;
  }
  const kind = chain.find((place) => place.ambience?.bed)?.ambience?.bed ?? null;
  return sceneHoldsSettlement(kind) ? null : current.name;
}
