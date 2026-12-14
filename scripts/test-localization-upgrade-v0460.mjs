// The explicitly requested beta keeps the completed Russian catalogs and
// localizes its new surfaces without rewriting engine or authored records.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
for (const locale of ["fr", "es", "de", "zh"]) await import(`../src/lib/i18n/${locale}-catalog.ts`);
const { translate } = await import("../src/lib/i18n/translate.ts");
const { APPEARANCE_THEMES, themeName, themeDescription, isAppearanceTheme } = await import("../src/lib/appearance-themes.ts");
const { dmCatalogResultDisplay } = await import("../src/lib/i18n/dm-catalog-display-logic.ts");
const { describeAdjudicationResult } = await import("../src/lib/dm/catalog-result.ts");
const { defaultClock, toInstant, describeInstant } = await import("../src/lib/dm/calendar.ts");
const { displayInstant } = await import("../src/lib/i18n/calendar-display-logic.ts");
const { skyMomentAt, sunLight } = await import("../src/lib/dm/sun-logic.ts");
const read = file => JSON.parse(fs.readFileSync(new URL("../" + file, import.meta.url)));
const hash = value => createHash("sha256").update(value).digest("hex");
const t = locale => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const selection = read("docs/localization/upgrades/v0.46.0/source-selection.json");
assert.equal(selection.upstreamTag, "v0.46.0");
assert.equal(selection.upstreamCommit, "f3d6e765ebacc1a9c282caf24cd0a8895b687cd4");
assert.equal(selection.prerelease, true);
assert.equal(selection.userExplicitlyRequestedPrerelease, true);
const current = read(`docs/localization/upgrades/${read("docs/localization/upgrades/v0.45.0/validation-progress.json").upstreamTag}/source-selection.json`);
assert.equal(read("package.json").version, current.upstreamTag.slice(1));
for (const [locale, expected] of Object.entries(current.foreignCatalogHashes)) {
  assert.equal(hash(fs.readFileSync(new URL(`../src/lib/i18n/${locale}.json`, import.meta.url))), expected, `${locale}: exact upstream bytes`);
}
const review = read("docs/localization/upgrades/v0.46.0/ui-additions.json");
assert.equal(review.entries.length, 6);
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(translate("ru", row.english, row.context ? { context: row.context } : undefined), row.russian);
  assert.equal(translate("en", row.english, row.context ? { context: row.context } : undefined), row.english);
  assert.match(row.russian, /[А-Яа-яЁё]/);
}
let themeChecks = 0;
for (const id of ["mecha", "meltdown"]) {
  const theme = APPEARANCE_THEMES.find(row => row.id === id);
  assert.ok(theme); assert.equal(isAppearanceTheme(id), true);
  for (const locale of ["ru", "en", "fr", "es", "de", "zh"]) {
    assert.notEqual(themeName(t(locale), theme), "");
    if (locale === "ru") {
      assert.match(themeName(t(locale), theme), /[А-Яа-яЁё]/);
      assert.doesNotMatch(themeName(t(locale), theme) + themeDescription(t(locale), theme), /[A-Za-z]{3,}/);
    } else if (locale === "en") {
      assert.equal(themeName(t(locale), theme), theme.name);
      assert.equal(themeDescription(t(locale), theme), theme.description);
    }
    themeChecks++;
  }
}
const retained = "The objectives sent were not whole lines, so the quest keeps the steps it had.";
let questChecks = 0, authorGuards = 0;
for (const title of ["Поиск скипетра", "Captain_Willow · Scepter of Lust", 'Два предмета: "Меч" и «Щит» {title}']) {
  const quest = { id: "synthetic-quest", title, status: "active", objectives: [{ id: "goal-1", text: "Авторская цель · My own objective", done: true }] };
  const existing = `"${title}" was already in the log, so it was updated rather than added again.`;
  for (const note of [retained, existing, `${existing} ${retained}`]) {
    const result = { ok: true, quest, note }, frozen = JSON.stringify(result);
    for (const locale of ["ru", "en", "fr"]) {
      const shown = dmCatalogResultDisplay("set_quest", result, locale);
      if (locale === "ru") {
        assert.notEqual(shown.note, note);
        assert.strictEqual(shown.quest, quest);
        if (note !== retained) assert.ok(shown.note.includes(title));
        const lines = describeAdjudicationResult(shown, t(locale));
        assert.ok(lines.some(line => line.text === shown.note), "The actual console formatter retains the whole translated note");
        assert.doesNotMatch(shown.note.replace(title, ""), /objectives sent|already in the log|updated rather/);
      } else assert.strictEqual(shown, result);
      assert.equal(JSON.stringify(result), frozen);
      questChecks++;
    }
    for (const changed of [
      { ...result, ok: false }, { ...result, quest: undefined },
      { ...result, quest: { ...quest, title: "Different authored title" }, note: existing },
      { ...result, note: note + " My own added sentence." },
      { ...result, note: "Моё пояснение · My own explanation" },
    ]) {
      assert.strictEqual(dmCatalogResultDisplay("set_quest", changed, "ru"), changed);
      authorGuards++;
    }
    assert.strictEqual(dmCatalogResultDisplay("my_own_tool", result, "ru"), result); authorGuards++;
  }
}
for (const value of [null, "My own text", [], 4, { ok: true, note: retained }]) {
  assert.strictEqual(dmCatalogResultDisplay("set_quest", value, "ru"), value); authorGuards++;
}
const clock = defaultClock(), frozen = JSON.stringify(clock);
let calendarChecks = 0;
for (const month of [1, 4, 7, 10]) for (const hour of [4, 5, 6, 7, 8, 16, 17, 18, 19, 20, 21, 22]) {
  const instant = toInstant(clock.calendar, { year: 1, month, day: 1, hour });
  const sky = skyMomentAt(clock.calendar, instant), light = sunLight(sky);
  for (const locale of ["ru", "en", "fr"]) {
    const label = displayInstant(locale, clock.calendar, instant);
    if (locale === "ru") assert.doesNotMatch(label, /year|morning|winter|spring|summer|autumn/);
    else assert.equal(label, describeInstant(clock.calendar, instant));
    assert.equal(sunLight(skyMomentAt(clock.calendar, instant)), light, "Locale never changes the seasonal lighting rule");
    calendarChecks++;
  }
}
assert.equal(JSON.stringify(clock), frozen);
assert.equal(sunLight(skyMomentAt(clock.calendar, toInstant(clock.calendar, { month: 1, day: 1, hour: 19 }))), "dark");
assert.equal(sunLight(skyMomentAt(clock.calendar, toInstant(clock.calendar, { month: 7, day: 1, hour: 19 }))), "bright");
console.log(JSON.stringify({ tag: "v0.46.0", newBindings: 6, themeChecks, questChecks, authorGuards, calendarChecks, canonicalAndSavedDataUnchanged: true, privateProvidersUsed: false }));
