// Those still on the way stand on a place of their own. travel moves nobody on
// the map, so a hero on a coach four hours out of town stood at the inn on
// record, beside the friend who had stayed there: the next turn told them
// together in the town, and then together on the coach (a player's report,
// 2027-01-02). A turn of the storyteller's that ends with the scene hours from
// where the map has it puts those who travelled on the road: a real place, so
// who is where, the scene line, the light and the cut between two groups all
// read it as they read any other. The move that names where they arrive leaves
// it, with the way counted from where it began, and the road goes off the map.
import { heldNarrationSeq } from "@/lib/dm/narration-slot";
import { campaignLanguage, markSceneStart, setCampaignScene, type Campaign } from "@/lib/db/campaigns";
import { getClock, setMarchSetOut, setRoads } from "@/lib/db/clock";
import { listDroppedItems } from "@/lib/db/dropped-items";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getCurrentLocation, getLocation, getLocationByName, setLocationLinks, setLocationParent, upsertCurrentLocation, type CampaignLocation } from "@/lib/db/locations";
import { listRecentMessages } from "@/lib/db/messages";
import { listNpcs, setNpcPlace } from "@/lib/db/npcs";
import { placeArrival } from "@/lib/db/overworld-arrival";
import { getParty } from "@/lib/db/party";
import { followSceneAmbience } from "@/lib/dm/ambience-tools";
import { tableT } from "@/lib/dm/lend-character";
import { farEnough, joined, roadAt } from "@/lib/dm/march-place";
import type { RoadStretch } from "@/lib/dm/march-state";
import { followersOf, inTheScene, noteWalk, planPartyMove, settlePartyMove, unmakePlaces } from "@/lib/dm/party-split";
import { forgetWays, recordWay } from "@/lib/dm/ways";
import { distanceOf, pointOf, roundTrip } from "@/lib/dm/ways-logic";
import { publishPersisted } from "@/lib/events";
import { textKey } from "@/lib/language/text-logic";
import type { PlaceDirection } from "@/lib/overworld/places";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { CONVEYANCES, vesselMph } from "@/lib/srd/travel";

const onWater = (aboard: string | undefined) => Boolean(vesselMph(CONVEYANCES.find((kind) => kind === aboard)));

// A place on record that is itself what they ride, a ship or a wagon, goes
// with them: nobody aboard her has left it. Told by its sound at any table,
// and by its name too where that is English. A carriage needs no more than
// that: a live table boarded "Millbrook Mail Coach" and rode on with a travel
// that left out `aboard` (2027-01-02). A ship does, for she may lie moored
// while they walk inland.
const VEHICLE_BEDS: ReadonlySet<string> = new Set(["ship", "carriage", "starship"]);
const VEHICLE = "(?:ship|boat|raft|barge|ferry|deck|cabin|hold|wagons?|coach|carriage|caravan|cart|sledge?)";
const VEHICLE_NAME = new RegExp(`\\b${VEHICLE}\\b`, "i");
// "Millbrook Mail Coach" is one, and "The Coach House" an inn.
const VEHICLE_ITSELF = new RegExp(`\\b${VEHICLE}$`, "i");

function rides(campaign: Campaign, here: CampaignLocation, aboard: string | undefined, name = VEHICLE_NAME): boolean {
  const bed = here.ambience?.bed ?? "";
  return bed === "carriage" || (Boolean(aboard) && (VEHICLE_BEDS.has(bed) || (campaignLanguage(campaign.id) === "english" && name.test(here.name))));
}

// What they boarded as a place of its own leaves with them: from here on it is
// the road they are on, counted from where they boarded it. False where the
// place is no such thing, is under way already, or nobody knows where it stood.
export function setsOffWith(campaign: Campaign, aboard: string | undefined, reason: string): boolean {
  const here = getCurrentLocation(campaign.id);
  const bed = here?.ambience?.bed ?? "";
  if (!here || !rides(campaign, here, aboard, VEHICLE_ITSELF) || (bed && !VEHICLE_BEDS.has(bed)) || roadAt(campaign.id, here.id)) {
    return false;
  }
  // A cabin of hers is where they sleep: the ship is what sails.
  const whole = here.parentName ? getLocationByName(campaign.id, here.parentName) : null;
  if ((whole && rides(campaign, whole, aboard, VEHICLE_ITSELF)) || (campaignLanguage(campaign.id) === "english" && roundTrip(reason))) {
    return false;
  }
  const from = boardedAt(campaign.id, here);
  if (!from) {
    return false;
  }
  forgetWays(campaign.id, here.id);
  if (whole) {
    setLocationParent(campaign.id, here.id, "");
  }
  const kind = aboard ?? (bed === "carriage" ? bed : undefined);
  setRoads(campaign.id, [...(getClock(campaign.id).roads ?? []), { placeId: here.id, from, miles: 0, ...(kind ? { aboard: kind } : {}), named: true }]);
  return true;
}

