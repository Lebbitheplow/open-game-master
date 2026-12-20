// The hour lights the map (docs/vtt-parity-implementation-plan.md section
// 2.2): an outdoor board takes its light from the clock and the sky, an
// indoor one keeps what the author set, and rain and fog shorten how far
// anyone sees through the vision engine.
//
// The sun keeps the season's hours (src/lib/dm/sun-logic.ts). The light was
// read off the hour alone, by four tables that disagreed, so a midwinter
// table at seven in the evening was told "It is daylight" and its board was
// lit (live table of 2026-12-12).
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { effectiveAmbient, outdoorsForTheme, resolveOutdoors, skyLight } = await import(
  "../src/lib/battlemap/daylight.ts"
);
const { visibleTiles } = await import("../src/lib/battlemap/los.ts");
const { tileIndex } = await import("../src/lib/battlemap/types.ts");
const { normalizeClock, toInstant, DAYCOUNT_CALENDAR, SEASONS_CALENDAR } = await import("../src/lib/dm/calendar.ts");
const { EVEN_SUN, SUN_BY_SEASON, skyMomentAt, sunFor, sunLight } = await import("../src/lib/dm/sun-logic.ts");
const { dayPartOf } = await import("../src/lib/scene/state.ts");
const { offBoardLight } = await import("../src/lib/dm/notice-logic.ts");
const { openingHour, openingInstant, OPENING_TIMES } = await import("../src/lib/dm/opening-logic.ts");

// An hour of a day in a season.
const at = (hour, season = "spring") => ({ hour, sun: SUN_BY_SEASON[season] });

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const clear = { sky: "clear", temperature: "mild", wind: "calm", precipitation: 0 };
const storm = { sky: "storm", temperature: "cold", wind: "gale", precipitation: 3 };
const overcast = { sky: "overcast", temperature: "mild", wind: "calm", precipitation: 0 };

test("themes decide the roof unless the author did", () => {
  assert.equal(outdoorsForTheme("cave"), false);
  assert.equal(outdoorsForTheme("interior"), false);
  assert.equal(outdoorsForTheme("forest"), true);
  assert.equal(outdoorsForTheme("field"), true);
  assert.equal(resolveOutdoors(null, "cave"), false);
  assert.equal(resolveOutdoors(1, "cave"), true, "an author can open a cave to the sky");
  assert.equal(resolveOutdoors(0, "forest"), false, "or roof a forest");
  assert.equal(resolveOutdoors(undefined, "swamp"), true);
});

test("the sky lights the hour: night dark, the twilight hours dim, day bright", () => {
  // A spring day: up at six, down at seven.
  assert.equal(skyLight(at(2), null), "dark");
  assert.equal(skyLight(at(4), null), "dark");
  assert.equal(skyLight(at(5), null), "dim", "the hour before sunrise");
  assert.equal(skyLight(at(6), null), "bright");
  assert.equal(skyLight(at(14), null), "bright");
  assert.equal(skyLight(at(18), null), "bright");
  assert.equal(skyLight(at(19), null), "dim", "the hour after sunset");
  assert.equal(skyLight(at(20), null), "dark");
  assert.equal(skyLight(at(23), null), "dark");
  assert.equal(sunLight(at(24 + 14)), "bright", "an hour past the day's end wraps");
});

test("the sun keeps the season's hours: a winter evening is dark from five, a summer's light until nine", () => {
  // The live table: seven in the evening, midwinter.
  assert.equal(skyLight(at(19, "winter"), null), "dark");
  const lights = (season) => Array.from({ length: 24 }, (_, hour) => sunLight(at(hour, season))[1]).join("");
  // b(r)ight, d(i)m, d(a)rk, by the hour from midnight.
  assert.equal(lights("winter"), "aaaaaaairrrrrrrriaaaaaaa");
  assert.equal(lights("spring"), "aaaaairrrrrrrrrrrrriaaaa");
  assert.equal(lights("summer"), "aaaairrrrrrrrrrrrrrrriaa");
  assert.equal(lights("autumn"), "aaaaaairrrrrrrrrrriaaaaa");
  // Midday is bright and midnight dark in every season, and each has its two twilights.
  for (const season of Object.keys(SUN_BY_SEASON)) {
    assert.equal(sunLight(at(12, season)), "bright", season);
    assert.equal(sunLight(at(0, season)), "dark", season);
    assert.equal(lights(season).split("i").length - 1, 2, season);
  }
});

