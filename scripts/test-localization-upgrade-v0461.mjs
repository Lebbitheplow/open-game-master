import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { uiInventory } from "./lib/localization-ui-inventory.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
for (const locale of ["fr", "es", "de", "zh", "tr"]) await import(`../src/lib/i18n/${locale}-catalog.ts`);
const { translate, translatePlural, builderSpeaks } = await import("../src/lib/i18n/translate.ts");
const { realmLabel, realmKindOptions, crossingKindOptions, crossingMiles, climateOptions } = await import("../src/app/campaigns/[campaignId]/realmWords.ts");
const { realmErrorDisplay } = await import("../src/lib/i18n/realm-display-logic.ts");
const { readiedDisplayLine, gmTableErrorDisplay } = await import("../src/lib/i18n/gm-tracker-display-logic.ts");
const { READIED_WORDS } = await import("../src/lib/dm/readied-kinds.ts");
const { readiedLine } = await import("../src/lib/dm/gm-tracker-logic.ts");
const { crossingRefusal } = await import("../src/lib/realms/realm-logic.ts");
const read = file => JSON.parse(fs.readFileSync(new URL("../" + file, import.meta.url)));
const hash = input => createHash("sha256").update(input).digest("hex");
const selection = read("docs/localization/upgrades/v0.46.1/source-selection.json");
const ru = read("src/lib/i18n/ru.json"), display = read("src/lib/i18n/ru-display.json");
assert.equal(selection.upstreamTag, "v0.46.1");
assert.equal(selection.upstreamCommit, "fe90c2c49e160ef526ebe71b1b4d4254f9416559");
assert.equal(selection.prerelease, true);
assert.equal(read("package.json").version, "0.46.1");
for (const [locale, expected] of Object.entries(selection.foreignCatalogHashes)) {
  assert.equal(hash(fs.readFileSync(new URL(`../src/lib/i18n/${locale}.json`, import.meta.url))), expected, `${locale}: exact upstream bytes`);
}
// Every previously approved key/value tuple survives, including contexts and
// every plural form. The independent fingerprints also work in shallow clones.
const baseline = read("scripts/fixtures/localization/catalog-baseline-v0460.json");
for (const part of ["messages", "plurals"]) {
  const actual = new Set(Object.entries(ru[part]).map(([key, value]) => hash(JSON.stringify([part, key, value]))));
  for (const expected of baseline[part]) assert.ok(actual.has(expected), part + ": approved tuple must survive");
}
const contexts = new Set(Object.entries(ru.contexts).flatMap(([key, values]) => Object.entries(values).map(([context, value]) => hash(JSON.stringify(["contexts", key, context, value])))));
for (const expected of baseline.contexts) assert.ok(contexts.has(expected), "approved context must survive");
assert.deepEqual([baseline.messages.length, baseline.plurals.length, baseline.contexts.length], [12935, 286, 3172]);

const t = locale => Object.assign((key, vars) => translate(locale, key, vars), { locale });
let reviewed = 0, pluralChecks = 0, optionChecks = 0, authoredChecks = 0;
for (const row of read("docs/localization/upgrades/v0.46.1/ui-additions.json").rows) {
  if (!row.russian) continue;
  if (typeof row.russian === "string") {
    assert.equal(translate("ru", row.english, row.context ? { context: row.context } : undefined), row.russian);
    assert.match(row.russian, /[А-Яа-яЁё]/);
  } else {
    assert.deepEqual(ru.plurals[row.english + "\0" + row.other], row.russian);
  }
  reviewed++;
}
const paths = new Set([...selection.upstreamDeltaFiles,
  "src/lib/i18n/realm-display-logic.ts", "src/lib/i18n/gm-tracker-display-logic.ts"]);
