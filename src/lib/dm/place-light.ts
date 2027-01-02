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
import { boardAmbient, squareLight } from "@/lib/dm/square-light";
import { campaignLanguage } from "@/lib/db/campaigns";
import { getClock } from "@/lib/db/clock";
import { turnClockMinutes } from "@/lib/db/clock-moves";
import { toldInstant } from "@/lib/dm/calendar";
import { currentTurnId } from "@/lib/dm/job-control";
import { getCurrentLocation } from "@/lib/db/locations";
import { getPreparedMap } from "@/lib/db/prepared-maps";
import { skyMomentAt } from "@/lib/dm/sun-logic";
import { shedLight } from "@/lib/dm/light-timers";
import { darkTold, lightSeenBy, lightTold, offBoardLight, placeKindOf, skyOverPlace, type DarkSight, type Light, type PlaceKind, type PlaceRead, type SkyOver } from "@/lib/dm/notice-logic";
import { arrivedThisTurn } from "@/lib/dm/march-place";
import { lightJustPosted, magicLightAmong } from "@/lib/dm/posted-light";
import { burningSource } from "@/lib/dm/carried-light-logic";
import { elsewhereBySheet } from "@/lib/dm/party-split";
import { listRecentMessages } from "@/lib/db/messages";
import { listSheets } from "@/lib/db/sheets";
import { isNarration } from "@/lib/dm/ooc-question";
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

// Whether the party is under the sky, a roof or the ground, off the board;
// null where nothing on record settles it.
export function placeKindHere(campaignId: string): PlaceKind | null {
  return placeKindOf(currentPlace(campaignId), campaignLanguage(campaignId));
}

// Whether the party stands under the open sky: the board's own word, or off
// it the place's. A place nothing settles counts as outdoors, as the weather
// on a Perception check reads it (check-tools.ts).
export function underOpenSky(campaignId: string): boolean {
  const map = getActiveBattleMap(campaignId);
  if (map) {
    return map.outdoors;
  }
  const kind = placeKindHere(campaignId);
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
  const place = currentPlace(campaignId);
  const language = campaignLanguage(campaignId);
  const lightAt = (instant: number) => offBoardLight({ sky: skyMomentAt(clock.calendar, instant), named, place, language });
  // The dark the last passage told, until a post lights something, the party
  // stands elsewhere or the hours have gone by. Under a bright sky no lamp
  // that goes out makes it dark.
  if (!named && hourAt === undefined && darkTold(lastPassage(campaignId), language) && !lightJustPosted(campaignId) && !arrivedThisTurn(campaignId) && !hoursPassedNow(campaignId)) {
    return placeKindOf(place, language) === "outdoors" && lightAt(clock.instant) === "bright" ? "bright" : "dark";
  }
  const march = named || hourAt !== undefined ? [] : hoursJustMarched(campaignId, clock);
  return march.length ? commonest(march.map(lightAt)) : lightAt(hourAt ?? clock.instant);
}

// The kind of place the party is in and its light at this hour, board or no
// board: what a fight about to be laid out there opens in (fight-light.ts).
// `scene`: other ground than the place's own, when it is of another kind; a
// room the story moved to has nothing of the street's own words.
export function placeLight(campaignId: string, scene?: string): { kind: PlaceKind | null; light: Light | null } {
  const language = campaignLanguage(campaignId);
  const here = currentPlace(campaignId);
  const own = placeKindOf(here, language);
  const other: PlaceRead | null = scene ? { scene } : null;
  const place = other && placeKindOf(other, language) !== own ? other : here;
  const clock = getClock(campaignId);
  return { kind: placeKindOf(place, language), light: offBoardLight({ sky: skyMomentAt(clock.calendar, clock.instant), place, language }) };
}

// Who sees and who is blind where nothing is lit, off a board: null while
// there is light. The storyteller is told as it writes (prompt.ts): it
// described a hall to a player whose check to look round it then failed for
// the dark (player report, 2026-12-31). Not while the last passage itself has
// a light burning there, or a hero holds one: the story and its storyteller
// read one light, and it is the one the table was just told.
export function sightInTheDark(campaignId: string): DarkSight | null {
  if (offBoardAmbient(campaignId) !== "dark" || lightTold(lastPassage(campaignId), campaignLanguage(campaignId))) {
    return null;
  }
  // Those in the scene: whoever is elsewhere stands in another light.
  const party = listSheets(campaignId);
  const elsewhere = elsewhereBySheet(campaignId, party);
  const here = party.filter((sheet) => !sheet.deathSaves?.dead && sheet.currentHp > 0 && !elsewhere.has(sheet.id));
  if (here.some((sheet) => shedLight(sheet).radius > 0) || magicLightAmong(campaignId, here.map((sheet) => sheet.id))) {
    return null;
  }
  const sight: DarkSight = { blind: [], darkvision: [], clear: [] };
  for (const sheet of here) {
    const light = lightForSheet("dark", sheet, campaignId);
    if (light === "bright") {
      sight.clear.push(sheet.name);
    } else if (light === "dim") {
      sight.darkvision.push({ name: sheet.name, feet: sheetDarkvisionTiles(sheet) * 5 });
    } else {
      sight.blind.push(sheet.name);
    }
  }
  return sight;
}