test("the season is the calendar's, and a calendar with no seasons keeps even days", () => {
  assert.deepEqual(sunFor(SEASONS_CALENDAR, 1), SUN_BY_SEASON.winter);
  assert.deepEqual(sunFor(SEASONS_CALENDAR, 4), SUN_BY_SEASON.spring);
  assert.deepEqual(sunFor(SEASONS_CALENDAR, 7), SUN_BY_SEASON.summer);
  assert.deepEqual(sunFor(SEASONS_CALENDAR, 10), SUN_BY_SEASON.autumn);
  assert.deepEqual(sunFor(DAYCOUNT_CALENDAR, 1), EVEN_SUN);
  const winterEvening = skyMomentAt(SEASONS_CALENDAR, toInstant(SEASONS_CALENDAR, { month: 1, day: 12, hour: 19 }));
  assert.deepEqual(winterEvening, { hour: 19, sun: SUN_BY_SEASON.winter });
  assert.equal(sunLight(winterEvening), "dark");
  assert.equal(sunLight(skyMomentAt(SEASONS_CALENDAR, toInstant(SEASONS_CALENDAR, { month: 7, day: 12, hour: 19 }))), "bright", "the same hour at midsummer");
  assert.equal(sunLight(skyMomentAt(DAYCOUNT_CALENDAR, 19 * 60)), "dark", "even days: down at six, dark by seven");
});

// "Even gloomy days provide bright light" (SRD 5.1, Vision and Light): an
// overcast was capped at dim with the storm, so a cloudy noon put every
// Perception check by sight at disadvantage.
test("an overcast day is bright; a storm, a fog and heavy rain or snow cap daylight at dim and never brighten the night", () => {
  assert.equal(skyLight(at(12), overcast), "bright");
  assert.equal(skyLight(at(5), overcast), "dim", "its twilight is the sun's");
  assert.equal(skyLight(at(1), overcast), "dark");
  assert.equal(skyLight(at(12), { ...overcast, sky: "fog" }), "dim");
  assert.equal(skyLight(at(12), { ...overcast, sky: "rain", precipitation: 2 }), "dim");
  assert.equal(skyLight(at(12), { ...overcast, sky: "rain", precipitation: 1 }), "bright");
  assert.equal(skyLight(at(12), storm), "dim");
  assert.equal(skyLight(at(12), clear), "bright");
  assert.equal(skyLight(at(1), storm), "dark");
  assert.equal(skyLight(at(5), storm), "dim");
});

test("indoor maps keep their authored light; outdoor maps take the sky's", () => {
  assert.equal(effectiveAmbient("bright", false, at(2), null), "bright");
  assert.equal(effectiveAmbient("dark", false, at(12), clear), "dark");
  assert.equal(effectiveAmbient("bright", true, at(2), null), "dark");
  assert.equal(effectiveAmbient("dark", true, at(12), clear), "bright", "the author's dark is overruled at noon outdoors");
  assert.equal(effectiveAmbient("bright", true, at(19, "winter"), clear), "dark", "and a winter evening is dark outdoors whatever the author lit");
});

test("a check by sight off the board reads the same sun as the board", () => {
  for (const season of Object.keys(SUN_BY_SEASON)) {
    for (let hour = 0; hour < 24; hour += 1) {
      assert.equal(offBoardLight({ sky: at(hour, season), place: null }), skyLight(at(hour, season), null), `${season} ${hour}:00`);
    }
  }
});

