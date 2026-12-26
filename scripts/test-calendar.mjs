// The in-world calendar and clock: what a moment is, how it reads, and what
// moves it.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const {
  advance,
  breakDown,
  CALENDAR_PRESETS,
  DAYCOUNT_CALENDAR,
  calendarPreset,
  dayPart,
  daysBetween,
  daysPerYear,
  defaultClock,
  describeDuration,
  describeInstant,
  festivalsOn,
  formatClock,
  formatDate,
  moonPhase,
  moonsAt,
  normalizeCalendarDefinition,
  GENERIC_CALENDAR,
  HOURS_PER_DAY,
  MAX_ADVANCE_DAYS,
  MINUTES_PER_DAY,
  normalizeClock,
  restMinutes,
  SEASONS_CALENDAR,
  seasonOf,
  toInstant,
} = await import("../src/lib/dm/calendar.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

test("a generic year is twelve thirty-day months", () => {
  assert.equal(daysPerYear(GENERIC_CALENDAR), 360);
  assert.equal(GENERIC_CALENDAR.months.length, 12);
});

test("every preset is reachable by id, and an unknown one falls back", () => {
  for (const preset of CALENDAR_PRESETS) {
    assert.equal(calendarPreset(preset.id).id, preset.id);
  }
  assert.equal(calendarPreset("nonsense").id, SEASONS_CALENDAR.id);
});

test("an instant and a date are inverses", () => {
  const instant = toInstant(GENERIC_CALENDAR, { year: 1, month: 3, day: 12, hour: 14, minute: 30 });
  const date = breakDown(GENERIC_CALENDAR, instant);
  assert.equal(date.year, 1);
  assert.equal(date.month, 3);
  assert.equal(date.day, 12);
  assert.equal(date.hour, 14);
  assert.equal(date.minute, 30);
});

test("a year rolls over into the next", () => {
  const lastDay = toInstant(GENERIC_CALENDAR, { year: 1, month: 12, day: 30, hour: 23 });
  const nextDay = lastDay + MINUTES_PER_DAY;
  const date = breakDown(GENERIC_CALENDAR, nextDay);
  assert.equal(date.year, 2);
  assert.equal(date.month, 1);
  assert.equal(date.day, 1);
});

test("out-of-range dates clamp rather than being refused", () => {
  // A person typing day 45 of a 30-day month meant the end of it.
  const date = breakDown(GENERIC_CALENDAR, toInstant(GENERIC_CALENDAR, { month: 1, day: 45 }));
  assert.equal(date.day, 30);
});

test("a one-month calendar still works", () => {
  assert.equal(daysPerYear(DAYCOUNT_CALENDAR), 100);
  const date = breakDown(DAYCOUNT_CALENDAR, toInstant(DAYCOUNT_CALENDAR, { day: 47 }));
  assert.equal(date.day, 47);
  assert.match(describeInstant(DAYCOUNT_CALENDAR, toInstant(DAYCOUNT_CALENDAR, { day: 47 })), /Day 47/);
});

test("the time of day is named the way a table would say it", () => {
  assert.equal(dayPart(2), "deep night");
  assert.equal(dayPart(9), "morning");
  assert.equal(dayPart(12), "midday");
  assert.equal(dayPart(19), "evening");
  assert.equal(dayPart(23), "night");
  // Wraps rather than throwing on an out-of-range hour.
  assert.equal(dayPart(HOURS_PER_DAY + 9), "morning");
});

test("seasons divide the year, whatever its month count", () => {
  assert.equal(seasonOf(GENERIC_CALENDAR, 1), "winter");
  assert.equal(seasonOf(GENERIC_CALENDAR, 12), "autumn");
  // A calendar with too few months to have seasons says so honestly.
  assert.equal(seasonOf(DAYCOUNT_CALENDAR, 1), "summer");
});

test("the clock reads as a clock", () => {
  assert.equal(formatClock({ hour: 9, minute: 5 }), "09:05");
  assert.equal(formatClock({ hour: 14, minute: 30 }), "14:30");
});

test("time moves forward only", () => {
  const moved = advance(0, 3, "hours");
  assert.equal(moved.minutes, 180);
  assert.ok("error" in advance(0, 0, "hours"));
  assert.ok("error" in advance(0, -5, "days"));
});

test("a single advance is capped at a year", () => {
  assert.ok("error" in advance(0, MAX_ADVANCE_DAYS + 1, "days"));
  assert.ok(!("error" in advance(0, MAX_ADVANCE_DAYS, "days")));
});

test("rest length follows the variant, which is what the setting was for", () => {
  assert.equal(restMinutes("short", "standard"), 60);
  assert.equal(restMinutes("long", "standard"), 480);
  // Gritty realism: a short rest is 8 hours, not a day (DMG, and ODM's own
  // label for the setting).
  assert.equal(restMinutes("short", "gritty"), 8 * 60);
  assert.equal(restMinutes("long", "gritty"), MINUTES_PER_DAY * 7);
  assert.equal(restMinutes("short", "heroic"), 5);
  assert.equal(restMinutes("long", "heroic"), 60);
});

test("whole days between two moments, floored", () => {
  assert.equal(daysBetween(0, MINUTES_PER_DAY * 3), 3);
  assert.equal(daysBetween(0, MINUTES_PER_DAY * 3 - 1), 2);
});

test("a duration reads in the largest honest unit", () => {
  assert.equal(describeDuration(MINUTES_PER_DAY * 7), "1 week");
  assert.equal(describeDuration(MINUTES_PER_DAY * 3), "3 days");
  assert.equal(describeDuration(120), "2 hours");
  assert.equal(describeDuration(5), "5 minutes");
  assert.equal(describeDuration(90), "90 minutes");
});

test("an unreadable stored clock falls back rather than throwing", () => {
  assert.deepEqual(normalizeClock(null).calendar.id, defaultClock().calendar.id);
  assert.deepEqual(normalizeClock("nonsense").calendar.id, defaultClock().calendar.id);
  assert.equal(normalizeClock({ instant: -50 }).instant, 0);
});

test("a custom calendar survives a round trip", () => {
  const clock = normalizeClock({
    calendar: {
      id: "mine",
      name: "Mine",
      months: [{ name: "Ash", days: 40 }, { name: "Ember", days: 40 }],
      weekdays: ["One", "Two"],
      yearSuffix: "AF",
      epochYear: 700,
    },
    instant: 5000,
  });
  assert.equal(clock.calendar.months.length, 2);
  assert.equal(daysPerYear(clock.calendar), 80);
  assert.match(describeInstant(clock.calendar, clock.instant), /AF/);
});

// The turning year's third day was "Midday" until it collided with the time
// of day; a stored copy of that preset reads the new name, and nothing else
// that names a day Midday is touched.
test("a stored turning year from before the rename reads Midweek; a calendar of the table's own keeps Midday", () => {
  const legacyWeekdays = ["Firstday", "Seconday", "Midday", "Fourthday", "Fifthday", "Restday"];
  const legacy = { ...SEASONS_CALENDAR, weekdays: legacyWeekdays };
  const instant = toInstant(SEASONS_CALENDAR, { month: 4, day: 1, hour: 9 });
  const upgraded = normalizeClock({ calendar: legacy, instant });
  assert.deepEqual(upgraded.calendar.weekdays, SEASONS_CALENDAR.weekdays);
  assert.equal(upgraded.instant, instant);
  assert.equal(breakDown(upgraded.calendar, instant).weekday, "Midweek");
  assert.deepEqual(normalizeClock(upgraded).calendar, upgraded.calendar);
  for (const own of [
    { ...legacy, id: "mine" },
    { ...legacy, name: "Our year" },
    { ...legacy, epochYear: 1200 },
    { ...legacy, months: legacy.months.map((month, index) => (index === 0 ? { ...month, name: "Snowfall" } : month)) },
    { ...legacy, moons: [{ name: "Pale", cycleDays: 30, offset: 0 }] },
    { ...legacy, weekdays: ["Midday", "Restday"] },
  ]) {
    assert.ok(normalizeClock({ calendar: own, instant }).calendar.weekdays.includes("Midday"), `renamed ${JSON.stringify(own).slice(0, 80)}`);
  }
});

test("the seasonal calendar's month names agree with its seasons", () => {
  // The names are the whole point of the preset, so a month called Greening
  // landing in winter is a bug a player would notice before any of us.
  const expected = {
    Deepwinter: "winter", Frostmoon: "winter", Thaw: "winter",
    Greening: "spring", Bloom: "spring", Seedfall: "spring",
    Highsun: "summer", Longlight: "summer", Firstharvest: "summer",
    Goldfall: "autumn", Leafturn: "autumn", Yearsend: "autumn",
  };
  SEASONS_CALENDAR.months.forEach((month, index) => {
    assert.equal(
      seasonOf(SEASONS_CALENDAR, index + 1),
      expected[month.name],
      `${month.name} should be ${expected[month.name]}`,
    );
  });
});

test("the seasonal year is 365 days", () => {
  assert.equal(daysPerYear(SEASONS_CALENDAR), 365);
});

test("a fresh campaign starts on a spring morning", () => {
  const clock = defaultClock();
  const date = breakDown(clock.calendar, clock.instant);
  assert.equal(date.monthName, "Greening");
  assert.equal(seasonOf(clock.calendar, date.month), "spring");
  assert.equal(dayPart(date.hour), "morning");
});


// Moons and festivals (docs/vtt-parity-implementation-plan.md 7.1).
const MOONED = {
  ...GENERIC_CALENDAR,
  id: "mooned",
  moons: [{ name: "Reaper's Moon", cycleDays: 28, offset: 0 }],
  festivals: [{ month: 3, day: 15, name: "the Harvest Fair" }],
};

test("a moon is new at the start of its cycle, full at the middle", () => {
  const moon = MOONED.moons[0];
  assert.equal(moonPhase(moon, 0), "new");
  assert.equal(moonPhase(moon, 14 * MINUTES_PER_DAY), "full");
  assert.equal(moonPhase(moon, 7 * MINUTES_PER_DAY), "waxing");
  assert.equal(moonPhase(moon, 21 * MINUTES_PER_DAY), "waning");
  assert.equal(moonPhase({ ...moon, offset: 14 }, 0), "full");
  assert.equal(moonsAt(GENERIC_CALENDAR, 0).length, 0);
});

test("a festival is found on its day and the prompt line says so", () => {
  const fair = toInstant(MOONED, { month: 3, day: 15, hour: 20 });
  assert.equal(festivalsOn(MOONED, fair)[0].name, "the Harvest Fair");
  assert.equal(festivalsOn(MOONED, fair + MINUTES_PER_DAY).length, 0);
  assert.match(describeInstant(MOONED, fair), /the day of the Harvest Fair/);
  assert.match(describeInstant(MOONED, 14 * MINUTES_PER_DAY), /under a full Reaper's Moon/);
  assert.doesNotMatch(describeInstant(MOONED, 7 * MINUTES_PER_DAY), /Moon/);
});

test("a hand-written calendar keeps its moons and festivals through normalisation", () => {
  const round = normalizeClock({ calendar: MOONED, instant: 5 });
  assert.equal(round.calendar.moons[0].cycleDays, 28);
  assert.equal(round.calendar.festivals[0].name, "the Harvest Fair");
  assert.equal(normalizeCalendarDefinition({ months: [] }), null);
  const clamped = normalizeCalendarDefinition({ name: "X", months: [{ name: "One", days: 10 }], moons: [{ name: "M", cycleDays: 1 }], festivals: [{ month: 9, day: 3, name: "" }, { month: 1, day: 2, name: "Kept" }] });
  assert.equal(clamped.moons[0].cycleDays, 2);
  assert.deepEqual(clamped.festivals, [{ month: 1, day: 2, name: "Kept" }]);
});

// The Calendar panel says the date through the reader's catalog
// (calendar-words.ts) where it used to print the server's own line. In
// English the two must not differ by a character, on every kind of calendar:
// months, one long month, a weekday, a year suffix, a festival, a moon.
const { clockWords, dateWords, shortClockWords } = await import("../src/lib/dm/calendar-words.ts");
const { translate, installCatalog } = await import("../src/lib/i18n/translate.ts");
const { readFileSync } = await import("node:fs");
test("the panel's date and clock line read as the server's in English, and in the reader's language otherwise", () => {
  const say = (locale) => (english, vars) => translate(locale, english, vars);
  const suffixed = { ...MOONED, yearSuffix: "AR", weekdays: ["Sunday", "Moonday"] };
  const instants = [0, 7 * 60 + 5, 14 * MINUTES_PER_DAY, 45 * MINUTES_PER_DAY + 20 * 60, 400 * MINUTES_PER_DAY + 13 * 60 + 30];
  for (const calendar of [GENERIC_CALENDAR, SEASONS_CALENDAR, DAYCOUNT_CALENDAR, MOONED, suffixed]) {
    for (const base of instants) {
      for (const instant of [base, toInstant(MOONED, { month: 3, day: 15, hour: 20 })]) {
        assert.equal(dateWords(say("en"), calendar, instant), formatDate(calendar, instant), `${calendar.name} at ${instant}`);
        assert.equal(clockWords(say("en"), { calendar, instant }), describeInstant(calendar, instant), `${calendar.name} at ${instant}`);
      }
    }
  }
  for (const locale of ["de", "fr", "es"]) {
    installCatalog(locale, JSON.parse(readFileSync(new URL(`../src/lib/i18n/${locale}.json`, import.meta.url), "utf8")));
  }
  const fair = toInstant(suffixed, { month: 3, day: 15, hour: 20 });
  const month = suffixed.months[2].name;
  // The words around the date are the reader's; the world's names are not touched.
  assert.equal(dateWords(say("de"), suffixed, fair), `${breakDown(suffixed, fair).weekday}, 15. ${month}, Jahr ${breakDown(suffixed, fair).year} AR (20:00 Uhr)`);
  assert.match(clockWords(say("de"), { calendar: suffixed, instant: fair }), /Abend, .*am Tag von the Harvest Fair/);
  assert.match(clockWords(say("fr"), { calendar: suffixed, instant: fair }), new RegExp(`15 ${month}, an .*soir, .*le jour de the Harvest Fair`));
  assert.match(clockWords(say("es"), { calendar: suffixed, instant: fair }), new RegExp(`15 de ${month}, año .*el día de the Harvest Fair`));
  assert.match(clockWords(say("de"), { calendar: MOONED, instant: 14 * MINUTES_PER_DAY }), /unter dem Vollmond Reaper's Moon/);
  // The server's lines themselves are still English whatever is installed.
  assert.match(describeInstant(suffixed, fair), /, year \d+ AR \(20:00\), evening, /);
});

test("the header's date is the short one, in the reader's words (issue 1607)", () => {
  const say = (locale) => (english, vars) => translate(locale, english, vars);
  // Russian tells a preset's months apart from a table's own by the locale.
  const reader = (locale) => Object.assign(say(locale), { locale });
  installCatalog("ru", JSON.parse(readFileSync(new URL("../src/lib/i18n/ru.json", import.meta.url), "utf8")));
  const named = { ...MOONED, weekdays: ["Sunday", "Moonday"], yearSuffix: "AR" };
  const fair = toInstant(named, { month: 3, day: 15, hour: 20, minute: 5 });
  const month = named.months[2].name;
  assert.deepEqual(shortClockWords(reader("en"), { calendar: named, instant: fair }), { date: `${month} 15, 20:05`, part: "evening" });
  assert.match(shortClockWords(reader("en"), { calendar: DAYCOUNT_CALENDAR, instant: 7 * 60 }).date, /^Day 1, 07:00$/);
  assert.deepEqual(shortClockWords(reader("es"), { calendar: named, instant: fair }), { date: `15 de ${month}, 20:05`, part: "atardecer" });
  assert.equal(shortClockWords(reader("de"), { calendar: named, instant: fair }).date, `15. ${month}, 20:05 Uhr`);
  const first = toInstant(GENERIC_CALENDAR, { month: 1, day: 12, hour: 9 });
  assert.equal(shortClockWords(reader("en"), { calendar: GENERIC_CALENDAR, instant: first }).date, "First Month 12, 09:00");
  assert.equal(shortClockWords(reader("ru"), { calendar: GENERIC_CALENDAR, instant: first }).date, "12 Первого месяца, 09:00", "a preset's month in the form a date takes");
});

console.log(`calendar: ${passed} tests passed`);