function hoursPassedNow(campaignId: string): boolean {
  const turnId = currentTurnId();
  return Boolean(turnId) && turnClockMinutes(campaignId, turnId ?? "") >= 60;
}

function lastPassage(campaignId: string): string {
  return listRecentMessages(campaignId, 30).findLast(isNarration)?.content ?? "";
}

// The hours of the march this very turn made, while the party is still on it:
// what a scout looks for "as we walk" is looked for along the way. The clock
// stands at the march's end, and eight hours that began before noon failed
// their lookout for the dark they ended in (full arc run 2026-12-28, #52).
// The next turn is played where the march ended, in the light there.
function hoursJustMarched(campaignId: string, clock: ReturnType<typeof getClock>): number[] {
  const turnId = currentTurnId();
  const leg = clock.travelPace ? clock.marched?.at(-1) : undefined;
  if (!turnId || !leg || leg.end !== toldInstant(clock)) {
    return [];
  }
  const minutes = Math.min(leg.minutes, turnClockMinutes(campaignId, turnId));
  return Array.from({ length: Math.floor(minutes / 60) }, (_, hour) => leg.end - minutes + hour * 60 + 30);
}

function commonest(lights: Array<Light | null>): Light | null {
  const count = (light: Light | null) => lights.filter((entry) => entry === light).length;
  return lights.reduce((best, light) => (count(light) > count(best) ? light : best), lights[0]);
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

// And the light there, the board's or the place's.
export function lightOverParty(campaignId: string): Light | null {
  const map = getActiveBattleMap(campaignId);
  return map ? boardAmbient(map) : offBoardAmbient(campaignId);
}

// The living of the party who stand with this character off the board: all
// of them, or on a table that has split up, those of the same group.
function standingWith(campaignId: string, sheet: CharacterSheet): CharacterSheet[] {
  const party = listSheets(campaignId).filter((other) => !other.deathSaves?.dead);
  const elsewhere = elsewhereBySheet(campaignId, party);
  const where = elsewhere.get(sheet.id) ?? "";
  return party.filter((other) => other.id !== sheet.id && (elsewhere.get(other.id) ?? "") === where);
}

// Whether the dark is no dark to them: Devil's Sight sees "normally in
// darkness, both magical and nonmagical", and truesight sees "in normal and
// magical darkness" (SRD 5.1).
function seesInDarkness(sheet: CharacterSheet): boolean {
  const senses = characterSenses(sheet);
  return senses.devilsSight > 0 || senses.truesight > 0;
}

// What one character sees by in that light: a lit torch, lantern or Light
// spell of their own (one still in the pack lights nothing) or of anyone
// standing with them, then darkvision on top. Off the board nobody has a
// square, so a party together shares its light: before, a hero saw by their
// own light alone, and a rogue searching beside the barbarian's torch stood
// "in darkness" (arc run 2026-12-26, #18). Darkness is no darkness to one
// who sees in it.
export function lightForSheet(ambient: Light, sheet: CharacterSheet, campaignId?: string): Light {
  if (ambient === "dark" && seesInDarkness(sheet)) {
    return "bright";
  }
  const beside = campaignId ? standingWith(campaignId, sheet) : [];
  // A cantrip's glow a post tells of is a light as well (posted-light.ts).
  const lit = [sheet, ...beside].some((other) => shedLight(other).radius > 0) || (ambient !== "bright" && campaignId ? magicLightAmong(campaignId, [sheet.id, ...beside.map((other) => other.id)]) : false);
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
  // The caravan's lanterns are nobody's sheet: their light is the answer's
  // own field (full arc run 2026-12-28, #30).
  const others = ` Lamps or a fire that others here keep light it too: seenIn "dim".`;
  return offers.length
    ? ` If the story has a light burning, the engine has none: ${offers.slice(0, 3).join("; ")}. Send that first, when that hero's player has said so, and the dark lifts for everyone with them.${others}`
    : others;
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
  return ambient ? lightForSheet(ambient, sheet, campaignId) : boardLightFor(campaignId, sheet);
}