test("the screens draw the same day: dawn and dusk are the twilight hours, and a winter evening starts at five", () => {
  const parts = (season) => Array.from({ length: 24 }, (_, hour) => dayPartOf(hour, SUN_BY_SEASON[season]));
  for (const season of Object.keys(SUN_BY_SEASON)) {
    parts(season).forEach((part, hour) => {
      const light = sunLight(at(hour, season));
      assert.equal(part === "dawn" || part === "dusk", light === "dim", `${season} ${hour}:00 is ${part} in ${light} light`);
      assert.equal(part === "morning" || part === "day", light === "bright", `${season} ${hour}:00 is ${part} in ${light} light`);
    });
  }
  assert.deepEqual(parts("winter").slice(15, 23), ["day", "dusk", "evening", "evening", "evening", "evening", "evening", "night"]);
  assert.deepEqual(parts("summer").slice(19, 24), ["day", "day", "dusk", "night", "night"]);
  assert.deepEqual(parts("spring").slice(4, 8), ["night", "dawn", "morning", "morning"]);
});

test("a story opens in the light its time of day names, whatever the season", () => {
  const want = { dawn: "dim", morning: "bright", midday: "bright", afternoon: "bright", dusk: "dim", night: "dark" };
  for (const [season, sun] of Object.entries(SUN_BY_SEASON)) {
    for (const time of OPENING_TIMES) {
      const light = sunLight({ hour: openingHour(time, sun), sun });
      // Evening is the first dark hour, but for a summer's, still twilight at nine.
      assert.equal(light, time === "evening" ? (season === "summer" ? "dim" : "dark") : want[time], `${time} in ${season} opens at ${openingHour(time, sun)}:00`);
    }
  }
  // "As dusk falls" in midwinter: four o'clock, in the first month of winter.
  const start = toInstant(SEASONS_CALENDAR, { month: 4, day: 1, hour: 8 });
  const opened = skyMomentAt(SEASONS_CALENDAR, openingInstant(SEASONS_CALENDAR, start, { season: "winter", time: "dusk" }));
  assert.deepEqual(opened, { hour: 16, sun: SUN_BY_SEASON.winter });
});

// An open 20 by 5 field with the viewer at the left end.
const WIDTH = 20;
const HEIGHT = 5;
const FIELD = ".".repeat(WIDTH * HEIGHT);
const viewer = { x: 1, y: 2, darkvisionTiles: 0 };

test("rain and fog shorten sight through the vision engine", () => {
  const base = { terrain: FIELD, width: WIDTH, height: HEIGHT, ambient: "bright" };
  const clearDay = visibleTiles(base, viewer, [], []);
  assert.ok(clearDay.has(tileIndex(WIDTH, 18, 2)), "a clear day shows the far end");
  const rain = visibleTiles({ ...base, obscureBeyond: 12 }, viewer, [], []);
  assert.ok(rain.has(tileIndex(WIDTH, 12, 2)), "60 ft is still in view");
  assert.ok(!rain.has(tileIndex(WIDTH, 18, 2)), "past 60 ft the rain hides it");
  const fog = visibleTiles({ ...base, obscureBeyond: 6 }, viewer, [], []);
  assert.ok(fog.has(tileIndex(WIDTH, 7, 2)));
  assert.ok(!fog.has(tileIndex(WIDTH, 9, 2)), "past 30 ft the fog hides it");
  // A torch out there is still seen: lit tiles show through dim air.
  const lantern = visibleTiles({ ...base, obscureBeyond: 6 }, viewer, [], [
    { x: 15, y: 2, brightRadius: 1, dimRadius: 2 },
  ]);
  assert.ok(lantern.has(tileIndex(WIDTH, 15, 2)), "a lit tile shows through the fog");
  // Darkvision reaches through it as through any dim light.
  const owl = visibleTiles({ ...base, obscureBeyond: 6 }, { ...viewer, darkvisionTiles: 12 }, [], []);
  assert.ok(owl.has(tileIndex(WIDTH, 12, 2)));
});

test("the clock stores weather and old clocks read as none", () => {
  const old = normalizeClock({ instant: 1000 });
  assert.equal(old.weather, null);
  const stored = normalizeClock({ instant: 1000, weather: storm });
  assert.deepEqual(stored.weather, storm);
});

console.log(`test-ambient-by-hour: ${passed} passed`);
