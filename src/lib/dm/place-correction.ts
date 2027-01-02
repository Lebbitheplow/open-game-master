// Where the party is, put right by whoever steers the story (issue 1630).
// The storyteller told an arrival and no move_party followed: the record kept
// the party in the basement it had climbed out of, the next turn was played
// there, and the talk upstairs had never happened. The lead could only ask
// for it in a turn of its own, which moved the story on.
//
// A correction is not a journey. No turn is taken and no time passes, nothing
// is narrated, no news is heard and nobody is written into the place, all of
// which a move does (turn-location.ts handleLocationCall). What follows from
// standing somewhere does follow: who travels with the party is there too,
// the scene line, the sound, the region map and the weather are that place's.
// The storyteller reads the place in its next GAME STATE, and one table line
// that says it was a correction, so it is not taken for a walk.
//
// A party split up (party-split.ts) is in several places at once, so whoever
// corrects says who is there. All the scene is with, and the scene is there;
// only some of them, or only those elsewhere, and they are, while the scene
// stays where it is.
import { getActiveEncounter } from "@/lib/db/encounters";
import { markSceneStart, setCampaignScene, type Campaign } from "@/lib/db/campaigns";
import { setMarchSetOut, setTravelPace } from "@/lib/db/clock";
import { getDatabase } from "@/lib/db/core";
import { getAwaitingTurn } from "@/lib/db/dm-turns";
import { followParty, getCurrentLocation, getLocation, getLocationByName, insertKnownLocation, markLocationVisited, upsertCurrentLocation, type CampaignLocation } from "@/lib/db/locations";
import { insertCampaignMessage, listRecentMessages } from "@/lib/db/messages";
import { placeArrival } from "@/lib/db/overworld-arrival";
import { settleArrival } from "@/lib/db/overworld-here";
import { getParty, updateParty } from "@/lib/db/party";
import { listSheets } from "@/lib/db/sheets";
import { followSceneAmbience } from "@/lib/dm/ambience-tools";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { correctAway, followersOf, members, planCorrection, settledAway, settlePartyMove, unmakePlaces } from "@/lib/dm/party-split";
import { awayIdsOf, correctionLine, placeAway } from "@/lib/dm/party-split-logic";
import { filePlace } from "@/lib/dm/place-filing";
import { runningDmJob } from "@/lib/dm/queue";
import { standInRealm } from "@/lib/dm/turn-location";
import { leaveRoads } from "@/lib/dm/on-the-road";
import { publishPersisted, publishWithSeq } from "@/lib/events";
import { textKey } from "@/lib/language/text-logic";
import { HOME_REALM } from "@/lib/realms/realm-logic";

// A place on record by its id, or any place by its name, new ones included.
export type CorrectedPlace = { locationId: string } | { name: string };

// `status` is the route's answer; `error` is a line of the English catalog.
export type PlaceCorrection = { ok: true; location: CampaignLocation } | { ok: false; status: 404 | 409; error: string; place?: string };

const no = (status: 404 | 409, error: string, place?: string): PlaceCorrection => ({ ok: false, status, error, ...(place ? { place } : {}) });

