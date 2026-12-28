// When and where the story opens, as the setup pass says it
// (src/lib/dm/setup.ts): the season, the time of day and the spot, read from
// its reply and laid on the clock and the map before the opening narration.
//
// A table whose premise was "a river village in autumn" opened on a clock
// that read spring, eight in the morning, with an opening scene "as the moon
// rises": GAME STATE said daylight and spring, the scene said moonrise, and
// the narrator told a moonlit autumn night the board lit as a spring morning
// for the rest of the session. No place was on the map either, so no arrival
// was ever checked against one, and the first move a player's words made was
// filed from "The Starting Point" (live table of 2026-12-12).
//
// Pure, so scripts/test-opening.mjs imports it directly.
import { breakDown, seasonOf, toInstant, type CalendarDefinition, type Instant, type Season } from "./calendar.ts";
import { sunFor, type Sun } from "./sun-logic.ts";
import { textKey } from "../language/text-logic.ts";

export const OPENING_TIMES = ["dawn", "morning", "midday", "afternoon", "dusk", "evening", "night"] as const;
export type OpeningTime = (typeof OPENING_TIMES)[number];

// The hour each stands for under the sun of the season the story opens in
// (sun-logic.ts): dawn is the twilight before sunrise and dusk the one after
// sunset, wherever the season puts them, so a story that opens "as dusk
// falls" in midwinter opens at four and not at seven in the dark. Evening is
// the first dark hour where that falls between seven and nine, and the
// nearer of the two otherwise (a winter's is long dark by seven, a summer's
// is still twilight at nine); morning and afternoon are daylight in every
// season, and night is dark in every one.
export function openingHour(time: OpeningTime, sun: Sun): number {
  switch (time) {
    case "dawn":
      return sun.sunrise - 1;
    case "morning":
      return Math.max(8, sun.sunrise);
    case "midday":
      return 12;
    case "afternoon":
      return Math.min(15, sun.sunset - 1);
    case "dusk":
      return sun.sunset;
    case "evening":
      return Math.min(21, Math.max(19, sun.sunset + 1));
    case "night":
      return 22;
  }
}

const SEASON_WORDS: Record<string, Season> = {
  winter: "winter",
  spring: "spring",
  summer: "summer",
  autumn: "autumn",
  fall: "autumn",
};

const TIME_WORDS: Record<string, OpeningTime> = {
  dawn: "dawn",
  sunrise: "dawn",
  morning: "morning",
  midday: "midday",
  noon: "midday",
  afternoon: "afternoon",
  dusk: "dusk",
  sunset: "dusk",
  twilight: "dusk",
  evening: "evening",
  night: "night",
  midnight: "night",
};

const word = (raw: unknown) => (typeof raw === "string" ? raw.trim().toLowerCase() : "");

// The season the reply names, or null when it names none of the four.
export function openingSeason(raw: unknown): Season | null {
  return SEASON_WORDS[word(raw)] ?? null;
}

export function openingTime(raw: unknown): OpeningTime | null {
  return TIME_WORDS[word(raw)] ?? null;
}

// The spot as a map labels it: a name, not a sentence. Null when the reply
// gave none, or gave a line too long to be one.
export const OPENING_PLACE_MAX = 60;

export function openingPlace(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const name = raw.replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "").trim();
  if (name.length < 2 || name.length > OPENING_PLACE_MAX || /[.!?]\s/.test(name)) {
    return null;
  }
  return name;
}

// The spot with the town it lies in, as the map files them: the spot is a
// part of the town, and the town a place of its own. The run of 2026-12-26
// opened at "stone pier, Harrowmere", one place in lower case with no town
// above it, so nothing the world keeps by town (its news, its people, its
// shops) had a town to hang on until the GM's first move named one.
// The town is the one the reply names (startTown), else the part after the
// comma when the spot was written "spot, Town". A town named as its own spot
// is a place of its own.
export function openingSpot(rawPlace: unknown, rawTown: unknown): { place: string; town: string | null } | null {
  const written = openingPlace(rawPlace);
  if (!written) {
    return null;
  }
  const capital = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);
  const same = (one: string, other: string) => textKey(one) === textKey(other);
  let place = written;
  let town = openingPlace(rawTown);
  const comma = written.split(/\s*,\s*/u);
  if (comma.length === 2 && comma[0].length >= 2 && comma[1].length >= 2 && (!town || same(town, comma[1]))) {
    [place, town] = comma;
  }
  return { place: capital(place), town: town && !same(town, place) ? capital(town) : null };
}

// The moment the story opens at: the clock's own date, moved to the first
// month of the season named and to the hour of the time named. A calendar
// with no seasons (calendar.ts seasonOf) keeps its month.
export function openingInstant(calendar: CalendarDefinition, current: Instant, opening: { season: Season | null; time: OpeningTime | null }): Instant {
  const date = breakDown(calendar, current);
  let month = date.month;
  if (opening.season && seasonOf(calendar, date.month) !== opening.season) {
    const first = calendar.months.findIndex((_, index) => seasonOf(calendar, index + 1) === opening.season);
    if (first >= 0) {
      month = first + 1;
    }
  }
  const moved = month !== date.month;
  return toInstant(calendar, {
    year: date.year,
    month,
    day: moved ? 1 : date.day,
    hour: opening.time ? openingHour(opening.time, sunFor(calendar, month)) : date.hour,
    minute: opening.time ? 0 : date.minute,
  });
}

// What the setup pass is asked for, after its other fields.
export const OPENING_FIELDS_SHAPE = `"startPlace": string, "season": "spring"|"summer"|"autumn"|"winter"|"", "timeOfDay": "dawn"|"morning"|"midday"|"afternoon"|"dusk"|"evening"|"night"|"", "startTown": string`;
export const OPENING_FIELDS_RULE =
  " startPlace: the exact spot where openingScene puts the party, as a map would label it, two to five words and no sentence. season and timeOfDay: the season and the time of day the opening scene is set in, as the table's notes or your scene say; the empty string for one neither says. startTown: the name of the village, town or city that spot lies in; the empty string when it lies in none.";
