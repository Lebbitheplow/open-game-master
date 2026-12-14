import assert from "node:assert/strict";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
await import("../src/lib/i18n/fr-catalog.ts");
const engine = await import("../src/lib/dm/calendar.ts");
const { calendarLabel, calendarName, displayDate, displayInstant, durationLabel } = await import("../src/lib/i18n/calendar-display-logic.ts");
const { timeSystemNote } = await import("../src/lib/i18n/time-notes-logic.ts");
const clock = engine.defaultClock();
const before = JSON.stringify(clock);
const calendar = clock.calendar;
const english = engine.describeInstant(calendar, clock.instant);
assert.equal(english, "Midweek, Greening 1, year 1 (08:00), morning, spring");
assert.equal(displayInstant("ru", calendar, clock.instant), "Середина недели, 1 Зеленения, год 1 (08:00), утро, весна");
assert.equal(displayInstant("en", calendar, clock.instant), english);
assert.equal(displayInstant("fr", calendar, clock.instant), english, "The Russian projection does not add a foreign date format");
assert.equal(displayDate("ru", engine.GENERIC_CALENDAR, 0), "1 Первого месяца, год 1 (00:00)");
assert.equal(displayDate("ru", engine.DAYCOUNT_CALENDAR, 0), "День 1, год 1 (00:00)");
for (const preset of engine.CALENDAR_PRESETS) {
  for (let month = 1; month <= preset.months.length; month++) {
    for (const hour of [0, 4, 8, 12, 15, 19, 23]) {
      const instant = engine.toInstant(preset, { month, day: 1, hour });
      assert.equal(displayInstant("en", preset, instant), engine.describeInstant(preset, instant));
      assert.doesNotMatch(displayInstant("ru", preset, instant), /\b(?:year|morning|midday|afternoon|evening|night|winter|spring|summer|autumn|Month|Greening|Midweek)\b/);
      assert.equal(displayInstant("fr", preset, instant), engine.describeInstant(preset, instant), "Foreign calendar sections keep upstream source display");
    }
  }
}
for (const locale of ["ru", "en", "fr"]) {
  for (const date of [
    { month: 3, day: 31, hour: 23, minute: 59 }, { month: 4, day: 1 },
    { month: 6, day: 30, hour: 23, minute: 59 }, { month: 7, day: 1 },
    { month: 12, day: 30, hour: 23, minute: 59 }, { year: 2, month: 1, day: 1 },
  ]) {
    const instant = engine.toInstant(calendar, date);
    const stored = engine.describeInstant(calendar, instant);
    assert.equal(calendarLabel(locale, stored, calendar), displayInstant(locale, calendar, instant), "Old snapshots and new structured dates agree");
    assert.equal(calendarLabel(locale, engine.formatDate(calendar, instant), calendar), displayDate(locale, calendar, instant));
    const text = timeSystemNote(locale, `The party travels for 4 hours: Путь к Забытому гроту Элдор. It is now ${stored}.`, calendar);
    assert.ok(text.includes("Путь к Забытому гроту Элдор"));
    assert.ok(text.includes(displayInstant(locale, calendar, instant)));
    if (locale === "ru") assert.doesNotMatch(text, /The party|It is now|year|morning|winter|spring|summer|autumn|hours/);
  }
}
for (const [count, ending] of [[0,"часов"],[1,"час"],[2,"часа"],[4,"часа"],[5,"часов"],[11,"часов"],[21,"час"],[22,"часа"],[25,"часов"],[101,"час"]]) {
  assert.equal(durationLabel("ru", `${count} hours`), `${count} ${ending}`);
}
for (const [unit, forms] of [["minute",["минута","минуты","минут"]],["day",["день","дня","дней"]],["week",["неделя","недели","недель"]]]) {
  for (const [count,index] of [[1,0],[2,1],[5,2],[11,2],[21,0],[22,1]]) assert.equal(durationLabel("ru", `${count} ${unit}s`), `${count} ${forms[index]}`);
}
assert.equal(durationLabel("fr", "2 hours"), "2 hours", "Foreign chat uses upstream translateDuration, not the Russian plural helper");
assert.equal(durationLabel("en", "1 hour"), "1 hour");
const custom = { ...calendar, id: "custom", name: "Greening", weekdays: ["Midweek"], months: calendar.months.map(month => ({ ...month, name: "Greening" })), yearSuffix: "After the Fall", moons: [{ name: "Red Moon", cycleDays: 28, offset: 6 }], festivals: [{ month: 4, day: 1, name: "Bloom" }] };
const customLabel = displayInstant("ru", custom, clock.instant);
assert.ok(customLabel.includes("Midweek") && customLabel.includes("Greening") && customLabel.includes("After the Fall") && customLabel.includes("Red Moon") && customLabel.includes("Bloom"), customLabel);
assert.equal(calendarName("ru", custom, "calendar", "Greening"), "Greening");
const commas = { ...custom, weekdays: ["Midweek, spring"], months: custom.months.map(month => ({ ...month, name: "Greening, winter" })), moons: [{ name: "Red Moon, spring", cycleDays: 28, offset: 6 }], festivals: [{ month: 4, day: 1, name: "Bloom, autumn" }] };
const commaLabel = displayInstant("ru", commas, clock.instant);
for (const name of ["Midweek, spring", "Greening, winter", "Red Moon, spring", "Bloom, autumn"]) assert.ok(commaLabel.includes(name), `Preserve the whole authored name: ${name}: ${commaLabel}`);
assert.equal(calendarLabel("ru", "An author's date with no engine format", calendar), "An author's date with no engine format");
assert.equal(timeSystemNote("ru", "A player says: The party travels for 4 hours.", calendar), "A player says: The party travels for 4 hours.");
for (const template of ["The party takes a short rest (1 hour)", "The party takes a long rest (8 hours)", "Inside the genie's vessel, the party takes a short rest (10 minutes)", "2 days pass: Ждём у ворот", "1 week of downtime passes"]) {
  const raw = `${template}. It is now ${english}.`;
  for (const locale of ["ru", "en", "fr"]) {
    const result = timeSystemNote(locale, raw, calendar);
    assert.ok(result.includes(displayInstant(locale, calendar, clock.instant)));
    if (locale === "ru") assert.doesNotMatch(result, /The party|It is now|passes|hours|minutes|days|week/);
    if (locale === "en") assert.equal(result, raw);
  }
}
assert.equal(JSON.stringify(clock), before, "Localization never mutates the clock or its calendar");
const { campaignReducer, INITIAL_CAMPAIGN_STATE } = await import("../src/app/campaigns/[campaignId]/useCampaignStream.ts");
const state = { ...INITIAL_CAMPAIGN_STATE, campaign: { id: "calendar-fixture", clock } };
const changed = { ...clock, calendar: custom };
const afterEvent = campaignReducer(state, { type: "event", eventType: "clock_changed", payload: { clock: changed }, seq: 1 });
assert.equal(afterEvent.campaign.clock.calendar.id, "custom", "An open campaign follows the new calendar's origin");
assert.equal(state.campaign.clock.calendar.id, "seasons", "The stream leaves the previous state untouched");
// Foreign chat's existing upstream translators remain in place. Their
// actual French catalog says Tridi/Verdoiement/an, never the extensions
// Verdure/année previously added by the initial Russian package.
const { translateCalendarDate, translateDuration } = await import("../src/app/campaigns/[campaignId]/MessageParts.tsx");
const { translate } = await import("../src/lib/i18n/translate.ts");
const french = Object.assign((key, vars) => translate("fr", key, vars), { locale: "fr" });
assert.equal(translateCalendarDate(french, english), "Tridi, Verdoiement 1, an 1 (08:00), matin, printemps");
assert.equal(translateDuration(french, "2 hours"), "2 heures");
for (const locale of ["en", "fr", "es", "de"]) {
  assert.equal(calendarName(locale, calendar, "month", "Greening"), "Greening");
  assert.equal(calendarLabel(locale, english, calendar), english);
  const raw = `The party travels for 4 hours. It is now ${english}.`;
  assert.equal(timeSystemNote(locale, raw, calendar), raw, "Foreign narration keeps the upstream display path");
}
console.log("Calendar snapshots, authored names, ru/en/fr, time-unit inflection, travel/rest/wait templates and day/month/year/season boundaries pass.");
