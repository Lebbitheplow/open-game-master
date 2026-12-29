import { textKey } from "@/lib/language/text-logic";
import {
  fileUnderPlace,
  getLocation,
  listLocations,
  setLocationParent,
  type CampaignLocation,
} from "@/lib/db/locations";
import { cannotHold } from "@/lib/overworld/filing-logic";
import { placeNamedInside, placeTree, type PlaceDistance } from "@/lib/overworld/places";

// Where an area move_party just named sits among the region's places (issue
// 548), decided once:
// - partOf files it under that place, making the place if it is new. It
//   applies to a place made now or one nobody has filed yet, never over the
//   DM's own filing; and not when it names the place the party set out from
//   while the call also says the new place lies half a day or more away,
//   which is a region named as a place rather than a room of one.
//   Nor when the bigger place cannot hold it (src/lib/overworld/filing-logic.ts):
//   a road, open country named for a city, a bare name for a whole desert.
// - A new place given a direction or distance and no partOf is a place of
//   its own: the model said where it lies.
// - A new place with neither files under a place whose whole name its own
//   opens with ("Hollowroot Vault Entrance" under "Hollowroot Vault"), the
//   way a model names a room when it forgets partOf.
// The note is for the model, said only when its partOf was not applied.
const FAR: ReadonlySet<PlaceDistance> = new Set(["half a day", "a day", "several days"]);

const CANNOT_HOLD = {
  road: "is a road, which leads past places and holds none",
  country: "is open country with whole settlements in it",
  land: "is no land that open country lies inside",
} as const;

// In words, why the bigger place named cannot hold this one; "" when it can.
function held(
  places: readonly CampaignLocation[],
  parent: CampaignLocation | null,
  input: { locationId: string; partOf: string; hasBearing: boolean; kind: string | null },
): string {
  // Already filed there: the GM's word, or one given before.
  const own = places.find((place) => place.id === input.locationId);
  if (own?.parentName && textKey(own.parentName) === textKey(input.partOf)) {
    return "";
  }
  const kindOf = (place: CampaignLocation | undefined) => place?.ambience?.bed || null;
  const under = parent?.parentName ? places.find((place) => textKey(place.name) === textKey(parent.parentName!)) : undefined;
  const parts = parent ? places.filter((place) => place.id !== input.locationId && place.parentName && textKey(place.parentName) === textKey(parent.name)) : [];
  const wrong = cannotHold(
    { name: parent?.name ?? input.partOf, kind: parent ? kindOf(parent) : null },
    { kind: input.kind, apart: input.hasBearing },
    { under: under ? { kind: kindOf(under) } : null, parts: parts.map((place) => ({ kind: kindOf(place) })) },
  );
  return wrong ? CANNOT_HOLD[wrong] : "";
}

export function filePlace(
  campaignId: string,
  input: {
    locationId: string;
    isNew: boolean;
    partOf: string;
    setOutFrom: string | null;
    distance: PlaceDistance | null;
    hasBearing: boolean;
    // The kind of place it is, as this call says or as it is on record.
    kind: string | null;
  },
): { location: CampaignLocation | null; parentMade: CampaignLocation | null; note: string } {
  const location = getLocation(input.locationId);
  if (!location) {
    return { location: null, parentMade: null, note: "" };
  }
  const places = listLocations(campaignId);
  if (input.partOf) {
    if (!input.isNew && location.parentName !== null && textKey(location.parentName) !== textKey(input.partOf)) {
      const where = location.parentName ? `part of ${location.parentName}` : "a place of its own";
      return { location, parentMade: null, note: ` partOf was not applied: ${location.name} is already ${where}.` };
    }
    const named = places.find((place) => textKey(place.name) === textKey(input.partOf));
    if (named && input.setOutFrom && input.distance && FAR.has(input.distance)) {
      const tree = placeTree(places);
      const start = tree.topOf(input.setOutFrom);
      if (start === tree.topOf(named.id)) {
        if (input.isNew) {
          setLocationParent(campaignId, location.id, "");
        }
        const from = places.find((place) => place.id === start)?.name ?? named.name;
        return {
          location: getLocation(location.id),
          parentMade: null,
          note: ` partOf was not applied: the party set out from ${from}, and a place ${input.distance} away is a place of its own.`,
        };
      }
    }
    const why = held(places, named ?? null, input);
    if (why) {
      return { location, parentMade: null, note: ` partOf was not applied: ${named?.name ?? input.partOf} ${why}, so ${location.name} is a place of its own.` };
    }
    const filed = fileUnderPlace(campaignId, location.id, input.partOf);
    if ("error" in filed) {
      return { location, parentMade: null, note: ` partOf was not applied: ${filed.error}` };
    }
    return { location: filed.location, parentMade: filed.created ? filed.parent : null, note: "" };
  }
  // A new place with neither stays unfiled, which a later partOf may still
  // settle.
  if (input.isNew) {
    const inside = input.hasBearing
      ? null
      : placeNamedInside(location.name, places.filter((place) => place.id !== location.id));
    if (inside || input.hasBearing) {
      setLocationParent(campaignId, location.id, inside?.name ?? "");
      return { location: getLocation(location.id), parentMade: null, note: "" };
    }
  }
  return { location, parentMade: null, note: "" };
}