const technical = new Set(["XXXX-XXXX-XXXX-XXXX", "ODM-XXXXXXXXXX", "docker compose logs", "esc", "Document de Référence du Système 5.1", "Open5e", " npm run setup"]);
const branches = new Set(["{miles} miles"]); // non-Russian branch of crossingMiles, tested below
const uncovered = uiInventory().filter(row => paths.has(row.file) && !technical.has(row.english) && !branches.has(row.english) &&
  !(row.other ? ru.plurals[row.english + "\0" + row.other] : row.context ? ru.contexts[row.english]?.[row.context] ?? ru.messages[row.english] : ru.messages[row.english] ?? display[row.english]));
assert.deepEqual(uncovered, [], "every new or changed upstream UI binding has Russian copy");
for (const locale of ["ru", "en", "fr", "es", "de", "zh", "tr"]) {
  const words = t(locale);
  assert.equal(realmLabel(words, { id: "", name: "" }), locale === "ru" ? "Основной реалм" : translate(locale, "Home", { context: "realm.home" }));
  for (const name of ["Home", "The Ashlands", "Реалм Капитана Ивы", 'World {name} · 雪: "A. B."']) {
    assert.equal(realmLabel(words, { id: "own", name }), name); authoredChecks++;
  }
  for (const options of [realmKindOptions(words), crossingKindOptions(words), climateOptions(words)]) {
    for (const option of options) {
      assert.equal(typeof option.value, "string");
      if (locale === "ru") assert.match(option.label + (option.hint ?? ""), /[А-Яа-яЁё]/);
      optionChecks++;
    }
  }
  for (const [count, noun] of [[1,"миля"],[2,"мили"],[5,"миль"],[11,"миль"],[21,"миля"],[22,"мили"],[25,"миль"],[1.5,"мили"]]) {
    const shown = crossingMiles(words, locale, count);
    assert.equal(shown, locale === "ru" ? `${count} ${noun}` : translate(locale, "{miles} miles", { miles: count })); pluralChecks++;
  }
  for (const holds of Object.keys(READIED_WORDS)) {
    const held = { holds, trigger: 'когда Captain_Willow скажет "Hide" · 雪' }, before = JSON.stringify(held);
    const shown = readiedDisplayLine(held, locale);
    assert.ok(shown.endsWith(held.trigger));
    if (locale === "ru") assert.match(shown.slice(0, -held.trigger.length), /[А-Яа-яЁё]/);
    else assert.equal(shown, readiedLine(held));
    assert.equal(JSON.stringify(held), before); authoredChecks++;
  }
}
assert.equal(builderSpeaks("ru"), true); assert.equal(builderSpeaks("tr"), true);
for (const count of [0,1,2,5,11,21,22,25,101]) {
  for (const [one, other] of [["{count} visible pin", "{count} visible pins"], ["{count} visible region", "{count} visible regions"]]) {
    const shown = translatePlural("ru", one, other, { count }); assert.match(shown, /[А-Яа-яЁё]/); assert.ok(shown.includes(String(count))); pluralChecks++;
  }
}
for (const error of [crossingRefusal([], "road", "x", "x"), "The home realm cannot be removed.", "A realm needs a name.", "Both ends of a crossing must be realms of this campaign.", "3 place(s) still lie in it; move them to another realm first.", 'There is already a realm called My own Realm · 雪.']) {
  assert.notEqual(realmErrorDisplay(error, "ru"), error);
  for (const locale of ["en", "fr", "tr"]) assert.equal(realmErrorDisplay(error, locale), error);
}
assert.ok(realmErrorDisplay('There is already a realm called My own Realm · 雪.', "ru").includes("My own Realm · 雪"));
assert.equal(gmTableErrorDisplay("A timer runs from 5 seconds to an hour.", "ru"), "Продолжительность таймера: от 5 с до часа.");
for (const raw of ["My own Realm", "Авторская запись: Hide", 'There is already a realm called X. Extra authored sentence', "", "Unknown response · 雪"]) {
  assert.equal(realmErrorDisplay(raw, "ru"), raw); authoredChecks++;
}
console.log(JSON.stringify({ tag: "v0.46.1", reviewed, pluralChecks, optionChecks, authoredChecks, newUiCoverage: "complete", foreignCatalogsUnmodified: Object.keys(selection.foreignCatalogHashes).length }));
