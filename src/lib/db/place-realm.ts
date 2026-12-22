import { getLocation, listLocations, setLocationParent } from "@/lib/db/locations";
import { getOverworld, setOverworldAnchor } from "@/lib/db/overworld";
import { discoverRealm, getCrossing, getRealm, listCrossings, setLocationRealm, updateCrossing } from "@/lib/db/realms";
import type { XY } from "@/lib/overworld/logic";
import { placeMoveRefusal, planPlaceMove, type PlaceMovePlan, type WayEnd } from "@/lib/realms/place-move-logic";

// A place moved to another realm, whole (issue 1536): the rows
// (realms.ts setLocationRealm), the ways between realms that named it, and
// what an Undo needs to put it back as it stood. The rules are in
// src/lib/realms/place-move-logic.ts.
//
// Its spot on the map: none is carried over, because the two maps are not the
// same ground. The realm it lands in gives it one the next time its map is
// read, the way a place added by hand gets one (overworld.ts
// reconcileAnchors), and the map it left drops its dot the same way.

// What a move changed, which is also what moving it back may restore.
export type PlaceMoved = {
  // How many places moved: the place and its parts. 0 when it already lay there.
  moved: number;
  ids: string[];
  // The realm it left.
  from: string;
  // The bigger place it was part of there, or "".
  partOf: string;
  // Where its own dot stood on that realm's map, when it had one.
  anchor: XY | null;
  // The ends of ways between realms that named it, and no longer do.
  ways: WayEnd[];
  // The party stood in it, or in a part of it, and went along.
  carriedParty: boolean;
};

export type PutBack = { partOf?: string; anchor?: XY; ways?: WayEnd[] };

export function placeMovePlan(campaignId: string, locationId: string): PlaceMovePlan | null {
  const location = getLocation(locationId);
  if (!location || location.campaignId !== campaignId) {
    return null;
  }
  return planPlaceMove(listLocations(campaignId), listCrossings(campaignId), locationId);
}

// `live`: a play table, where the party goes with the place it stands in and
// the realm it lands in becomes one the players know, as on any arrival
// (src/lib/dm/turn.ts): they are standing in it. A workshop has no party.
// `putBack`: an Undo's word on how the place stood in the realm it returns
// to. Each part of it is restored only where it still can be.
export function movePlaceToRealm(
  campaignId: string,
  locationId: string,
  realmId: string,
  options: { live?: boolean; putBack?: PutBack } = {},
): PlaceMoved | { error: string } {
  const plan = placeMovePlan(campaignId, locationId);
  const refused = placeMoveRefusal(plan, { realmKnown: Boolean(getRealm(campaignId, realmId)) });
  if (refused || !plan) {
    return { error: refused ?? "That place is not in this campaign." };
  }
  const from = plan.place.realmId;
  if (from === realmId) {
    return { moved: 0, ids: [], from, partOf: "", anchor: null, ways: [], carriedParty: false };
  }
  // Read before the rows move: the map it leaves forgets the dot afterwards.
  const anchor = plan.partOf ? null : (getOverworld(campaignId, from).anchors[locationId] ?? null);
  const moved = setLocationRealm(campaignId, locationId, realmId);
  if ("error" in moved) {
    return moved;
  }
  for (const way of plan.ways) {
    updateCrossing(campaignId, way.id, way.end === "from" ? { fromPlace: "" } : { toPlace: "" });
  }
  const back = options.putBack;
  if (back?.partOf) {
    // Refused when the bigger place has gone or moved since: it then stands
    // on its own, which is where a move leaves any place.
    setLocationParent(campaignId, locationId, back.partOf);
  } else if (back?.anchor) {
    setOverworldAnchor(campaignId, locationId, back.anchor, realmId);
  }
  for (const way of back?.ways ?? []) {
    const crossing = getCrossing(campaignId, way.id);
    const stillOpen = crossing && (way.end === "from" ? crossing.fromRealm === realmId && !crossing.fromPlace : crossing.toRealm === realmId && !crossing.toPlace);
    if (stillOpen) {
      updateCrossing(campaignId, way.id, way.end === "from" ? { fromPlace: way.place } : { toPlace: way.place });
    }
  }
  const carriedParty = Boolean(options.live && plan.standing);
  if (carriedParty) {
    discoverRealm(campaignId, realmId);
  }
  return { moved: plan.ids.length, ids: plan.ids, from, partOf: plan.partOf, anchor, ways: plan.ways, carriedParty };
}
