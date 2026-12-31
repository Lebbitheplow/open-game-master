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
import { getActiveEncounter } from "@/lib/db/encounters";
import { markSceneStart, setCampaignScene, type Campaign } from "@/lib/db/campaigns";
import { setMarchSetOut, setTravelPace } from "@/lib/db/clock";
import { getDatabase } from "@/lib/db/core";
import { getAwaitingTurn } from "@/lib/db/dm-turns";
import { getCurrentLocation, getLocation, getLocationByName, upsertCurrentLocation, type CampaignLocation } from "@/lib/db/locations";
import { insertCampaignMessage, listRecentMessages } from "@/lib/db/messages";
import { placeArrival } from "@/lib/db/overworld-arrival";
import { settleArrival } from "@/lib/db/overworld-here";
import { updateParty } from "@/lib/db/party";
import { followSceneAmbience } from "@/lib/dm/ambience-tools";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { followersOf, planPartyMove, settlePartyMove } from "@/lib/dm/party-split";
import { filePlace } from "@/lib/dm/place-filing";
import { runningDmJob } from "@/lib/dm/queue";
import { standInRealm } from "@/lib/dm/turn-location";
import { publishPersisted, publishWithSeq } from "@/lib/events";
import { HOME_REALM } from "@/lib/realms/realm-logic";

// A place on record by its id, or any place by its name, new ones included.
export type CorrectedPlace = { locationId: string } | { name: string };

// `status` is the route's answer; `error` is a line of the English catalog.
export type PlaceCorrection = { ok: true; location: CampaignLocation } | { ok: false; status: 404 | 409; error: string; place?: string };

const no = (status: 404 | 409, error: string, place?: string): PlaceCorrection => ({ ok: false, status, error, ...(place ? { place } : {}) });

export function correctPartyPlace(campaign: Campaign, wanted: CorrectedPlace): PlaceCorrection {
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
  if (from && onRecord?.id === from.id) {
    return no(409, "The party is already at {place}.", from.name);
  }

  // Whoever is waiting at this very place is with the party again; nobody
  // else moves who is elsewhere.
  const to = onRecord?.name ?? name;
  const move = planPartyMove(campaign, undefined, to, from?.name ?? "", true);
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
  const seq = tableNoteSeq(campaign.id);
  const content = from ? `Correction: the party is at ${location.name}, not at ${from.name}.` : `Correction: the party is at ${location.name}.`;
  publishWithSeq(campaign.id, seq, "message_added", { message: insertCampaignMessage({ campaignId: campaign.id, seq, authorType: "system", glyph: "system-party", content }) });
  if (move && Object.keys(move.outcome.arrived).length) {
    settlePartyMove(campaign, move);
  }
  return { ok: true, location };
}
