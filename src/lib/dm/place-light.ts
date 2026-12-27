// The light a character sees by off the battle map, read once for the
// passive gate (check_notice, src/lib/dm/check-tools.ts) and for a rolled
// check (rollExtrasFor, src/lib/dm/forced-save.ts), so the two never
// disagree about whether the party can see: before this, check_notice said
// "darkness: sees nothing" while a request_roll Perception by sight beside it
// rolled as in daylight. On a board the light is the board's, read on the
// character's own square (boardLightFor).
import { getActiveBattleMap, sheetDarkvisionTiles } from "@/lib/battlemap/view";
import { getTokenByRef, listTokens } from "@/lib/db/battle-maps";
import { effectiveAmbient } from "@/lib/battlemap/daylight";
import { hasLineOfSight } from "@/lib/battlemap/los";
import { ambientAt, magicalDarknessAt } from "@/lib/battlemap/scene";
import { carriedDimRadius, chebyshev } from "@/lib/battlemap/types";
import { characterSenses } from "@/lib/dm/attack-light";
import { lightSourcesWithZones, lightsWithZones } from "@/lib/dm/zone-rules";
import { campaignLanguage } from "@/lib/db/campaigns";
import { getClock } from "@/lib/db/clock";
import { getCurrentLocation } from "@/lib/db/locations";
import { getPreparedMap } from "@/lib/db/prepared-maps";
import { skyMomentAt, skyMomentOf } from "@/lib/dm/sun-logic";
import { shedLight } from "@/lib/dm/light-timers";
import { lightSeenBy, offBoardLight, placeKindOf, skyOverPlace, type Light, type PlaceRead, type SkyOver } from "@/lib/dm/notice-logic";
import { burningSource } from "@/lib/dm/carried-light-logic";
import { elsewhereBySheet } from "@/lib/dm/party-split";
import { listSheets } from "@/lib/db/sheets";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// Where the party is, as the light and the weather read it.
function currentPlace(campaignId: string): PlaceRead | null {
  const place = getCurrentLocation(campaignId);
  return place
    ? {
        scene: place.ambience?.bed || null,
        outdoors: place.preparedMapId ? getPreparedMap(campaignId, place.preparedMapId)?.outdoors ?? null : null,
        name: place.name,
        description: place.layoutDescription,
      }
    : null;
}

// Whether the party stands under the open sky: the board's own word, or off
// it the place's. A place nothing settles counts as outdoors, as the weather
// on a Perception check reads it (check-tools.ts).
export function underOpenSky(campaignId: string): boolean {
  const map = getActiveBattleMap(campaignId);
  if (map) {
    return map.outdoors;
  }
  const kind = placeKindOf(currentPlace(campaignId), campaignLanguage(campaignId));
  return kind === "outdoors" || kind === null;
}

// The light of the place off the board: the one the DM names, else the
// current location's by its scene (an unlit cave is dark at noon, a lit inn
// is not dark at midnight), or at an English table by the words of a place
// with no scene, else the sky's by the hour. Null on a board, or where
// neither settles it.
// `hourAt`: the clock's instant whose hour the sky follows (now, unsaid).
export function offBoardAmbient(campaignId: string, named: Light | null = null, hourAt?: number): Light | null {
  if (getActiveBattleMap(campaignId)) {
    return null;
  }
  const clock = getClock(campaignId);
  return offBoardLight({
    sky: skyMomentAt(clock.calendar, hourAt ?? clock.instant),
    named,
    place: currentPlace(campaignId),
    language: campaignLanguage(campaignId),
  });
}

// What stands over the party, for the storyteller's sky line: the board's
// own word, else the place's kind, or under the sea (notice-logic.ts).
export function skyOverParty(campaignId: string): SkyOver | null {
  const map = getActiveBattleMap(campaignId);
  const place = currentPlace(campaignId);
  if (map) {
    return map.outdoors ? "outdoors" : (skyOverPlace(place ? { ...place, outdoors: false } : { scene: null, outdoors: false }, campaignLanguage(campaignId)) ?? "indoors");
  }
  return skyOverPlace(place, campaignLanguage(campaignId));
}

// The living of the party who stand with this character off the board: all
// of them, or on a table that has split up, those of the same group.
function standingWith(campaignId: string, sheet: CharacterSheet): CharacterSheet[] {
  const party = listSheets(campaignId).filter((other) => !other.deathSaves?.dead);
  const elsewhere = elsewhereBySheet(campaignId, party);
  const where = elsewhere.get(sheet.id) ?? "";
  return party.filter((other) => other.id !== sheet.id && (elsewhere.get(other.id) ?? "") === where);
}

// What one character sees by in that light: a lit torch, lantern or Light
// spell of their own (one still in the pack lights nothing) or of anyone
// standing with them, then darkvision on top. Off the board nobody has a
// square, so a party together shares its light: before, a hero saw by their
// own light alone, and a rogue searching beside the barbarian's torch stood
// "in darkness" (arc run 2026-12-26, #18).
export function lightForSheet(ambient: Light, sheet: CharacterSheet, campaignId?: string): Light {
  const lit = shedLight(sheet).radius > 0 || (campaignId ? standingWith(campaignId, sheet).some((other) => shedLight(other).radius > 0) : false);
  return lightSeenBy(ambient, lit, sheetDarkvisionTiles(sheet) > 0);
}