// What they ride where a travel does not say: aboard a coach that is the place
// they are in, they ride her on. Read as a march, an afternoon inside had the
// evening's ride refused as a forced one (live session, 2027-01-02). On the
// open road they may have got down.
export function ridingHere(campaignId: string): (typeof CONVEYANCES)[number] | undefined {
  const here = getCurrentLocation(campaignId);
  const road = here ? roadAt(campaignId, here.id) : null;
  const aboard = road?.named ? road.aboard : !road && here?.ambience?.bed === "carriage" ? "carriage" : undefined;
  return CONVEYANCES.find((kind) => kind === aboard);
}

// The last way to it, or the place its routes name where only some of them
// went aboard: no way is kept of that.
function boardedAt(campaignId: string, here: CampaignLocation): string | null {
  const way = (getClock(campaignId).ways ?? []).findLast((entry) => entry.from === here.id || entry.to === here.id);
  return way ? (way.from === here.id ? way.to : way.from) : (here.connections.map((name) => getLocationByName(campaignId, name)?.id).findLast((id) => id && id !== here.id) ?? null);
}

// Named without the place they left: many a record is read by the place names
// in it, and "The Road from Greywater" would be Greywater to all of them.
function roadName(campaign: Campaign, aboard: string | undefined): string {
  const t = tableT(campaign);
  return onWater(aboard) ? t("The Open Water") : t("The Open Road");
}

// Another group may be on a road of its own.
function freeName(campaign: Campaign, aboard: string | undefined): string {
  const name = roadName(campaign, aboard);
  let free = name;
  for (let next = 2; getLocationByName(campaign.id, free); next += 1) {
    free = `${name} (${next})`;
  }
  return free;
}

// The journey the scene is on and the map does not show yet, or null. A whole
// party crossing between realms is landed by the crossing itself; where a
// friend stayed on the quay, those at sea are at sea.
function unfiled(campaign: Campaign) {
  const clock = getClock(campaign.id);
  const here = getCurrentLocation(campaign.id);
  const setOut = clock.setOut;
  return here && setOut?.placeId === here.id && !setOut.loop && (!clock.journey || setOut.ids) && farEnough(setOut) && !rides(campaign, here, setOut.aboard) ? { here, setOut } : null;
}

// Those of the scene a travel call names, where it leaves a hero of it
// behind; null where everyone goes. A companion the call forgot is no
// parting: a small model lists the players' heroes and means the party.
export function someOfScene(campaign: Campaign, travellers: readonly CharacterSheet[]): { ids: string[]; staying: string[] } | null {
  const scene = inTheScene(campaign);
  const goes = new Set(travellers.map((sheet) => sheet.id));
  const going = scene.filter((sheet) => goes.has(sheet.id));
  const staying = scene.filter((sheet) => !goes.has(sheet.id));
  return going.some((sheet) => !sheet.isCompanion) && staying.some((sheet) => !sheet.isCompanion) ? { ids: going.map((sheet) => sheet.id), staying: staying.map((sheet) => sheet.name) } : null;
}

// What a travel result says when some of the scene stayed: the one chance to
// put it right in the same turn.
export function partingNote(campaign: Campaign, staying: readonly string[], aboard: string | undefined): string {
  const here = getCurrentLocation(campaign.id)?.name;
  return here ? ` ${staying.join(" and ")} did not travel and ${staying.length === 1 ? "is" : "are"} still at ${here}. If they came along after all, call move_party with name "${roadName(campaign, aboard)}" and characterIds ["everyone"].` : "";
}

// The storyteller's own word on who is on the road, in the turn they set out.
export function movedToRoad(campaign: Campaign, name: string, who: unknown): CampaignLocation | null {
  const due = unfiled(campaign);
  return due && textKey(name) === textKey(roadName(campaign, due.setOut.aboard)) ? takeToTheRoad(campaign, { who }) : null;
}

// A move_party of no names, in a reply whose travel took only some of the
// scene, is those travellers': the move runs first (turn.ts), and read as
// everyone's it took the friend who had stayed along.
export function withTravellers(rawMove: string, travel: { characterIds?: unknown }, campaign: Campaign): string {
  const refs = Array.isArray(travel.characterIds) ? travel.characterIds : [];
  const args = JSON.parse(rawMove || "{}") as { characterIds?: unknown };
  const some = Array.isArray(args.characterIds) && args.characterIds.length ? null : someOfScene(campaign, inTheScene(campaign).filter((sheet) => refs.some((ref) => ref === sheet.id || textKey(String(ref)) === textKey(sheet.name))));
  return some ? JSON.stringify({ ...args, characterIds: some.ids }) : rawMove;
}

// Who a move from the road takes. A small model lists the hero who spoke and
// forgets the companion on the seat beside her, who was then alone on a road
// hours from anywhere (live session, 2027-01-02).
export function offTheRoad(campaign: Campaign, refs: unknown): unknown {
  const scene = inTheScene(campaign);
  const wanted = Array.isArray(refs) ? refs.map(String) : [];
  const named = wanted.map((ref) => scene.find((sheet) => sheet.id === ref || textKey(sheet.name) === textKey(ref)));
  return named.length && named.every((sheet) => sheet) && !someOfScene(campaign, named as CharacterSheet[]) ? scene.map((sheet) => sheet.id) : refs;
}