// A name or an id, and who is there: everyone the scene is with when left out.
export function correctPartyPlace(campaign: Campaign, wanted: CorrectedPlace, characterIds?: readonly string[]): PlaceCorrection {
  // A turn under way was opened on the old place and may be about to move
  // the party itself: the correction would be written over, or write over it.
  if (runningDmJob(campaign.id)?.kind === "turn" || getAwaitingTurn(campaign.id)?.actor === "ai") {
    return no(409, "The GM is still answering. Correct the place once the turn is done, or stop it first.");
  }
  // The board, the light and who is in reach are all of the place the fight
  // began in.
  if (getActiveEncounter(campaign.id)) {
    return no(409, "The party's place cannot be corrected during a fight. End the fight first.");
  }
  const byId = "locationId" in wanted ? getLocation(wanted.locationId) : null;
  if ("locationId" in wanted && byId?.campaignId !== campaign.id) {
    return no(404, "That place is not in this campaign.");
  }
  const name = byId?.name ?? ("name" in wanted ? wanted.name.trim().slice(0, 80) : "");
  const onRecord = byId ?? getLocationByName(campaign.id, name);
  const from = getCurrentLocation(campaign.id);
  const to = onRecord?.name ?? name;

  // ---- who is there, against where the record has each of them ----
  const party = members(campaign);
  const away = settledAway(campaign, party);
  const gone = awayIdsOf(away);
  const present = party.filter((sheet) => !gone.has(sheet.id)).map((sheet) => sheet.id);
  // Somebody at the table who is no longer of the party (a companion who
  // turned on it keeps a sheet) is in no group: the dialog lists them, since
  // the screen is not told who counts, and is not refused over it.
  const atTable = new Set(listSheets(campaign.id).map((sheet) => sheet.id));
  const named = [...new Set(characterIds ?? present)];
  const who = named.filter((id) => party.some((sheet) => sheet.id === id));
  if (named.some((id) => !atTable.has(id)) || (named.length > 0 && !who.length)) {
    return no(404, "That character is not with this party.");
  }
  const recorded = (id: string) => placeAway(away, id) ?? from?.name ?? "";
  const moved = who.filter((id) => textKey(recorded(id)) !== textKey(to));
  const stays = Boolean(from) && onRecord?.id === from?.id;
  if (!moved.length && (stays || who.length)) {
    return away.length ? no(409, "They are already at {place}.", to) : no(409, "The party is already at {place}.", to);
  }
  // Named unless the whole party is put somewhere together; and where the
  // record had them, when that was one place.
  const everyone = who.length === party.length && !stays;
  const sources = [...new Set((everyone ? present : moved).map(recorded))];
  const names = moved.flatMap((id) => party.find((sheet) => sheet.id === id)?.name ?? []);
  const sayIt = () => tableSays(campaign.id, correctionLine(everyone ? null : names, to, sources.length === 1 ? sources[0] : ""));

  // ---- the scene stays: only some of them are elsewhere than it says ----
  if (!stays && !present.every((id) => who.includes(id))) {
    const location = placeThem(campaign, who, to, onRecord, moved.map(recorded)[0] ?? "");
    publishPersisted(campaign.id, "party_updated", { party: getParty(campaign.id) });
    publishPersisted(campaign.id, "location_updated", { location });
    sayIt();
    settleSlips(campaign, location, onRecord);
    return { ok: true, location };
  }
  const move = planCorrection(campaign, who, to, from?.name ?? "");
  if (stays && from) {
    // Those named were with the scene all along.
    followParty(campaign.id, from.name, move?.outcome.emptied ?? []);
    sayIt();
    if (move) {
      settlePartyMove(campaign, move);
    }
    settleSlips(campaign, from, onRecord);
    return { ok: true, location: from };
  }
  const location = getDatabase().transaction(() => {
    const at = upsertCurrentLocation({ campaignId: campaign.id, name: to, followers: followersOf(move) });
    // A new place is filed by its name alone ("Hollowroot Vault Entrance"
    // under "Hollowroot Vault") and lands near where the record had them.
    const filed = filePlace(campaign.id, { locationId: at.id, isNew: !onRecord, partOf: "", setOutFrom: from?.id ?? null, distance: null, hasBearing: false, kind: at.ambience?.bed || null });
    if (!onRecord) {
      placeArrival(campaign.id, { locationId: at.id, fromId: from?.id ?? null, newIds: [at.id] });
    }
    settleArrival(campaign.id, { fromId: from?.id ?? null, toId: at.id });
    // They stand somewhere, so they are on no march, and nobody has just
    // walked here from the place that was wrong.
    setMarchSetOut(campaign.id, null);
    leaveRoads(campaign);
    setTravelPace(campaign.id, null);
    updateParty(campaign.id, (current) => ({ ...current, came: null }));
    setCampaignScene(campaign.id, at.name);
    // The place's own story began with the reply that told the arrival.
    markSceneStart(campaign.id, listRecentMessages(campaign.id, 60).findLast((message) => message.authorType === "dm")?.seq ?? null);
    return filed.location ?? at;
  })();
  standInRealm(campaign, from?.realmId ?? HOME_REALM, location.realmId);

  publishPersisted(campaign.id, "campaign_updated", { scene: location.name });
  publishPersisted(campaign.id, "location_updated", { location });
  followSceneAmbience(campaign, location.ambience?.bed || null, from?.ambience?.bed || null);
  sayIt();
  if (move && Object.keys(move.outcome.arrived).length) {
    settlePartyMove(campaign, move);
  }
  settleSlips(campaign, location, onRecord);
  return { ok: true, location };
}

