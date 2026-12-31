import { getCampaignById } from "@/lib/db/campaigns";
import { getWorldDoc, hasWorldDoc, saveWorldDoc } from "@/lib/db/world-forge";
import { getClock } from "@/lib/db/clock";
import { insertFact, type WorldFact } from "@/lib/db/facts";
import { getFaction, listFactions } from "@/lib/db/factions";
import { getCurrentLocation, getLocation, getLocationByName, insertKnownLocation, listLocations, type CampaignLocation } from "@/lib/db/locations";
import { getPlaceRecord, listPlaceRecords, savePlaceRecord, type PlaceRecord } from "@/lib/db/place-states";
import { listSheets } from "@/lib/db/sheets";
import { formatDate } from "@/lib/dm/calendar";
import { noteFactionsHeard } from "@/lib/dm/factions-heard";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { textKey } from "@/lib/language/text-logic";
import { asTheyLie } from "@/lib/overworld/filing-logic";
import { placeTree } from "@/lib/overworld/places";
import { lawBook } from "@/lib/world/law";
import { creditPlaceChange } from "@/lib/world/place-credit";
import { placeOwner } from "@/lib/world/place-credit-logic";
import { linksAfterWar } from "@/lib/world/standing-logic";
import {
  applyPlaceChange,
  byTheParty,
  checkPlaceChange,
  hearPlaceState,
  placeNewsText,
  placesThatMatter,
  placeStateLine,
  sameState,
  type PlaceCause,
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
// of) or did it itself. Otherwise the change is the GM's secret until word
// reaches them (src/lib/world/news.ts).
//
// A change says who did it (the party, characters of it, a faction, the world
// on its own). The party's doing moves its standing with the factions that
// had a stake in the place, by code (src/lib/world/place-credit.ts).

// Who did it, as a caller names them: characters by id, a faction by id or
// name. Left out, it is the faction the change names, or the world.
export type PlaceCauseRequest = { kind: "party" } | { kind: "world" } | { kind: "characters"; ids: readonly string[] } | { kind: "faction"; faction: string };

export type PlaceChangeRequest = {
  // The place, by id or by name.
  locationId?: string;
  place?: string;
  kind: PlaceStateKind | null;
  // The faction holding it or behind it, by id or by name.
  faction?: string;
  why?: string;
  by: PlaceChangeBy;
  cause?: PlaceCauseRequest;
};

// `standing`: what the change did to the party's standing and its gods'
// favour, in the storyteller's words, and an alliance it ended (warEnds).
// Empty unless the party caused it or two allies came to blows.
export type PlaceChanged = { record: PlaceRecord; news: WorldFact | null; changed: boolean; standing: string[] };

const WAR_WORDS: Partial<Record<PlaceStateKind, string>> = { held: "took", besieged: "besieged", razed: "razed" };

// A war at the table ends an alliance (issue 1776: "If one group besieges,
// takes or razes the other's place during the campaign, any authored tie
// that says otherwise ends and the two are enemies"). The alliance is kept
// as history, "formerly allied with", with the day and the deed; the two are
// enemies from here by what the table works out (place-credit-logic.ts
// tableTies), and a tie written after this wins again, so peace can be
// made. Only at a table: a campaign plays on its own copy of the world, so
// the Workshop world it came from keeps its alliance, and a place changed in
// a workshop is its author's history, who wrote the ties to match. Returns
// the storyteller's line, or none.
function warEnds(campaignId: string, place: string, kind: PlaceStateKind | null, aggressor: { id: string; name: string }, owner: { id: string; name: string } | null, when: string): string[] {
  const deed = kind ? WAR_WORDS[kind] : undefined;
  if (!deed || !aggressor.id || !owner?.id || owner.id === aggressor.id || !hasWorldDoc(campaignId) || getCampaignById(campaignId)?.kind === "workshop") {
    return [];
  }
  const doc = getWorldDoc(campaignId);
  const after = linksAfterWar(doc.links, aggressor.id, owner.id, when, `Ended when ${aggressor.name} ${deed} ${place}.`);
  if (!after.ended) return [];
  saveWorldDoc(campaignId, { ...doc, links: after.links });
  publishEphemeral(campaignId, "factions_updated", { at: Date.now() });
  return [`${aggressor.name} ${deed} ${place}, which was ${owner.name}'s: the alliance between them is over, and they are enemies now. By the server; the tie is kept as "formerly allied with".`];
}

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
  const tree = placeTree(asTheyLie(listLocations(campaignId)));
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

// The cause as it is kept: characters by the names they have now, so the
// history still reads once one has left the table.
function readCause(campaignId: string, request: PlaceCauseRequest | undefined): PlaceCause | undefined | { error: string } {
  if (!request) return undefined;
  if (request.kind === "characters") {
    const sheets = listSheets(campaignId).filter((sheet) => !sheet.isCompanion && request.ids.includes(sheet.id));
    if (!sheets.length) return { error: "Whoever did it is not a character of this campaign. Pick again." };
    return { kind: "characters", ids: sheets.map((sheet) => sheet.id), names: sheets.map((sheet) => sheet.name) };
  }
  if (request.kind === "faction") {
    const faction = findFaction(campaignId, request.faction);
    return faction.id || faction.name ? { kind: "faction", ...faction } : { kind: "world" };
  }
  return { kind: request.kind };
}

export function changePlace(campaignId: string, request: PlaceChangeRequest): PlaceChanged | { error: string } {
  const location = request.locationId ? getLocation(request.locationId) : request.place ? getLocationByName(campaignId, request.place) : null;
  if (!location || location.campaignId !== campaignId) {
    return { error: request.place ? `There is no place called ${request.place} in this campaign.` : "That place is not in this campaign." };
  }
  const faction = findFaction(campaignId, request.faction);
  const cause = readCause(campaignId, request.cause);
  if (cause && "error" in cause) return cause;
  // What the party did, the party knows: it was there, wherever it stands now.
  const heard = partyIsAt(campaignId, location) || byTheParty(cause);
  const checked = checkPlaceChange({
    kind: request.kind,
    factionId: faction.id,
    factionName: faction.name,
    why: request.why,
    by: request.by,
    when: worldDate(campaignId),
    at: new Date().toISOString(),
    heard,
    ...(cause ? { cause } : {}),
  });
  if ("error" in checked) return checked;
  const record = getPlaceRecord(campaignId, location.id)!;
  if (sameState(record.state, checked.change)) {
    return { record, news: null, changed: false, standing: [] };
  }
  // Whose the place was before this: read before the change is written.
  const ruler = lawBook(campaignId).openRuler(location.id);
  const owner = placeOwner(record.state, record.history, ruler);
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
  const campaign = cause && byTheParty(cause) ? getCampaignById(campaignId) : null;
  const standing = campaign && cause ? creditPlaceChange(campaign, { place: location.name, before: record.state, history: record.history, change: checked.change, cause, ruler }) : [];
  const ended = warEnds(campaignId, location.name, checked.change.kind, faction, owner, checked.change.when);
  announce(campaignId);
  return { record: getPlaceRecord(campaignId, location.id)!, news, changed: true, standing: [...standing, ...ended] };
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
      // Who holds it, or held it, is part of what they hear.
      noteFactionsHeard(campaignId, [heard.state, ...heard.history].map((entry) => entry?.factionName ?? "").join("\n"));
      changed = true;
    }
  }
  if (changed) publishEphemeral(campaignId, "places_updated", { at: Date.now() });
  return changed;
}

// The factions behind what has happened to the places the turn is told of
// (here, the place it is part of, its routes): they matter in the scene
// (src/lib/dm/faction-attention.ts).
export function placeFactionsFor(campaignId: string): string[] {
  const records = listPlaceRecords(campaignId).filter((record) => record.state);
  if (!records.length) return [];
  const names = placesThatMatter(getCurrentLocation(campaignId), records);
  return records.filter((record) => names.includes(record.name)).flatMap((record) => (record.state?.factionId ? [record.state.factionId] : []));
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