// The scene's travellers put on the road, or null where nobody is far enough
// along, a fight holds them, or a crossing between realms lands them itself.
// `told`: the seq of the narration that told them leaving, which answered
// nobody it left behind and is the first of the road.
export function takeToTheRoad(campaign: Campaign, given: { who?: unknown; told?: number } = {}): CampaignLocation | null {
  const due = unfiled(campaign);
  if (!due || getActiveEncounter(campaign.id)) {
    return null;
  }
  const { here, setOut } = due;
  const on = roadAt(campaign.id, here.id);
  const from = on?.from ?? here.id;
  const stretch: RoadStretch = joined(on, setOut);
  const origin = getLocation(from);
  const name = freeName(campaign, stretch.aboard);
  const heard = given.told === undefined ? undefined : (listRecentMessages(campaign.id, 60).findLast((message) => message.authorType === "dm" && message.seq !== given.told)?.seq ?? 0);
  const move = planPartyMove(campaign, given.who ?? setOut.ids, name, here.name, true, heard);
  let location = upsertCurrentLocation({ campaignId: campaign.id, name, connections: origin ? [origin.name] : [], followers: followersOf(move) });
  const bed = onWater(stretch.aboard) ? "ship" : stretch.aboard === "carriage" ? "carriage" : "";
  if (bed) {
    const ambience = { bed, music: "" };
    setLocationLinks(location.id, { ambience });
    location = { ...location, ambience };
  }
  setMarchSetOut(campaign.id, null);
  setRoads(campaign.id, [...(getClock(campaign.id).roads ?? []), { placeId: location.id, from, ...stretch }]);
  setCampaignScene(campaign.id, location.name);
  markSceneStart(campaign.id, given.told ?? heldNarrationSeq(campaign.id));
  publishPersisted(campaign.id, "campaign_updated", { scene: location.name });
  if (move) {
    settlePartyMove(campaign, { ...move, to: location.name }, location.id);
  }
  noteWalk(campaign.id, here.name);
  const minutes = stretch.minutes ?? 0;
  placeArrival(campaign.id, { locationId: location.id, fromId: from, newIds: [location.id], direction: pointOf(stretch.course, minutes), distance: distanceOf(minutes) });
  publishPersisted(campaign.id, "location_updated", { location });
  followSceneAmbience(campaign, bed || null, here.ambience?.bed || null);
  leaveRoads(campaign);
  return location;
}

// The storyteller has given what they ride a name of its own ("The Mail
// Coach", "The Gull's Cabin"): they are as far along the way as they were.
export function roadAboard(campaign: Campaign, fromId: string, to: CampaignLocation): { direction: PlaceDirection | null; minutes: number } | null {
  const road = roadAt(campaign.id, fromId);
  if (!road) {
    return null;
  }
  const own = { ...road, placeId: to.id, named: true as const };
  forgetWays(campaign.id, to.id);
  setRoads(campaign.id, [...(getClock(campaign.id).roads ?? []).filter((entry) => entry.placeId !== fromId && entry.placeId !== to.id), own]);
  if (!road.named) {
    unmakePlaces(campaign, [fromId]);
  }
  return { direction: pointOf(road.course, road.minutes ?? 0), minutes: road.minutes ?? 0 };
}

// The roads nobody of the party is on any more go off the map. Whoever was
// told on one (the driver, a guide, a fellow traveller) came with them: a
// person left on a road that is gone stands nowhere. One with something lying
// on it stays a place to go back to, with its way.
export function leaveRoads(campaign: Campaign) {
  const roads = getClock(campaign.id).roads ?? [];
  const here = getCurrentLocation(campaign.id);
  const away = new Set(getParty(campaign.id).away.map((group) => textKey(group.place)));
  const left = roads.filter((road) => {
    const place = getLocation(road.placeId);
    return !place || (place.id !== here?.id && !away.has(textKey(place.name)));
  });
  if (!left.length) {
    return;
  }
  for (const road of left) {
    const place = getLocation(road.placeId);
    if (!place || road.named) {
      continue;
    }
    const key = textKey(place.name);
    const littered = listDroppedItems(campaign.id).some((item) => textKey(item.place) === key);
    if (!littered && here) {
      listNpcs(campaign.id)
        .filter((npc) => textKey(npc.location) === key)
        .forEach((npc) => setNpcPlace(npc.id, { location: here.name }));
    }
    if (littered || !unmakePlaces(campaign, [place.id]).length) {
      const minutes = road.minutes ?? 0;
      const direction = pointOf(road.course, minutes);
      recordWay(campaign.id, { from: road.from, to: road.placeId, ...(direction ? { direction } : {}), minutes });
    }
  }
  setRoads(campaign.id, (getClock(campaign.id).roads ?? []).filter((road) => !left.some((gone) => gone.placeId === road.placeId)));
}