// A slip of the correction itself: the wrong area picked, or a name mistyped,
// and put right by the next one before the GM has told anything there. Nobody
// of the party was ever at that place, so a new one goes off the map, and a
// known one is unvisited again: it stayed "visited" for good, which showed the
// table a place the GM keeps hidden and stood as proof for a story step that
// asks the party to get there (story-evidence.ts storyPlaces).
function settleSlips(campaign: Campaign, location: CampaignLocation, before: CampaignLocation | null) {
  const recent = listRecentMessages(campaign.id, 60);
  const told = recent.findLast((message) => message.authorType === "dm")?.seq ?? 0;
  const { away, corrected } = getParty(campaign.id);
  const untold = corrected.filter((place) => place.at > told);
  const left = untold.filter((place) => {
    const now = getLocation(place.id);
    return now && !now.isCurrent && !away.some((group) => textKey(group.place) === textKey(now.name));
  });
  for (const place of left) {
    // One somebody has since written up or drawn a map for is theirs to keep.
    const now = getLocation(place.id);
    const bare = !now?.layoutDescription.trim() && !now?.mapImage && !now?.preparedMapId;
    if (place.made && bare && unmakePlaces(campaign, [place.id]).length) {
      continue;
    }
    const unseen = markLocationVisited(place.id, false);
    if (unseen) {
      // A hidden place's own event reaches no player (table-delivery.ts
      // keptPlaceOf), so their map would list it until a reload: it leaves
      // every map, and the row after it goes to whoever may still see it.
      if (unseen.hidden) {
        publishPersisted(campaign.id, "location_removed", { locationId: place.id });
      }
      publishPersisted(campaign.id, "location_updated", { location: unseen });
    }
  }
  const kept = untold.filter((place) => place.id !== location.id && !left.includes(place));
  const own = untold.find((place) => place.id === location.id) ?? (before?.visited ? null : { id: location.id, made: !before, at: 0 });
  const at = recent.at(-1)?.seq ?? 0;
  updateParty(campaign.id, (current) => ({ ...current, corrected: [...kept, ...(own ? [{ ...own, at }] : [])] }));
}

// Some of the party at a place the scene is not at: the place is on the map,
// and who travels with the party came with the last of them.
function placeThem(campaign: Campaign, who: readonly string[], to: string, onRecord: CampaignLocation | null, from: string): CampaignLocation {
  return getDatabase().transaction(() => {
    const source = from ? getLocationByName(campaign.id, from) : null;
    const setOutFrom = source?.id ?? null;
    // A new place lies in the realm the record had them in, which may not be
    // the scene's: a split can leave some of the party across the sea.
    const at = onRecord ?? insertKnownLocation({ campaignId: campaign.id, name: to, realmId: source?.realmId })!;
    if (!onRecord) {
      filePlace(campaign.id, { locationId: at.id, isNew: true, partOf: "", setOutFrom, distance: null, hasBearing: false, kind: null });
      placeArrival(campaign.id, { locationId: at.id, fromId: setOutFrom, newIds: [at.id] });
    }
    followParty(campaign.id, at.name, correctAway(campaign, who, at.name));
    return markLocationVisited(at.id) ?? at;
  })();
}

function tableSays(campaignId: string, content: string) {
  const seq = tableNoteSeq(campaignId);
  publishWithSeq(campaignId, seq, "message_added", { message: insertCampaignMessage({ campaignId, seq, authorType: "system", glyph: "system-party", content }) });
}
