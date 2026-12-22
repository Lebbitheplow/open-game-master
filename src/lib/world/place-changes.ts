import { getClock } from "@/lib/db/clock";
import { insertFact, type WorldFact } from "@/lib/db/facts";
import { getFaction, listFactions } from "@/lib/db/factions";
import { getCurrentLocation, getLocation, getLocationByName, insertKnownLocation, listLocations, type CampaignLocation } from "@/lib/db/locations";
import { getPlaceRecord, listPlaceRecords, savePlaceRecord, type PlaceRecord } from "@/lib/db/place-states";
import { formatDate } from "@/lib/dm/calendar";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { textKey } from "@/lib/language/text-logic";
import { placeTree } from "@/lib/overworld/places";
import {
  applyPlaceChange,
  checkPlaceChange,
  hearPlaceState,
  placeNewsText,
  placesThatMatter,
  placeStateLine,
  sameState,
  type PlaceChangeBy,
  type PlaceStateKind,
} from "@/lib/world/place-state-logic";

// The one way a place's state changes (src/lib/world/place-state-logic.ts):
// the GM from the place's menu, a world arc reaching a rung
// (src/lib/dm/world-tick.ts), a progress clock filling
// (src/lib/dm/story-progress.ts). Each writes the place's row, one piece of
// news, and the contentless places_updated every seat refetches its own view
// on. Zero model calls.
//
// The party hears of a change at once only when it is there to see it (it
// stands in the place, or in a part of it, or in the bigger place it is part
// of). Otherwise the change is the GM's secret until word reaches them
// (src/lib/world/news.ts).

export type PlaceChangeRequest = {
  // The place, by id or by name.
  locationId?: string;
  place?: string;
  kind: PlaceStateKind | null;
  // The faction holding it or behind it, by id or by name.
  faction?: string;
  why?: string;
  by: PlaceChangeBy;
};

export type PlaceChanged = { record: PlaceRecord; news: WorldFact | null; changed: boolean };

function announce(campaignId: string) {
  publishEphemeral(campaignId, "places_updated", { at: Date.now() });
  publishEphemeral(campaignId, "facts_updated", {});
}

// The in-world date as a person at the table says it, without the hour.
function worldDate(campaignId: string): string {
  try {
    const clock = getClock(campaignId);
    return formatDate(clock.calendar, clock.instant).replace(/\s*\([^)]*\)\s*$/, "");
  } catch {
    return "";
  }
}

// The party sees what happens where it stands: the place itself, any part of
// it, or the bigger place it is part of.
export function partyIsAt(campaignId: string, location: Pick<CampaignLocation, "id">): boolean {
  const current = getCurrentLocation(campaignId);
  if (!current) return false;
  if (current.id === location.id) return true;
  const tree = placeTree(listLocations(campaignId));
  return tree.topOf(current.id) === tree.topOf(location.id);
}

function findFaction(campaignId: string, ref: string | undefined): { id: string; name: string } {
  const wanted = (ref ?? "").trim();
  if (!wanted) return { id: "", name: "" };
  const byId = getFaction(wanted);
  if (byId && byId.campaignId === campaignId) return { id: byId.id, name: byId.name };
  const byName = listFactions(campaignId).find((faction) => textKey(faction.name) === textKey(wanted) || textKey(`the ${faction.name}`) === textKey(wanted));
  // A faction the table has no row for (an arc's warband) still holds the
  // place by name.
  return byName ? { id: byName.id, name: byName.name } : { id: "", name: wanted.slice(0, 80) };
}

export function changePlace(campaignId: string, request: PlaceChangeRequest): PlaceChanged | { error: string } {
  const location = request.locationId ? getLocation(request.locationId) : request.place ? getLocationByName(campaignId, request.place) : null;
  if (!location || location.campaignId !== campaignId) {
    return { error: request.place ? `There is no place called ${request.place} in this campaign.` : "That place is not in this campaign." };
  }
  const faction = findFaction(campaignId, request.faction);
  const heard = partyIsAt(campaignId, location);
  const checked = checkPlaceChange({
    kind: request.kind,
    factionId: faction.id,
    factionName: faction.name,
    why: request.why,
    by: request.by,
    when: worldDate(campaignId),
    at: new Date().toISOString(),
    heard,
  });
  if ("error" in checked) return checked;
  const record = getPlaceRecord(campaignId, location.id)!;
  if (sameState(record.state, checked.change)) {
    return { record, news: null, changed: false };
  }
  const next = applyPlaceChange(record.state, record.history, checked.change);
  savePlaceRecord(campaignId, location.id, next.state, next.history);
  const news = insertFact({
    campaignId,
    category: "location",
    subject: location.name,
    fact: placeNewsText(location.name, checked.change, record.state),
    knownBy: heard ? "party" : "dm",
    source: request.by === "gm" ? "manual" : "simulation",
    news: true,
  });
  announce(campaignId);
  return { record: getPlaceRecord(campaignId, location.id)!, news, changed: true };
}

// A rung that brings a place onto the map (the drowned city surfaces): it is
// made the way a described region's places are, unvisited, and word of it
// is the party's at once, since a place on their map is a place they know of.
// Null when the place was on record already. The news says only that it is
// spoken of: the rung that raised it is the GM's secret.
export function revealPlace(campaignId: string, name: string): CampaignLocation | null {
  if (getLocationByName(campaignId, name)) return null;
  const location = insertKnownLocation({ campaignId, name });
  if (!location) return null;
  publishPersisted(campaignId, "location_updated", { location });
  insertFact({
    campaignId,
    category: "location",
    subject: location.name,
    fact: `${location.name} is spoken of for the first time.`,
    knownBy: "party",
    source: "simulation",
    news: true,
  });
  announce(campaignId);
  return location;
}

// The party now knows what has happened at these places (it arrived, or the
// GM let it hear). True when anything was new to it.
export function hearPlaces(campaignId: string, names: readonly string[]): boolean {
  const keys = new Set(names.filter(Boolean).map(textKey));
  let changed = false;
  for (const record of listPlaceRecords(campaignId)) {
    if (!keys.has(textKey(record.name))) continue;
    const heard = hearPlaceState(record.state, record.history);
    if (heard.changed) {
      savePlaceRecord(campaignId, record.locationId, heard.state, heard.history);
      changed = true;
    }
  }
  if (changed) publishEphemeral(campaignId, "places_updated", { at: Date.now() });
  return changed;
}

// GAME STATE: a short line for each place that matters now (where the party
// stands and where its routes lead) and has a state. Nothing at all on a
// table where no place has changed.
export function placeStateLinesFor(campaignId: string): string[] {
  const records = listPlaceRecords(campaignId).filter((record) => record.state);
  if (!records.length) return [];
  const current = getCurrentLocation(campaignId);
  const names = placesThatMatter(current, records);
  return names.flatMap((name) => {
    const record = records.find((entry) => entry.name === name);
    return record?.state ? [placeStateLine(record.name, record.state)] : [];
  });
}
