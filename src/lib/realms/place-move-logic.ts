// A place moved to another realm (issue 1536): what goes with it, what the
// move leaves behind, and when it is refused. Pure, so a suite reads it and
// the server's review and its move agree: no database, no network, no
// translation.
//
// A realm is a cut above the place tree (realm-logic.ts), so a place takes
// every part filed under it along, and leaves the bigger place it was part
// of: a room cannot sit in a town across the sea. A way between realms that
// named the place at this realm's end stops naming it, because the way still
// joins the two realms it was drawn between and the place is no longer at
// either of them. At a play table the party goes with the place it stands
// in: where the party is has always been read from its place
// (src/lib/db/realms.ts partyRealm), every seat's map follows it and says
// "You arrive in" (realm-screen-logic.ts realmArrival), so the review names
// that place for the dialog to say so before anything moves.

import { textKey } from "@/lib/language/text-logic";
import { placeTree } from "@/lib/overworld/places";

export type MovingPlace = {
  id: string;
  name: string;
  parentName?: string | null;
  realmId?: string | null;
  isCurrent?: boolean;
};

export type CrossingEnds = { id: string; fromRealm: string; toRealm: string; fromPlace: string; toPlace: string };

// One end of a way between realms, and the place it named there.
export type WayEnd = { id: string; end: "from" | "to"; place: string };

export type PlaceMovePlan = {
  place: { id: string; name: string; realmId: string };
  // The place, then every part below it, nearest first: all of them move.
  ids: string[];
  // The parts' names, in that order.
  parts: string[];
  // The bigger place it is filed under and will leave, or "".
  partOf: string;
  // The place among those moving that the party stands in, or null.
  standing: { id: string; name: string } | null;
  // The ends, in the realm it leaves, that name a place among those moving.
  ways: WayEnd[];
};

export function planPlaceMove(
  places: readonly MovingPlace[],
  crossings: readonly CrossingEnds[],
  placeId: string,
): PlaceMovePlan | null {
  const place = places.find((entry) => entry.id === placeId);
  if (!place) {
    return null;
  }
  const realmId = place.realmId ?? "";
  const tree = placeTree([...places]);
  const ids = [place.id, ...tree.descendantsOf(place.id)];
  const byId = new Map(places.map((entry) => [entry.id, entry]));
  const moving = ids.flatMap((id) => byId.get(id) ?? []);
  const parent = tree.parentOf.get(place.id);
  // A place by its whole name, folded as every place name is.
  const moves = (name: string) => moving.some((entry) => textKey(entry.name) === textKey(name));
  const stood = moving.find((entry) => entry.isCurrent);
  const ways: WayEnd[] = [];
  for (const crossing of crossings) {
    if (crossing.fromRealm === realmId && crossing.fromPlace && moves(crossing.fromPlace)) {
      ways.push({ id: crossing.id, end: "from", place: crossing.fromPlace });
    }
    if (crossing.toRealm === realmId && crossing.toPlace && moves(crossing.toPlace)) {
      ways.push({ id: crossing.id, end: "to", place: crossing.toPlace });
    }
  }
  return {
    place: { id: place.id, name: place.name, realmId },
    ids,
    parts: moving.slice(1).map((entry) => entry.name),
    partOf: parent ? (byId.get(parent)?.name ?? "") : "",
    standing: stood ? { id: stood.id, name: stood.name } : null,
    ways,
  };
}

// Why a move cannot be made, in plain words, or null when it can.
export function placeMoveRefusal(plan: PlaceMovePlan | null, target: { realmKnown: boolean }): string | null {
  if (!plan) {
    return "That place is not in this campaign.";
  }
  if (!target.realmKnown) {
    return "That realm is not in this campaign.";
  }
  return null;
}

// A list of names short enough for one line of a dialog: the first few, then
// how many more.
export function shortNameList(names: readonly string[], keep = 4): { shown: string[]; more: number } {
  return names.length <= keep ? { shown: [...names], more: 0 } : { shown: names.slice(0, keep - 1), more: names.length - (keep - 1) };
}
