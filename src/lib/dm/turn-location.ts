// The party moved or the place it stands in described: update_location and
// move_party.
import { noteMove, noteWait } from "@/lib/dm/scene-time";
import { getClock, setArrival, setMarchSetOut, setTravelPace } from "@/lib/db/clock";
import { arrivedAt, AWAY_MINUTES, filedAtSetOut, noteArrival, roadAt } from "@/lib/dm/march-place";
import { leaveRoads, movedToRoad, offTheRoad, roadAboard, takeToTheRoad } from "@/lib/dm/on-the-road";
import { arrivesTooSoon } from "@/lib/dm/stopped-journey";
import { minutesBehind, PLAYED_MINUTES } from "@/lib/dm/catch-up";
import { hoursLeftOut, moveAsked } from "@/lib/dm/ways";
import { distanceOf } from "@/lib/dm/ways-logic";
import { describeDuration } from "@/lib/dm/calendar";
import { HOME_REALM } from "@/lib/realms/realm-logic";
import { discoverRealm, getRealmByName } from "@/lib/db/realms";
import { arrivalAllows, crossingNeeded } from "@/lib/dm/realm-travel";
import { climateOfRealm } from "@/lib/realms/realm-here";
import { refreshSky } from "@/lib/dm/sky";
import { carryDroppedItems } from "@/lib/db/dropped-items";
import { markSceneStart, setCampaignScene, type Campaign } from "@/lib/db/campaigns";
import { heldNarrationSeq } from "@/lib/dm/narration-slot";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { imageProducerReady } from "@/lib/image-generate";
import { badArguments, type ToolResult } from "@/lib/dm/tool-errors";
import { errandMove, followersOf, isUnnamedPlace, noteWalk, planPartyMove, settlePartyMove } from "@/lib/dm/party-split";
import { shopsFollowMove } from "@/lib/dm/shop-place";
import { ridingAboard } from "@/lib/dm/march-state";
import { enqueueLocationMap } from "@/lib/dm/maps";
import {
  getCurrentLocation,
  getLocation,
  getLocationByName,
  setLocationLinks,
  updateCurrentLocationDetails,
  upsertCurrentLocation,
  withNewNames,
} from "@/lib/db/locations";
import { placeArrival } from "@/lib/db/overworld-arrival";
import { settleArrival } from "@/lib/db/overworld-here";
import { filePlace } from "@/lib/dm/place-filing";
import { normalizeDirection, normalizeDistance, type PlaceDirection } from "@/lib/overworld/places";
import { sceneHoldsSettlement, villageTerrainOf } from "@/lib/overworld/settlement";
import { hearNewsOnArrival } from "@/lib/world/news";
import { textKey } from "@/lib/language/text-logic";
import { sceneIds } from "@/lib/ambience/catalog";
import { followSceneAmbience } from "@/lib/dm/ambience-tools";
import { placeIsWritten, populateSettlement } from "@/lib/dm/settlement";

// The party stands in another realm than it did: whatever let it cross is
// spent, the realm is the table's to know, and a land under another climate
// has its own weather at once (issue 1352). Nothing within one realm.
export function standInRealm(campaign: Campaign, from: string, to: string) {
  if (from === to) {
    return;
  }
  setArrival(campaign.id, null);
  if (discoverRealm(campaign.id, to)) {
    publishEphemeral(campaign.id, "realms_updated", { at: Date.now() });
  }
  if (climateOfRealm(campaign, from) !== climateOfRealm(campaign, to)) {
    refreshSky(campaign.id, { fresh: true });
  }
}

