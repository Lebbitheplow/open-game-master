// The light a character sees by off the battle map, read once for the
// passive gate (check_notice, src/lib/dm/check-tools.ts) and for a rolled
// check (rollExtrasFor, src/lib/dm/forced-save.ts), so the two never
// disagree about whether the party can see: before this, check_notice said
// "darkness: sees nothing" while a request_roll Perception by sight beside it
// rolled as in daylight. On a board the light is the board's, read on the
// character's own square (boardLightFor).
import { getActiveBattleMap, sheetDarkvisionTiles } from "@/lib/battlemap/view";
import { getTokenByRef } from "@/lib/db/battle-maps";
import { characterSenses } from "@/lib/dm/attack-light";
import { squareLight } from "@/lib/dm/square-light";
import { campaignLanguage } from "@/lib/db/campaigns";
import { getClock } from "@/lib/db/clock";
import { getCurrentLocation } from "@/lib/db/locations";
import { getPreparedMap } from "@/lib/db/prepared-maps";
import { skyMomentAt } from "@/lib/dm/sun-logic";
import { shedLight } from "@/lib/dm/light-timers";
import { lightSeenBy, offBoardLight, placeKindOf, type Light, type PlaceRead } from "@/lib/dm/notice-logic";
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

// Whether the dark is no dark to them: Devil's Sight sees "normally in
// darkness, both magical and nonmagical", and truesight sees "in normal and
// magical darkness" (SRD 5.1).
function seesInDarkness(sheet: CharacterSheet): boolean {
  const senses = characterSenses(sheet);
  return senses.devilsSight > 0 || senses.truesight > 0;
}

// What one character sees by in that light: their own lit torch or lantern
// (one still in the pack lights nothing), then darkvision on top. Darkness
// is no darkness to one who sees in it.
export function lightForSheet(ambient: Light, sheet: CharacterSheet): Light {
  if (ambient === "dark" && seesInDarkness(sheet)) {
    return "bright";
  }
  return lightSeenBy(ambient, shedLight(sheet).radius > 0, sheetDarkvisionTiles(sheet) > 0);
}

// The light on a character's own square of the battle map as they see by
// it (SRD 5.1, Vision and Light): the board's ambient there (a zone's, the
// sky's by the hour outdoors), raised by any lamp or carried light reaching
// the square (bright inside its bright radius, dim out to its dim one), then
// darkvision lifting it a step (darkness to dim, dim to bright) and Devil's
// Sight and truesight seeing the dark plainly; magical darkness stays dark but to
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
  const light = squareLight(map, at);
  if ((light === "dark" || light === "magical_dark") && seesInDarkness(sheet)) {
    return "bright";
  }
  if (light === "magical_dark") {
    return "dark";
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
    return seenIn === "dark" && seesInDarkness(sheet) ? "bright" : lightSeenBy(seenIn, false, senses.darkvision > 0);
  }
  const ambient = offBoardAmbient(campaignId);
  return ambient ? lightForSheet(ambient, sheet) : boardLightFor(campaignId, sheet);
}
