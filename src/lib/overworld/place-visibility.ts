// Which places the players' Region map shows. Pure and alias-free like
// places.ts, so the scripts load it directly; the rim is
// src/lib/db/overworld.ts overworldView.
//
// Every place on record used to show to every player, by name, the moment it
// existed: a workshop's prepared places arrive in a campaign unvisited, so
// the lair the party has not heard of sat on their map as a faint dot with
// its name beside it. A place the GM marks hidden stays off the players' map
// until the party gets there (the storyteller's move there marks it visited,
// src/lib/db/locations.ts) or the GM shows it, which clears the mark.
// Nothing else changes for it: the storyteller still knows the place, as it
// knows every unvisited one, and lists only visited places as the party's
// own (src/lib/dm/turn.ts visitedLocationNames).

import { placeTree, type PlaceRef } from "./places.ts";
import { textKey } from "../language/text-logic.ts";

export type VisiblePlace = PlaceRef & { visited: boolean; isCurrent: boolean; hidden?: boolean; connections?: string[] };

export function placeHiddenFromPlayers(place: { hidden?: boolean; visited: boolean; isCurrent?: boolean }): boolean {
  return Boolean(place.hidden) && !place.visited && !place.isCurrent;
}

// The places a player's map shows, in their order. A hidden place shows once
// the party has stood in it or in any part of it (a hall reached through its
// cellar is reached), and a route to a place still hidden is not drawn, so
// the line does not point at it either.
export function placesShownToPlayers<T extends VisiblePlace>(places: T[]): T[] {
  const tree = placeTree(places);
  const byId = new Map(places.map((place) => [place.id, place]));
  const reached = (id: string) =>
    [id, ...tree.descendantsOf(id)].some((part) => {
      const place = byId.get(part);
      return Boolean(place && (place.visited || place.isCurrent));
    });
  // A part of a hidden place is as hidden as the place: the cellar of the
  // lair would name the lair.
  const markedAbove = (id: string) => {
    for (let at: string | null | undefined = id, step = 0; at && step <= places.length; at = tree.parentOf.get(at), step += 1) {
      if (byId.get(at)?.hidden) return true;
    }
    return false;
  };
  const hidden = new Set(places.filter((place) => markedAbove(place.id) && !reached(place.id)).map((place) => place.id));
  if (!hidden.size) return places;
  const hiddenNames = new Set(places.filter((place) => hidden.has(place.id)).map((place) => textKey(place.name)));
  return places
    .filter((place) => !hidden.has(place.id))
    .map((place) =>
      place.connections?.some((name) => hiddenNames.has(textKey(name)))
        ? { ...place, connections: place.connections.filter((name) => !hiddenNames.has(textKey(name))) }
        : place,
    );
}
