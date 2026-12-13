// When the sun is up, by the season. One table for everything that asks
// whether it is light: the board's ambient light (battlemap/daylight.ts), a
// check by sight off the board (notice-logic.ts), the sky every screen draws
// (sky.ts), the line the storyteller reads (prompt.ts) and the hour a story
// opens at (opening-logic.ts).
//
// Four tables used to answer it, each by the hour alone and no two alike:
// the prompt said "dark" from 21:00, the board went dark at 22:00 after five
// hours of dim, an off-board check went dark at 21:00 after two, and the
// screens drew night from 22:00. None knew the season, so a midwinter table
// at 19:00 was told "It is daylight" and its board was lit (live table of
// 2026-12-12), and at 21:30 the storyteller was told it was dark while the
// engine rolled the same scene in dim light.
//
// Sunrise and sunset by the hour, at a temperate latitude; an hour of
// twilight lies before the one and after the other. A setting whose calendar
// has no seasons (calendar.ts seasonOf: fewer than four months) keeps even
// days all year. The climate is not asked: it is the weather a genre keeps
// (a horror table's is "boreal"), not how far north the story is set.
//
// Pure, so scripts/test-ambient-by-hour.mjs drives it directly.
import { breakDown, seasonOf, type CalendarDefinition, type Instant, type Season } from "./calendar.ts";

export type Sun = { sunrise: number; sunset: number };

export const SUN_BY_SEASON: Record<Season, Sun> = {
  winter: { sunrise: 8, sunset: 16 },
  spring: { sunrise: 6, sunset: 19 },
  summer: { sunrise: 5, sunset: 21 },
  autumn: { sunrise: 7, sunset: 18 },
};

// A year with no seasons.
export const EVEN_SUN: Sun = { sunrise: 6, sunset: 18 };

// The dim hour either side of the day.
export const TWILIGHT_HOURS = 1;

export function sunFor(calendar: CalendarDefinition, month: number): Sun {
  return calendar.months.length < 4 ? EVEN_SUN : SUN_BY_SEASON[seasonOf(calendar, month)];
}

// An hour of a day and the sun that day keeps: what every reader of the
// light is handed, so none can ask by the hour alone.
export type SkyMoment = { hour: number; sun: Sun };

export function skyMomentAt(calendar: CalendarDefinition, instant: Instant): SkyMoment {
  const date = breakDown(calendar, instant);
  return { hour: date.hour, sun: sunFor(calendar, date.month) };
}

export function skyMomentOf(clock: { calendar: CalendarDefinition; instant: Instant }): SkyMoment {
  return skyMomentAt(clock.calendar, clock.instant);
}

export type SunLight = "dark" | "dim" | "bright";

// The light under an open, clear sky: bright from sunrise to sunset, dim for
// the twilight before and after, dark through the night.
export function sunLight(sky: SkyMoment): SunLight {
  const hour = ((Math.floor(sky.hour) % 24) + 24) % 24;
  if (hour >= sky.sun.sunrise && hour < sky.sun.sunset) {
    return "bright";
  }
  if ((hour >= sky.sun.sunrise - TWILIGHT_HOURS && hour < sky.sun.sunrise) || (hour >= sky.sun.sunset && hour < sky.sun.sunset + TWILIGHT_HOURS)) {
    return "dim";
  }
  return "dark";
}