// Who could end the dark this character stands in, and the one call that does
// it, for the refusal of a check by sight: a torch or lantern carried unlit,
// a Light cantrip known. Players light things in a line of their post and the
// storyteller narrates it; the call is what the engine sees. "" when nobody
// here can.
export function lightOffers(campaignId: string, sheet: CharacterSheet): string {
  const here = [sheet, ...standingWith(campaignId, sheet)];
  const offers: string[] = [];
  for (const other of here) {
    const found = burningSource(other.equipment);
    if (found && found.source.minutes > 0 && found.lamp.litAt === undefined) {
      offers.push(`${other.name} carries ${found.lamp.name}, not lit: use_item {"characterId":"${other.id}","item":"${found.lamp.name}"} lights it`);
    }
    const spells = [...(other.spellcasting?.cantrips ?? []), ...(other.spellcasting?.known ?? []), ...(other.spellcasting?.prepared ?? [])];
    if (spells.some((spell) => textKey(spell) === "light")) {
      offers.push(`${other.name} knows Light: use_spell_slot {"characterId":"${other.id}","spell":"Light"} casts it`);
    }
  }
  return offers.length ? ` If the story has a light burning, the engine has none: ${offers.slice(0, 3).join("; ")}. Send that first, and the dark lifts for everyone with them.` : "";
}

// The light on a character's own square of the battle map as they see by
// it (SRD 5.1, Vision and Light): the board's ambient there (a zone's, the
// sky's by the hour outdoors), raised by any lamp or carried light reaching
// the square (bright inside its bright radius, dim out to its dim one), then
// darkvision lifting it a step (darkness to dim, dim to bright) and Devil's
// Sight seeing the dark plainly; magical darkness stays dark but to
// truesight and Devil's Sight. Null with no board or no token. Before, a
// board gave no light at all to a check by sight: a human's Perception in
// an unlit cave rolled as in daylight, and check_notice let them spot what
// lay in the dark.
export function boardLightFor(campaignId: string, sheet: CharacterSheet): Light | null {
  const map = getActiveBattleMap(campaignId);
  const at = map ? getTokenByRef(map.id, sheet.id) : null;
  if (!map || !at) {
    return null;
  }
  const senses = characterSenses(sheet);
  const zones = lightsWithZones(map);
  if (zones.length && magicalDarknessAt(zones, at.x, at.y)) {
    return senses.truesight > 0 || senses.devilsSight > 0 ? "bright" : "dark";
  }
  const clock = getClock(campaignId);
  const base = effectiveAmbient(map.ambient, map.outdoors, skyMomentOf(clock), clock.weather);
  let light: Light = zones.length ? ambientAt(zones, at.x, at.y, base) : base;
  const sources = [
    ...lightSourcesWithZones(map),
    ...listTokens(map.id)
      .filter((token) => token.lightRadius > 0)
      .map((token) => ({ x: token.x, y: token.y, brightRadius: token.lightRadius, dimRadius: carriedDimRadius(token) })),
  ];
  for (const source of sources) {
    const apart = chebyshev(source.x, source.y, at.x, at.y);
    if (light === "bright" || apart > source.dimRadius || (apart > 0 && !hasLineOfSight(map.terrain, map.width, source.x, source.y, at.x, at.y))) {
      continue;
    }
    light = apart <= source.brightRadius ? "bright" : "dim";
  }
  if (light === "dark" && senses.devilsSight > 0) {
    return "bright";
  }
  return senses.darkvision > 0 ? (light === "dark" ? "dim" : "bright") : light;
}

// The light a character's own check by sight is made in: the place's off
// the board, their square's on it.
// `seenIn`: the light on what they look at, where the GM names it apart from
// the light they stand in. SRD 5.1, Vision and Light, puts the blindness of
// darkness on "trying to see something in that area": the area looked into,
// so a lit chamber seen from a dark tunnel is seen, and a dark pit looked
// into from a lit room is not. Their own torch lights what is near them, not
// that far place; darkvision lifts it a step, and Devil's Sight and
// truesight see the dark plainly. Before, the light where they stood decided
// every check, and a human peering from a dark passage into a lit room
// failed by sight with no dice.
export function rollerLight(campaignId: string, sheet: CharacterSheet, seenIn?: Light): Light | null {
  if (seenIn) {
    const senses = characterSenses(sheet);
    return seenIn === "dark" && (senses.devilsSight > 0 || senses.truesight > 0) ? "bright" : lightSeenBy(seenIn, false, senses.darkvision > 0);
  }
  const ambient = offBoardAmbient(campaignId);
  return ambient ? lightForSheet(ambient, sheet, campaignId) : boardLightFor(campaignId, sheet);
}