// move_party / update_location: record the structured area state, keep the
// campaign scene in sync, and kick off a map render when vision allows.
// Exported for the adjudication façade (src/lib/dm/invoke.ts).
//
// picturesAvailable is the caller's answer to imagesAvailable(), asked before
// the call because this bookkeeping stays synchronous. A server whose setup
// said "no pictures" still has ComfyUI as its fallback backend, so without it
// every new area queued a map that could only fail, in front of the table.
export function handleLocationCall(
  campaign: Campaign,
  toolName: string,
  rawArguments: string,
  picturesAvailable: boolean,
  // A person at the console naming who goes (invoke-dispatch, not the AI):
  // their pick stands even on the table's first move.
  byPerson = false,
): ToolResult {
  let args: {
    name?: unknown;
    layoutDescription?: unknown;
    connections?: unknown;
    visionClear?: unknown;
    scene?: unknown;
    partOf?: unknown;
    direction?: unknown;
    distance?: unknown;
    characterIds?: unknown;
    aboard?: unknown;
  };
  try {
    args = JSON.parse(rawArguments || "{}");
  } catch (error) {
    return badArguments("Invalid arguments.", error, rawArguments);
  }
  // Where the place sits in the region (issue 548): the bigger place it is
  // part of, and for a new place reached by travel, which way and how far it
  // lies from where the party set out. A direction or distance off the list
  // is no hint at all rather than a refusal: the arrival is the part that
  // matters.
  let partOf = typeof args.partOf === "string" ? args.partOf.trim().slice(0, 80) : "";
  const direction = normalizeDirection(args.direction);
  const distance = normalizeDistance(args.distance);
  // A kind of place off the sound list is no sound rather than a refusal,
  // for the same reason: a refused move_party left a table's narration in a
  // village the map never reached. The note names the list for next time.
  const beds = sceneIds();
  const sceneOffList = args.scene !== undefined && !beds.includes(String(args.scene));
  const scene = args.scene === undefined || sceneOffList ? undefined : String(args.scene);
  const sceneNote = sceneOffList
    ? ` The scene "${String(args.scene)}" is not one of the sounds, so the sound was left as it was; the sounds are: ${beds.join(", ")}.`
    : "";
  const layoutDescription =
    typeof args.layoutDescription === "string" ? args.layoutDescription : undefined;
  const connections = Array.isArray(args.connections)
    ? args.connections.map(String).slice(0, 12)
    : undefined;
  const visionClear = args.visionClear === true;
  // A camp two days down the road is not the place they set out from
  // (march-place.ts). A person at the console knows where the party is.
  const misfiled = byPerson ? null : filedAtSetOut(campaign.id, { tool: toolName, name: typeof args.name === "string" ? args.name.trim() : "", layout: layoutDescription ?? "" });
  if (misfiled) {
    return misfiled;
  }

  let location;
  let previousLayout = "";
  let movedToNewLocation = false;
  // A return that left out the layout, as the location rule asks, to a place
  // that has one on record: the model is told how the place was left, since
  // away from it GAME STATE shows only the current place's layout and its
  // narration of the return would otherwise invent the room anew. (A place
  // known only as somebody's route has a row but no layout yet.)
  let returnedTo = false;
  // What the world simulation just wrote here, so the model narrates it
  // rather than asking generate_settlement for a place already peopled.
  let peopled: string | null = null;
  // What the party heard walking in (src/lib/world/news.ts), told once here.
  let heardNews: string[] = [];
  let seenHere: string[] = [];
  // The places this call made, and the one the party set out from, for
  // where a new place lands on the region map.
  const madeIds: string[] = [];
  let setOutFrom: string | null = null;
  // The sound of the place the party walked out of, so it does not follow
  // them to a place with no kind of its own (#929).
  let leftBed: string | null = null;
  let split = "";
  // Why a move of some of the party took everyone (same-site.ts).
  let oneScene = "";
  // The scene left one group of a split party for another (issue 951):
  // nobody walked from the last place to this one.
  let cutTo = false;
  // Things lying aboard what the party travels on, carried along.
  let carried = 0;
  // Hours the way took before and no travel has passed (ways.ts).
  let untold: { minutes: number; name: string } | null = null;
  // Hours those who join the scene had to come (catch-up.ts).
  let behind = 0;
  // And the minutes this move takes for it, over a way gone before.
  let takes = 0;
  // The way the party came, for where a new place lands on the region map.
  let way: { direction: PlaceDirection | null; minutes: number } | null = null;
  // Whether the whole party walked in, and from where: peopling a new place
  // and hearing its news wait until the place is filed and has its kind.
  let wholeParty = false;
  let previousId: string | null = null;
  if (toolName === "move_party") {
    const name = typeof args.name === "string" ? args.name.trim() : "";
    if (!name) {
      return { error: "move_party needs a location name.", retry: true };
    }
    // Those who set out this turn and are on the way still (on-the-road.ts).
    const taken = byPerson ? null : movedToRoad(campaign, name, args.characterIds);
    if (taken) {
      return { ok: true, location: taken.name, note: "Recorded: they are on the way. Continue the scene." };
    }
    const stoodAt = getCurrentLocation(campaign.id);
    let previous = stoodAt;
    const onRecord = getLocationByName(campaign.id, name);
    // Nothing is part of a road, and no town of the coach they came in: taken
    // for an errand beside it, the arrival moved nobody.
    const under = stoodAt ? roadAt(campaign.id, stoodAt.id) : null;
    const leavesRoad = Boolean(under) && !byPerson && args.aboard !== true && (!under?.named || (scene !== undefined && sceneHoldsSettlement(scene)));
    if (leavesRoad && textKey(partOf) === textKey(stoodAt?.name ?? "")) {
      partOf = "";
    }
    const who = leavesRoad ? offTheRoad(campaign, args.characterIds) : args.characterIds;
    // Who goes, read against who is where (src/lib/dm/party-split.ts), before
    // the place changes. A party that has not set out yet has not split: the
    // model's first move_party of a table names nobody left behind, whatever
    // it lists. (Until 2026-11-14 a table with no place was offered the tool
    // without the field; it is one tool now, see dmTurnTools.) A person who
    // picked "Who goes" meant it, so theirs splits the party wherever it
    // stands.
    //
    // An errand in the same town, a room of the same house, a doorway: nobody
    // parts over it (same-site.ts). The scene stays and holds both, or goes
    // with everyone.
    // Nor is it an errand once some of them have been hours on the road.
    const errand = stoodAt && !byPerson && !leavesRoad && getClock(campaign.id).setOut?.placeId !== stoodAt.id ? errandMove(campaign, who, { name: onRecord?.name ?? name, partOf, distance, scene }, stoodAt.name) : null;
    if (errand && !errand.goes) {
      return { ok: true, location: stoodAt?.name ?? name, note: `Recorded. ${errand.note}` };
    }
    oneScene = errand?.note ?? "";
    const plan = () => (previous || byPerson ? planPartyMove(campaign, errand?.all ?? who, name, previous?.name ?? "", byPerson) : null);
    let move = plan();
    // The scene leaves those who are on the way for the friends at the inn:
    // they stay on the road, not at the place they set out from. Where the
    // move names only some of those this turn's travel took, the rest never
    // left: "the coach rolls out, and Bram stays" came as a travel of no names
    // and an arrival of two.
    const march = getClock(campaign.id).setOut;
    if (previous && march && ((move && !move.outcome.followed) || (march.ids && onRecord?.id === previous.id)) && takeToTheRoad(campaign)) {
      previous = getCurrentLocation(campaign.id);
      move = plan();
    }
    const road = previous ? roadAt(campaign.id, previous.id) : null;
    cutTo = Boolean(move) && !move?.outcome.followed;
    // Another realm is reached by a crossing, never by a step (issue 1352):
    // a place across the sea or on another plane needs the arrival a
    // finished voyage or a travel spell grants (src/lib/dm/realm-travel.ts),
    // and the far end of a crossing still under way is not there yet. A
    // scene cutting to the rest of a split party crosses nothing, and a
    // person at the console is the table's own authority on where it goes.
    const here = previous?.realmId ?? HOME_REALM;
    const credit = getClock(campaign.id).arrival;
    // Where a move goes: a place on record lies in its own realm. A new place
    // lies in the party's realm, unless the call names another realm for it:
    // the realm's own name as the place, or a partOf that is a place or a
    // realm across the water. A live table on the 20B model landed with
    // move_party "Isle of Vey" (partOf "Isle of Vey") when the GM had made
    // the Isle a realm, and a new place of that name was made at home, so
    // the step crossed the sea for free.
    const namedRealm = onRecord ? null : getRealmByName(campaign.id, name);
    const parentRealm = onRecord || !partOf ? undefined : (getLocationByName(campaign.id, partOf)?.realmId ?? getRealmByName(campaign.id, partOf)?.id);
    const intoRealm = onRecord?.realmId ?? (namedRealm && namedRealm.id !== here ? namedRealm.id : parentRealm !== undefined && parentRealm !== here ? parentRealm : here);
    if (!byPerson && previous && !cutTo && intoRealm !== here && !arrivalAllows(campaign.id, intoRealm, onRecord?.name ?? name)) {
      return { error: crossingNeeded(campaign.id, onRecord?.name ?? name, intoRealm), refused: "rules" };
    }
    // Hours that have not passed (stopped-journey.ts, ways.ts): asked once,
    // before anything is recorded. Not of a cut to the others, of a spell that
    // carries them, or of a person at the console, who is told of it instead.
    const offTheClock = previous?.id !== onRecord?.id && !cutTo && intoRealm === here && !getClock(campaign.id).passage && args.aboard !== true;
    if (previous && offTheClock) {
      // A distance the call names is the storyteller's own word on the way.
      untold = distance || (byPerson && !onRecord) ? null : hoursLeftOut(campaign.id, previous.id, onRecord ? { id: onRecord.id, text: "" } : { text: `${name} ${partOf} ${layoutDescription ?? ""}` });
      const tooSoon = byPerson ? null : arrivesTooSoon(campaign.id, onRecord?.name ?? name) ?? (onRecord ? moveAsked(campaign.id, previous.id, onRecord, untold) : null);
      if (tooSoon) {
        return tooSoon;
      }
      if (onRecord && !byPerson && untold) {
        takes = untold.minutes;
        untold = null;
      }
    }
    // Those who come from hours away are not here yet (catch-up.ts). A split
    // taken back as a mistake is no journey.
    const joining = previous && move && !byPerson && !cutTo && !move.undo ? Object.keys(move.outcome.arrived) : [];
    behind = joining.length && previous ? minutesBehind(campaign.id, previous.id, joining) : 0;
    if (behind > PLAYED_MINUTES) {
      return {
        error: `They are ${Number.isFinite(behind) ? `about ${describeDuration(behind)} away by the way the party went` : "in another land, a crossing away"}, so they cannot be here yet. Nothing was recorded. Let that time pass first (travel or pass_time), or go to where they are with move_party and play their journey.`,
        retry: true,
      };
    }
    // A new place made in another realm lies there: one a crossing or a
    // spell let the party into by name, or where a spell that lands "in or
    // near" a place (Plane Shift with no circle) lets the GM say where.
    const landsIn = onRecord ? undefined : intoRealm !== here ? intoRealm : credit && !credit.place && credit.realm !== here ? credit.realm : undefined;
    location = upsertCurrentLocation({
      campaignId: campaign.id,
      name,
      layoutDescription,
      connections,
      // Some of the party going on: whoever travels with it stays put.
      followers: followersOf(move),
      ...(landsIn !== undefined ? { realmId: landsIn } : {}),
    });
    // The crossing is spent the moment the party stands in its realm; the
    // realm is the table's to know from now on.
    standInRealm(campaign, here, location.realmId);
    if (!onRecord) {
      madeIds.push(location.id);
    }
    // A group that came from elsewhere set out from where it was.
    const cameFrom = cutTo && move?.outcome.origin ? getLocationByName(campaign.id, move.outcome.origin) : null;
    const leftId = cutTo ? (cameFrom?.id ?? null) : (previous?.id ?? null);
    // A road is where nobody set out from: the way began at its start.
    setOutFrom = (leftId && roadAt(campaign.id, leftId)?.from) || leftId;
    movedToNewLocation = !previous || previous.id !== location.id;
    // Aboard a raft, a boat or a cart, what lies on its deck comes along: the
    // model says so, or the last leg was ridden aboard (travel's aboard) and
    // no time has passed since. Not on a split: who took the boat is unsaid.
    if (movedToNewLocation && previous && !cutTo && !move?.outcome.stayed.length && (args.aboard === true || ridingAboard(getClock(campaign.id)))) {
      carried = carryDroppedItems(campaign.id, previous.name, location.name);
    }
    // Arriving where the march was going ends it, as a rest or pass_time
    // does (play-test 2026-12-19: stealth at the goblin camp was refused as
    // stealth on a normal-pace march, and two turns stalled). The next
    // travel sets a pace again. Not a cut to the others of a split party,
    // and not a move aboard a vessel still under way.
    if (movedToNewLocation && previous && !cutTo && args.aboard !== true && getClock(campaign.id).travelPace) {
      setTravelPace(campaign.id, null);
    }
    leftBed = movedToNewLocation ? previous?.ambience?.bed || null : null;
    returnedTo =
      movedToNewLocation &&
      onRecord?.id === location.id &&
      onRecord.layoutDescription.trim() !== "" &&
      !layoutDescription?.trim();
    // Only a place the whole party walks into is an arrival: where some of
    // them slip off to while the others stay (the mill's office, a warehouse
    // down the quay) is a spot in the scene, and nor is the scene cutting
    // between two groups one. A live table's rogue went through the office
    // door, the server recorded the parting itself, and "Office" was written
    // up as a village of a hundred roofs with six people and two shops; so
    // was the stand-in place it left the others at (2026-12-12).
    wholeParty = !move || (!move.outcome.split && !move.outcome.wasSplit);
    previousId = road?.from ?? previous?.id ?? null;
    // Keep the old area linked to the new one so routes stay consistent. A
    // cut is no route: the two groups may be a day's ride apart.
    const wayStart = road ? getLocation(road.from) : previous;
    if (previous && previous.id !== location.id && !cutTo && wayStart && wayStart.id !== location.id) {
      const merged = withNewNames(location.connections, [wayStart.name]);
      if (merged.length !== location.connections.length) {
        location =
          updateCurrentLocationDetails(campaign.id, { connections: merged }) ?? location;
      }
    }
    setCampaignScene(campaign.id, location.name);
    // A new place's narration is what an improvised action may use there
    // (improvise.ts); this turn's narration, wherever it sits, is its first.
    if (movedToNewLocation) {
      markSceneStart(campaign.id, heldNarrationSeq(campaign.id));
    }
    // The scene line under the title reads the campaign's scene, which only
    // the opening ever told the table; it named the first place for the
    // whole campaign.
    publishPersisted(campaign.id, "campaign_updated", { scene: location.name });
    // Who is where now is kept, the table is told, and a companion holding a
    // plan to slip away may take the moment (issue 563).
    split = move ? settlePartyMove(campaign, { ...move, to: location.name }, onRecord ? null : location.id) : "";
    if (movedToNewLocation && previous && !cutTo) {
      noteWalk(campaign.id, previous.name);
      // The walk takes its time (scene-time.ts): not a step below decks of a
      // vessel under way, whose hours are the journey's.
      const walked = args.aboard !== true ? noteMove(campaign, { from: previous, to: location, partOf, distance, byPerson, known: takes }) : 0;
      if (previous.realmId === location.realmId) {
        if (road && args.aboard === true && !move?.outcome.stayed.length) {
          way = roadAboard(campaign, previous.id, location);
        } else if (!move?.outcome.stayed.length || road || march?.placeId === previous.id || walked >= AWAY_MINUTES) {
          way = arrivedAt(campaign.id, previous.id, location.id, direction, walked);
        } else {
          noteArrival(campaign.id, previous.id, location.id);
        }
      }
    }
    noteWait(campaign, behind);
    if (movedToNewLocation && getClock(campaign.id).setOut) {
      setMarchSetOut(campaign.id, null);
    }
    leaveRoads(campaign);
  } else {
    previousLayout = getCurrentLocation(campaign.id)?.layoutDescription ?? "";
    location = updateCurrentLocationDetails(campaign.id, { layoutDescription, connections });
    if (!location) {
      return { error: "No current location; call move_party first.", retry: true };
    }
  }

  // A part of a bigger place folds into it on the region map
  // (src/lib/dm/place-filing.ts). A bigger place named for the first time is
  // made here and announced like any place, and a partOf that cannot apply
  // is reported without undoing the move.
  const filed = filePlace(campaign.id, {
    locationId: location.id,
    isNew: madeIds.includes(location.id),
    partOf,
    setOutFrom,
    distance,
    hasBearing: Boolean(direction || distance),
    kind: scene ?? (location.ambience?.bed || null),
  });
  location = filed.location ?? location;
  const filedNote = filed.note;
  if (filed.parentMade) {
    madeIds.push(filed.parentMade.id);
    publishPersisted(campaign.id, "location_updated", { location: filed.parentMade });
  }
  if (madeIds.length) {
    placeArrival(campaign.id, { locationId: location.id, fromId: setOutFrom, newIds: madeIds, direction: direction ?? way?.direction ?? null, distance: distance ?? (way?.direction && way.minutes ? distanceOf(way.minutes) : null) });
  }
  // After the place has its spot. A scene cut to the rest of a split party
  // walked nobody over a border, and a step below decks leaves the ship where
  // the GM put it.
  const arrived = movedToNewLocation && !cutTo && args.aboard !== true;
  // Once the place is filed, which says what town it is in.
  if (arrived && !byPerson && setOutFrom) {
    shopsFollowMove(campaign, setOutFrom, location);
  }
  const borderNote = arrived ? settleArrival(campaign.id, { fromId: setOutFrom, toId: location.id }) : "";

  // The kind of place is its sound: stored as the place's bed, so the
  // battle map and the stand-in picture read the same value.
  if (scene !== undefined) {
    const ambience = { bed: scene, music: location.ambience?.music ?? "" };
    setLocationLinks(location.id, { ambience });
    location = { ...location, ambience };
  }

  // Peopling and news come last: both read which bigger place this one is
  // part of and what kind of place it is, and both were read before either
  // was stored. A new room was then a place of its own that "may be a town":
  // nine rooms under a lake each heard the fishing fleet's news (run of
  // 2026-12-26).
  if (toolName === "move_party" && movedToNewLocation && wholeParty) {
    // Somewhere unwritten, with the world simulation on, gets its people
    // before the model narrates it (docs/vtt-parity-implementation-plan.md
    // 12.1). Anywhere already peopled is left as it was, and so is a place
    // whose kind holds no settlement: a dungeon, a forest, the open sea
    // (src/lib/overworld/settlement.ts UNSETTLED_SCENES).
    const kind = location.ambience?.bed;
    if (!isUnnamedPlace(location.name) && campaign.gameSettings.worldSimulation && !location.layoutDescription.trim() && !placeIsWritten(campaign, location)) {
      if (sceneHoldsSettlement(kind)) {
        const outcome = populateSettlement(campaign, location, {});
        if (!("error" in outcome)) {
          peopled = `The server peopled ${outcome.place.name}: ${outcome.npcs} people and ${outcome.shops} shops, now in GAME STATE; generate_settlement is not needed.`;
        }
        location = getCurrentLocation(campaign.id) ?? location;
      } else {
        // A coast or a riverbank is wild until someone says a village stands
        // on it: the one call that peoples it is named, with its terrain.
        const terrain = villageTerrainOf(kind);
        peopled = terrain ? `Nobody lives at ${location.name} by the server's record: it is ${kind} country. If a village or a town stands here, call generate_settlement (terrain "${terrain}") before you narrate its people.` : null;
      }
    }
    // The whole party walking in sees what has happened to the place, and
    // where people come and go, hears the news (src/lib/world/news.ts). The
    // table reads it in its own line; the storyteller gets it below.
    if (!cutTo) {
      ({ news: heardNews, seen: seenHere } = hearNewsOnArrival(campaign, location, previousId));
    }
  }

  publishPersisted(campaign.id, "location_updated", { location });

  // The place is what the room should be hearing, so a DM who never touches
  // the sound controls still gets a cave that sounds like one; a held layer
  // and a table with scene following switched off are both left alone
  // inside the helper.
  followSceneAmbience(campaign, location.ambience?.bed || null, leftBed);

  // Render when the area has no map yet, or when an update materially
  // changed the recorded layout.
  const layoutRevised =
    toolName === "update_location" && location.layoutDescription !== previousLayout;
  const mapEnqueued =
    visionClear &&
    campaign.gameSettings.mapsEnabled &&
    picturesAvailable &&
    imageProducerReady(campaign.settings) &&
    (!location.mapImage || layoutRevised);
  if (mapEnqueued) {
    void enqueueLocationMap(campaign, location.id);
  }

  const recorded = location.layoutDescription.trim();
  return {
    ok: true,
    location: location.name,
    note:
      (returnedTo && recorded
        ? `Recorded. ${cutTo ? "The scene is" : "The party is back"} at ${location.name}, as it was left: ${recorded} Continue the scene.`
        : peopled
          ? `Recorded. ${peopled} Continue the scene.`
          : "Recorded. Continue the scene.") +
      filedNote +
      borderNote +
      (carried ? ` ${carried} thing(s) lying aboard came along and lie here now.` : "") +
      (split ? ` ${split}` : "") +
      (oneScene ? ` ${oneScene}` : "") +
      (takes ? ` The way here takes about ${describeDuration(takes)}, as it did before: the clock moves on by it as this reply ends, so tell the hours too.` : "") +
      (behind ? ` Whoever joins them had about ${describeDuration(behind)} to come: the clock moves on by it as this reply ends, so tell the hours too.` : "") +
      (untold ? ` ${untold.name} was about ${describeDuration(untold.minutes)} from where they were, and the clock has not moved for it: if this is there, ${byPerson ? "move the clock for the way" : "call travel for the way before you tell of it"}.` : "") +
      (seenHere.length ? ` What has become of this place since they knew it, for them to see: ${seenHere.join(" ")}` : "") +
      (heardNews.length ? ` Word the party hears here (the table has read it; let the people of the place speak of it, without reading it out again): ${heardNews.join(" ")}` : "") +
      sceneNote,
    // Consumed by advance() as the chapter-break and inline-map signals,
    // then stripped before the result reaches the model.
    ...(movedToNewLocation
      ? {
          movedToNewLocation: true,
          _locationId: location.id,
          _mapAvailable: mapEnqueued || Boolean(location.mapImage),
        }
      : {}),
  };
}
