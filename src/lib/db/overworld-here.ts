import { getCurrentLocation, listLocations } from "@/lib/db/locations";
import { drawnOverworld, setOverworldParty } from "@/lib/db/overworld";
import { kingdomAt, type Kingdom } from "@/lib/overworld/kingdoms";
import type { XY } from "@/lib/overworld/logic";
import { placeTree } from "@/lib/overworld/places";
import { borderCrossedNote, regionLines } from "@/lib/overworld/region-prompt-logic";
import { textKey } from "@/lib/language/text-logic";

// The region map read for the GM's prompt and for an arrival (issue 1590).
// A table whose map nobody has drawn on answers with nothing.

// Where a place stands on its realm's map: its own dot, or the dot of the
// bigger place it is part of.
function spotOf(campaignId: string, locationId: string) {
  const everywhere = listLocations(campaignId);
  const place = everywhere.find((entry) => entry.id === locationId);
  const map = place ? drawnOverworld(campaignId, place.realmId) : null;
  if (!place || !map) {
    return null;
  }
  const here = everywhere.filter((entry) => entry.realmId === map.realmId);
  const tree = placeTree(here);
  const spot = (id: string): XY | null => map.anchors[tree.topOf(id)] ?? null;
  return { map, here, spot, at: spot(locationId) };
}

// The kingdom painted where a place stands on its realm's map, or null,
// for as many places as are asked: the maps and the place tree are read
// once. `marker` takes the party's marker over the place's own dot, for
// where the party stands: it is set for a party on the road between two.
export function kingdomFinder(campaignId: string): (locationId: string, marker?: boolean) => Kingdom | null {
  const everywhere = listLocations(campaignId);
  const realmOf = new Map(everywhere.map((place) => [place.id, place.realmId]));
  const realms = new Map<string, { map: NonNullable<ReturnType<typeof drawnOverworld>>; topOf: (id: string) => string } | null>();
  const realm = (realmId: string) => {
    if (!realms.has(realmId)) {
      const map = drawnOverworld(campaignId, realmId);
      realms.set(realmId, map?.kingdoms.grid ? { map, topOf: placeTree(everywhere.filter((entry) => entry.realmId === map.realmId)).topOf } : null);
    }
    return realms.get(realmId) ?? null;
  };
  return (locationId, marker = false) => {
    const realmId = realmOf.get(locationId);
    const found = realmId === undefined ? null : realm(realmId);
    const at = (marker ? found?.map.partyXy : null) ?? found?.map.anchors[found.topOf(locationId)];
    return found && at ? kingdomAt(found.map.kingdoms, found.map.width, at) : null;
  };
}

// The GM's lines on where the party stands. `visited` adds the places the
// prompt lists as visited to the routes onward.
export function regionLinesFor(campaignId: string): string[] {
  const current = getCurrentLocation(campaignId);
  const found = current ? spotOf(campaignId, current.id) : null;
  // The marker the GM put down beats the place: it is set for a party on
  // the road between two.
  const at = found?.map.partyXy ?? found?.at;
  if (!current || !found || !at) {
    return [];
  }
  const told = new Set(current.connections.map((name) => textKey(name)));
  return regionLines({
    map: found.map,
    at,
    places: found.here
      .filter((place) => place.id !== current.id && (told.has(textKey(place.name)) || place.visited))
      // The routes onward before the places behind.
      .sort((a, b) => Number(told.has(textKey(b.name))) - Number(told.has(textKey(a.name))))
      .flatMap((place) => {
        const spot = found.spot(place.id);
        return spot ? [{ name: place.name, at: spot }] : [];
      }),
  });
}

// The party has arrived somewhere. A marker the GM placed for the road is
// taken up: left down, it kept the party on the map where it stood before
// the journey, and the region's lines above with it. Returns the note for a
// border crossed on the way.
export function settleArrival(campaignId: string, input: { fromId: string | null; toId: string }): string {
  const to = spotOf(campaignId, input.toId);
  const from = input.fromId ? spotOf(campaignId, input.fromId) : null;
  for (const map of [to?.map, from?.map]) {
    if (map?.partyXy) {
      setOverworldParty(campaignId, null, map.realmId);
    }
  }
  // Another realm is another map: there is no border between the two.
  return to ? borderCrossedNote(to.map, from?.map.realmId === to.map.realmId ? from.at : null, to.at) : "";
}
