// The campaign's chapters among its world's years
// (src/lib/worldforge/chapter-dates.ts):
//   - the setting says how the table clock's years read in one of the
//     world's calendars, and is no setting when it names none or its
//     calendar is gone;
//   - with no setting every chapter keeps the band, as before;
//   - with one, a chapter that closed with the clock's moment on record
//     stands among the world's events at its year, after that year's
//     events; one closed before moments were kept, and one already kept as
//     an event, keep the band;
//   - a chapter kept as an event carries its year;
//   - a chapter closing records the clock's moment;
//   - only whoever runs the story reads or sets the setting, and a calendar
//     the world does not have is refused;
//   - the setting is the campaign's: a copy of the world into another
//     campaign, a bundle and a WorldForge file carry none, and a rewind of
//     the clock leaves it standing.
import assert from "node:assert/strict";
import { call, seats } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-timeline-chapter-dates");

const world = await openWorld({ gameSettings: { dmMode: "human" } });
const seat = await seats(world);
const { chapterBand, eventFromChapter } = await import("../src/lib/worldforge/chapter-band.ts");
const { SHIFT_LIMIT, chapterClockYears, chapterWhen, clockYear, clockYearsFor, clockYearsIn, placeChapters, readClockYears, timelineLine, worldYearOf } = await import("../src/lib/worldforge/chapter-dates.ts");
const { sortEvents } = await import("../src/lib/worldforge/time.ts");
const { readSlice } = await import("../src/lib/worldforge/model.ts");
const { GENERIC_CALENDAR, MINUTES_PER_DAY, daysPerYear, toInstant } = await import("../src/lib/dm/calendar.ts");
const { ensureOpenChapter, closeChapterRow, listChapters } = await import("../src/lib/db/chapters.ts");
const { getClock, setClock, setClockInstant } = await import("../src/lib/db/clock.ts");
const { getClockYears, setClockYears } = await import("../src/lib/db/clock-years.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { getWorldDoc, saveWorldDoc } = await import("../src/lib/db/world-forge.ts");
const { copyWorldDoc } = await import("../src/lib/db/world-forge-io.ts");
const { worldForBundle } = await import("../src/lib/db/world-forge-bundle.ts");
const { CAMPAIGN_SNAPSHOT_COLUMNS } = await import("../src/lib/dm/rollback-logic.ts");
const { OWNED_COLUMNS } = await import("../src/lib/dm/turn-rows-logic.ts");

const clockRoute = await world.route("campaigns/[campaignId]/world/clock-years");
const chaptersRoute = await world.route("campaigns/[campaignId]/chapters");
const exportRoute = await world.route("campaigns/[campaignId]/world/export");

const id = world.campaignId;
world.signIn(seat.dm);

const TIDES = { id: "cal_tides", name: "Tide Reckoning", abbrev: "TR", epochOffset: 0, notes: "" };
const FALL = { id: "cal_fall", name: "After the Fall", abbrev: "AF", epochOffset: 1240, notes: "" };
const calendars = [TIDES, FALL];
const row = (index, extra = {}) => ({ id: `ch-${index}`, index, title: `Chapter title ${index}`, when: `Day ${index}`, act: null, summary: `What happened in ${index}.`, owed: false, keptAs: null, ...extra });
const event = (idOf, yearNum, extra = {}) => ({ id: idOf, title: idOf, body: "", era: "", when: { calendarId: "cal_tides", yearNum, year: "" }, refs: [], canon: "canon", ...extra });

// ---- The setting ----

await test("the setting is read leniently, and anything short of a calendar and a whole number of years is no setting", () => {
  assert.deepEqual(readClockYears({ calendarId: " cal_tides ", shift: 1300.4, more: true }), { calendarId: "cal_tides", shift: 1300 });
  assert.deepEqual(readClockYears({ calendarId: "cal_tides", shift: -3 }), { calendarId: "cal_tides", shift: -3 });
  for (const raw of [null, undefined, "", 12, [], {}, { calendarId: "", shift: 1 }, { calendarId: "cal_tides" }, { calendarId: "cal_tides", shift: "12" }, { calendarId: "cal_tides", shift: NaN }, { calendarId: "cal_tides", shift: SHIFT_LIMIT + 1 }, { calendarId: 7, shift: 1 }]) {
    assert.equal(readClockYears(raw), null, JSON.stringify(raw));
  }
});

await test("the setting stands only while the world has its calendar", () => {
  const setting = { calendarId: "cal_fall", shift: 60 };
  assert.deepEqual(clockYearsIn(setting, calendars), setting);
  assert.equal(clockYearsIn(setting, [TIDES]), null, "a calendar removed since unties the clock");
  assert.equal(clockYearsIn(null, calendars), null);
});

await test("the game master's sentence becomes the setting: the clock's year 3 is 1304", () => {
  const setting = clockYearsFor("cal_tides", 3, 1304);
  assert.deepEqual(setting, { calendarId: "cal_tides", shift: 1301 });
  assert.deepEqual(worldYearOf(3, setting), { calendarId: "cal_tides", yearNum: 1304, year: "" });
  assert.deepEqual(worldYearOf(5, setting), { calendarId: "cal_tides", yearNum: 1306, year: "" }, "and later years follow");
  assert.equal(clockYearsFor("", 3, 1304), null);
});

// ---- A chapter's year on the clock ----

await test("a chapter's year is the clock's at the moment it closed, read with the calendar the clock keeps now", () => {
  const year = daysPerYear(GENERIC_CALENDAR) * MINUTES_PER_DAY;
  const chapters = [
    { id: "a", clockInstant: 0 },
    { id: "b", clockInstant: year - 1 },
    { id: "c", clockInstant: year },
    { id: "d", clockInstant: null },
  ];
  assert.deepEqual(chapterClockYears(chapters, GENERIC_CALENDAR), { a: GENERIC_CALENDAR.epochYear, b: GENERIC_CALENDAR.epochYear, c: GENERIC_CALENDAR.epochYear + 1 }, "the last minute of a year is still that year; no moment, no year");
  assert.deepEqual(chapterClockYears(chapters, { ...GENERIC_CALENDAR, epochYear: 1300 }), { a: 1300, b: 1300, c: 1301 }, "a calendar that counts from another year says so for every chapter");
  assert.equal(clockYear(GENERIC_CALENDAR, toInstant(GENERIC_CALENDAR, { year: GENERIC_CALENDAR.epochYear + 4, month: 6, day: 2 })), GENERIC_CALENDAR.epochYear + 4);
});

// ---- Which chapters stand on the line ----

await test("with no setting every chapter keeps the band, in order, unchanged", () => {
  const rows = [row(1), row(2), row(3)];
  const years = { "ch-1": 1, "ch-2": 1, "ch-3": 2 };
  assert.deepEqual(placeChapters(rows, years, null, calendars), { placed: [], band: rows });
  assert.deepEqual(placeChapters(rows, years, { calendarId: "cal_gone", shift: 10 }, calendars), { placed: [], band: rows }, "nor with a setting whose calendar is gone");
  assert.deepEqual(placeChapters(rows, {}, { calendarId: "cal_tides", shift: 10 }, calendars), { placed: [], band: rows }, "nor when no chapter has a year");
});

await test("with a setting, a chapter with a year stands on the line; one without, and one already kept, keep the band", () => {
  const rows = [row(1), row(2), row(3, { keptAs: "ev_kept" }), row(4)];
  const years = { "ch-2": 1, "ch-3": 1, "ch-4": 2 };
  const { placed, band } = placeChapters(rows, years, { calendarId: "cal_tides", shift: 1300 }, calendars);
  assert.deepEqual(placed.map((entry) => [entry.row.index, entry.when.yearNum, entry.when.calendarId]), [[2, 1301, "cal_tides"], [4, 1302, "cal_tides"]]);
  assert.deepEqual(band.map((entry) => entry.index), [1, 3], "chapter 1 closed before moments were kept; chapter 3's event stands for it");
});

await test("the line runs the world's events with the chapters among them: after their own year's events, before later ones, undated events last", () => {
  const events = sortEvents([event("founding", 12), event("flood", 1301), event("coronation", 1302), event("legend", null), event("siege", 61, { when: { calendarId: "cal_fall", yearNum: 61, year: "" } })], calendars);
  assert.deepEqual(events.map((entry) => entry.id), ["founding", "flood", "siege", "coronation", "legend"], "the siege of 61 AF is 1301 on the shared line");
  const { placed } = placeChapters([row(1), row(2), row(3), row(4)], { "ch-1": 1, "ch-2": 1, "ch-3": 2, "ch-4": 9 }, { calendarId: "cal_tides", shift: 1300 }, calendars);
  const line = timelineLine(events, placed, calendars).map((item) => (item.kind === "event" ? item.event.id : `chapter ${item.chapter.row.index}`));
  assert.deepEqual(line, ["founding", "flood", "siege", "chapter 1", "chapter 2", "coronation", "chapter 3", "chapter 4", "legend"]);
});

await test("a setting in a later reckoning places chapters by the shared line, and with no events the chapters are the line", () => {
  const { placed } = placeChapters([row(1)], { "ch-1": 1 }, { calendarId: "cal_fall", shift: 60 }, calendars);
  assert.deepEqual(placed[0].when, { calendarId: "cal_fall", yearNum: 61, year: "" });
  const line = timelineLine(sortEvents([event("flood", 1301), event("coronation", 1302)], calendars), placed, calendars);
  assert.deepEqual(line.map((item) => item.kind), ["event", "chapter", "event"], "61 AF is 1301 TR");
  assert.deepEqual(timelineLine([], placed, calendars).map((item) => item.kind), ["chapter"]);
  assert.deepEqual(timelineLine([], [], calendars), []);
});

await test("chapters keep their play order within a year, and a clock set back does not put a later chapter's year out of place", () => {
  const { placed } = placeChapters([row(1), row(2), row(3)], { "ch-1": 5, "ch-2": 2, "ch-3": 5 }, { calendarId: "cal_tides", shift: 0 }, calendars);
  assert.deepEqual(timelineLine([], placed, calendars).map((item) => item.chapter.row.index), [2, 1, 3]);
});

// ---- Kept as an event ----

await test("a chapter kept as an event carries its year, on the line or not; with no setting it is undated as before", () => {
  const setting = { calendarId: "cal_fall", shift: 60 };
  const years = { "ch-2": 3 };
  const when = chapterWhen(row(2), years, setting, calendars);
  assert.deepEqual(when, { calendarId: "cal_fall", yearNum: 63, year: "" });
  const made = eventFromChapter(row(2), "cal_tides", "Chapter 2", when);
  assert.deepEqual(made.when, { calendarId: "cal_fall", yearNum: 63, year: "" });
  assert.notEqual(made.when, when, "its own copy");
  assert.equal(made.canon, "draft");
  assert.equal(made.fromChapter, "ch-2");
  assert.deepEqual(readSlice("events", [made]), [made], "the world's own reader keeps it whole");
  assert.equal(chapterWhen(row(1), years, setting, calendars), null, "no year, no date");
  assert.equal(chapterWhen(row(2), years, null, calendars), null);
  assert.equal(chapterWhen(row(2), years, { calendarId: "cal_gone", shift: 1 }, calendars), null);
  assert.deepEqual(eventFromChapter(row(2), "cal_tides", "Chapter 2", null).when, { calendarId: "cal_tides", yearNum: null, year: "" });
  assert.deepEqual(eventFromChapter(row(2), "cal_tides", "Chapter 2").when, { calendarId: "cal_tides", yearNum: null, year: "" });
});

// ---- Stored: the chapter's moment and the campaign's setting ----

saveWorldDoc(id, { ...getWorldDoc(id), calendars, events: [event("flood", 1301), event("coronation", 1302)] });
const calendar = getClock(id).calendar;
const startYear = clockYear(calendar, getClock(id).instant);
let first = "";
let second = "";

await test("a chapter closing records the clock's moment, and one closed without it has none", async () => {
  const old = closeChapterRow(ensureOpenChapter(id).id, { title: "Before moments were kept", summary: "An old chapter.", highlights: [], seqEnd: 10, clockLabel: "Greening 1" });
  assert.equal(old.closed.clockInstant, null);
  assert.equal(old.opened.clockInstant, null, "the open chapter has none yet");
  first = old.closed.id;
  const at = toInstant(calendar, { year: startYear + 1, month: 2, day: 3, hour: 9 });
  const closed = closeChapterRow(ensureOpenChapter(id).id, { title: "The Road to Saltmarsh", summary: "They reached the coast.", highlights: [], seqEnd: 20, clockLabel: "Greening 3", clockInstant: at });
  assert.equal(closed.closed.clockInstant, at);
  second = closed.closed.id;
  const answer = await call(chaptersRoute, "GET", undefined, { campaignId: id });
  assert.deepEqual(answer.json.chapters.map((chapter) => chapter.clockInstant), [null, at, null]);
});

await test("the story's lead reads the clock's years: no setting, the year now, and each chapter's year", async () => {
  const answer = await call(clockRoute, "GET", undefined, { campaignId: id });
  assert.equal(answer.status, 200, JSON.stringify(answer.json));
  assert.deepEqual(answer.json, { clockYears: null, year: startYear, chapterYears: { [second]: startYear + 1 } });
});

await test("setting it ties the clock's year to the world's, and the Timeline then places the chapter that has a year", async () => {
  const set = await call(clockRoute, "PUT", { calendarId: "cal_tides", clockYear: startYear, worldYear: 1301 }, { campaignId: id });
  assert.equal(set.status, 200, JSON.stringify(set.json));
  assert.deepEqual(set.json.clockYears, { calendarId: "cal_tides", shift: 1301 - startYear });
  assert.deepEqual(getClockYears(id), { calendarId: "cal_tides", shift: 1301 - startYear });
  const doc = getWorldDoc(id);
  const { placed, band } = placeChapters(chapterBand(listChapters(id), doc.events), set.json.chapterYears, set.json.clockYears, doc.calendars);
  assert.deepEqual(placed.map((entry) => [entry.row.id, entry.when.yearNum]), [[second, 1302]]);
  assert.deepEqual(band.map((entry) => entry.id), [first]);
  const line = timelineLine(sortEvents(doc.events, doc.calendars), placed, doc.calendars).map((item) => (item.kind === "event" ? item.event.id : "chapter"));
  assert.deepEqual(line, ["flood", "coronation", "chapter"]);
});

await test("a calendar the world does not have, a year that is no whole number, and an empty body are refused and change nothing", async () => {
  const before = getClockYears(id);
  for (const body of [{ calendarId: "cal_elsewhere", clockYear: 1, worldYear: 5 }, { calendarId: "cal_tides", clockYear: 1, worldYear: 5.5 }, { calendarId: "cal_tides", clockYear: 1 }, { calendarId: "cal_tides", clockYear: 1, worldYear: SHIFT_LIMIT + 1 }, {}, null]) {
    const answer = await call(clockRoute, "PUT", body, { campaignId: id });
    assert.equal(answer.status, 400, JSON.stringify(body));
    assert.equal(answer.json.error, "Name one of the world's calendars and a year in it.");
  }
  assert.deepEqual(getClockYears(id), before);
});

await test("only whoever runs the story reads or sets it: a player, the party's lead at a GM's table and a stranger are refused", async () => {
  const before = getClockYears(id);
  for (const who of [seat.player, seat.lead, seat.bare]) {
    world.signIn(who);
    for (const [method, body] of [["GET", undefined], ["PUT", { calendarId: "cal_fall", clockYear: 1, worldYear: 9 }], ["DELETE", undefined]]) {
      const answer = await call(clockRoute, method, body, { campaignId: id });
      assert.equal(answer.status, 403, `${who.username} ${method}`);
      assert.equal(JSON.stringify(answer.json).includes("shift"), false);
    }
  }
  assert.deepEqual(getClockYears(id), before);
  world.signIn(seat.assistant);
  assert.equal((await call(clockRoute, "GET", undefined, { campaignId: id })).status, 200, "the assistant GM runs the story too");
  world.signIn(seat.dm);
});

await test("the setting reads as none once its calendar is removed from the world, and stands again if the calendar returns", async () => {
  const doc = getWorldDoc(id);
  saveWorldDoc(id, { ...doc, calendars: [FALL] });
  assert.equal((await call(clockRoute, "GET", undefined, { campaignId: id })).json.clockYears, null);
  saveWorldDoc(id, doc);
  assert.deepEqual((await call(clockRoute, "GET", undefined, { campaignId: id })).json.clockYears, { calendarId: "cal_tides", shift: 1301 - startYear });
});

await test("the clock moving on changes the year now and no chapter's year; a rewind of the clock leaves the setting standing", async () => {
  const clock = getClock(id);
  setClockInstant(id, toInstant(calendar, { year: startYear + 3, month: 1, day: 1 }));
  const later = await call(clockRoute, "GET", undefined, { campaignId: id });
  assert.equal(later.json.year, startYear + 3);
  assert.deepEqual(later.json.chapterYears, { [second]: startYear + 1 });
  // What a turn's or a chapter's rewind restores is the clock's own column.
  setClock(id, clock);
  assert.deepEqual(getClockYears(id), { calendarId: "cal_tides", shift: 1301 - startYear });
  assert.equal(CAMPAIGN_SNAPSHOT_COLUMNS.includes("clock_years_json"), false, "a chapter rewind does not unsay it");
  assert.equal(OWNED_COLUMNS.campaigns.includes("clock_years_json"), false, "nor does a turn's");
});

await test("the setting is the campaign's own: a copy of the world, a bundle and a WorldForge file carry none", async () => {
  const other = createWorkshop(seat.dm.id, { title: "Where the world is copied" });
  copyWorldDoc(id, other.id, () => null);
  assert.deepEqual(getWorldDoc(other.id).calendars.map((entry) => entry.name), ["Tide Reckoning", "After the Fall"], "the calendars travel");
  assert.equal(getClockYears(other.id), null, "the tie to this table's clock does not");
  const bundle = worldForBundle(id, { npc: [], location: [], faction: [], lore: [] }, () => "");
  assert.equal(JSON.stringify(bundle).includes("shift"), false);
  const file = await call(exportRoute, "GET", undefined, { campaignId: id });
  assert.equal(file.status, 200);
  assert.equal(JSON.stringify(file.json).includes("shift"), false);
});

await test("untying it returns every chapter to the band", async () => {
  const cleared = await call(clockRoute, "DELETE", undefined, { campaignId: id });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.json.clockYears, null);
  assert.equal(getClockYears(id), null);
  const doc = getWorldDoc(id);
  const rows = chapterBand(listChapters(id), doc.events);
  assert.deepEqual(placeChapters(rows, cleared.json.chapterYears, cleared.json.clockYears, doc.calendars), { placed: [], band: rows });
  setClockYears(id, { calendarId: "cal_tides", shift: 4 });
  setClockYears(id, null);
  assert.equal(getClockYears(id), null);
});

await finish();
