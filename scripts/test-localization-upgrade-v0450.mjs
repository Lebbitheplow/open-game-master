// New release UI and roll-front changes must retain Russian display and
// the canonical English records. Other catalogs remain upstream inputs.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";

register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
for (const locale of ["fr", "es", "de", "zh"]) await import(`../src/lib/i18n/${locale}-catalog.ts`);
const { translate, isLocale } = await import("../src/lib/i18n/translate.ts");
const { displayText } = await import("../src/lib/i18n/display.ts");
const { WATCH_LINES, says, watchLineWords } = await import("../src/lib/dm/watch-line.ts");
const { dieParts, dieSaid, sheetTarget } = await import("../src/lib/roll-parts.ts");
const { rollWords } = await import("../src/lib/roll-words.ts");
const { pendingWords, rollCardLabel, rollToastLead, rollChronicleLead } = await import("../src/lib/roll-labels.ts");
const { APPEARANCE_THEMES, themeName, themeDescription } = await import("../src/lib/appearance-themes.ts");
const { LocaleProvider } = await import("../src/lib/locale.tsx");
const { StarOnGitHub } = await import("../src/components/StarOnGitHub.tsx");
const { localeTag } = await import("../src/lib/messages-logic.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const hash = text => createHash("sha256").update(text).digest("hex");
const review = read("docs/localization/upgrades/v0.45.0/ui-review.json");
// UI assertions remain pinned to their release; foreign files belong to
// the currently selected upstream and must match its independently verified hashes.
const selectedTag = read("docs/localization/upgrades/v0.45.0/validation-progress.json").upstreamTag;
const source = read(`docs/localization/upgrades/${selectedTag}/source-selection.json`);
assert.equal(read("package.json").version, selectedTag.slice(1));
const t = locale => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const slots = text => [...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map(match => match[1]).sort();
assert.equal(review.entries.length, 39);
for (const row of review.entries) {
  assert.equal(hash(row.english), row.englishSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.deepEqual(slots(row.russian), slots(row.english));
  assert.equal(translate("ru", row.english, row.context ? { context: row.context } : undefined), row.russian);
  assert.equal(translate("en", row.english, row.context ? { context: row.context } : undefined), row.english);
}
const license = review.entries.find(row => row.english.startsWith("A reader whose interface"));
assert.equal(displayText("ru", license.english), license.russian);
for (const [locale, expected] of Object.entries(source.foreignCatalogHashes)) {
  assert.equal(hash(fs.readFileSync(new URL(`../src/lib/i18n/${locale}.json`, import.meta.url))), expected, `${locale}: exact release catalog`);
}
const vars = { who: "Hero_Name: First", target: "Captain_Willow: on vs STR", targets: "Captain_Willow, Имя Two", source: "My authored source", spell: "My authored spell", leaving: "Name With' Apostrophe", count: 21 };
for (const english of Object.values(WATCH_LINES)) {
  const { say, line } = says(english, vars);
  const snapshot = JSON.stringify(say);
  const russian = watchLineWords(say, line, t("ru"));
  assert.match(russian, /[А-Яа-яЁё]/);
  assert.doesNotMatch(russian, /is about to|is casting|turn is ending|\{\w+\}/);
  for (const name of slots(english)) assert.ok(russian.includes(String(vars[name])), `Authored ${name} is preserved exactly`);
  for (const locale of ["en", "fr", "es", "de", "zh", "ru"]) {
    assert.ok(isLocale(locale));
    const text = watchLineWords(say, line, t(locale));
    assert.doesNotMatch(text, /\{\w+\}/);
    assert.equal(watchLineWords(null, "My own check toward Captain_Name.", t(locale)), "My own check toward Captain_Name.");
  }
  assert.equal(JSON.stringify(say), snapshot);
}
assert.equal(localeTag("ru"), "ru-RU");
assert.equal(localeTag("zh"), "zh-Hans");
const ruCatalog = read("src/lib/i18n/ru.json");
for (const theme of APPEARANCE_THEMES) {
  const expected = ruCatalog.contexts[theme.name]?.["appearance.theme"] ?? ruCatalog.contexts[theme.name]?.[`appearance.theme.${theme.id}`];
  assert.ok(expected, `${theme.id}: every shipped theme has a Russian name`);
  assert.equal(themeName(t("ru"), theme), expected, "The shared helper preserves an approved existing picker name and uses the per-ID catalog for subsequent themes");
  assert.match(themeName(t("ru"), theme), /[А-Яа-яЁё]/);
}
for (const id of ["galvanic", "noir", "manor", "ossuary"]) {
  const theme = APPEARANCE_THEMES.find(entry => entry.id === id);
  assert.ok(theme);
  assert.match(themeName(t("ru"), theme), /[А-Яа-яЁё]/);
  assert.equal(translate("ru", theme.name, { context: "appearance.theme" }), themeName(t("ru"), theme), "The existing picker context and the shared source-specific name agree");
  assert.match(themeDescription(t("ru"), theme), /[А-Яа-яЁё]/);
  assert.equal(themeName(t("en"), theme), theme.name);
}
const hero = { id: "hero", name: "Hero_Name: First" };
const other = { ...hero, id: "other" };
const parts = dieParts(dieSaid("plain", { from: { kind: "feature", name: "My own feature_name" } }), sheetTarget(hero));
const canonical = JSON.stringify(parts);
for (const locale of ["ru", "en", "fr", "es", "de", "zh"]) {
  const translator = t(locale);
  const detail = rollWords(translator, parts);
  const roll = { characterId: hero.id, kind: "custom", detail, reason: detail, parts, attacker: null, requestedBy: "dm" };
  const waiting = pendingWords(translator, roll, { kind: "sheet", id: hero.id });
  assert.ok(!waiting.includes(hero.name), "Structured front removes the matching ID once");
  assert.ok(pendingWords(translator, roll, { kind: "sheet", id: other.id }).includes(hero.name), "A matching name with another ID stays named");
  for (const format of [rollCardLabel, rollToastLead]) {
    const text = format(translator, roll, hero.name);
    assert.equal(text.split(hero.name).length - 1, 1);
    assert.ok(text.includes("My own feature_name"), "Spacing never rewrites an authored name");
  }
  assert.ok(rollChronicleLead(translator, roll, hero.name).includes(hero.name), "An unfronted cinematic line still names its roller");
  const legacy = { ...roll, parts: null, detail: "My custom feature_name toward Captain_Willow" };
  assert.ok(rollCardLabel(translator, legacy, hero.name).includes(legacy.detail));
}
assert.equal(JSON.stringify(parts), canonical);
for (const correction of read("docs/localization/upgrades/v0.45.0/term-corrections.json").entries) {
  const block = { source: { name: correction.sourceName, document: correction.sourceDocument }, traits: [{ name: correction.ability, desc: correction.english }], actions: [], reactions: [], legendary: [] };
  const before = JSON.stringify(block);
  const displayed = printedBlockDisplay(block, "ru").traits[0];
  assert.equal(displayed.desc, correction.russian);
  if (correction.field === "name") {
    if(correction.reasonKind === "published-random-table-index-not-anatomical-count") {
      const expected={"3 Claws":"3 Когти","4 Fangs":"4 Клыки","7 Porcupine Quills":"7 Иглы дикобраза"};
      assert.equal(correction.registryKey,"pack:menagerie:horde-demon-a5e");
      assert.equal(correction.sourceTable,"Varied Shapes");
      assert.equal(correction.sourceRoll,"1d10");
      assert.equal(correction.russianName,expected[correction.ability]);
      assert.equal(/^\d+/.exec(correction.russianName)[0],/^\d+/.exec(correction.ability)[0]);
    } else if(correction.reasonKind === "published-pech-mining-pick-not-ui-verb") {
      assert.ok(["pack:cc:pech", "pack:cc:pech-lithlord", "pack:cc:pech-stonemaster"].includes(correction.registryKey));
      assert.equal(correction.sourceDocument,"Creature Codex");
      assert.equal(correction.ability,"Pick");
      assert.equal(correction.previousRussianName,"Выбрать");
      assert.equal(correction.russianName,"Кирка");
    } else if(correction.reasonKind === "published-creature-tusk-anatomy") {
      assert.equal(correction.registryKey,"pack:cc:oliphaunt");
      assert.equal(correction.sourceName,"Oliphaunt");
      assert.equal(correction.sourceDocument,"Creature Codex");
      assert.equal(correction.ability,"Gore");
      assert.equal(correction.previousRussianName,"Рога");
      assert.equal(correction.russianName,"Бивни");
    } else {
      assert.equal(correction.ability, "Assassinate");
      assert.equal(correction.previousRussianName, "Убийство исподтишка");
      assert.equal(correction.russianName, "Ликвидация");
    }
    assert.equal(displayed.name, correction.russianName);
    assert.equal(correction.previousRussian, correction.russian, "The previously approved complete body is unchanged");
    assert.ok(read("docs/localization/rpg-glossary-ru.json").entries.some(entry => entry.english === correction.ability && entry.russian === displayed.name));
  } else {
    assert.equal(correction.field, undefined);
    if(correction.reasonKind === "published-creature-attack-reference") {
      assert.equal(correction.registryKey,"pack:cc:oliphaunt");
      assert.equal(correction.sourceName,"Oliphaunt");
      assert.equal(correction.sourceDocument,"Creature Codex");
      assert.equal(correction.ability,"Trampling Charge");
      assert.equal(correction.russian,correction.previousRussian.replace("«Бодание»","«Бивни»"));
    } else assert.match(correction.russian, /Мудрости \(Внимательность\)/);
  }
  for (const locale of ["en", "fr", "es", "de", "zh"]) assert.equal(printedBlockDisplay(block, locale), block);
  assert.equal(JSON.stringify(block), before);
}
const stream = await renderToReadableStream(createElement(LocaleProvider, { initialLocale: "ru", serverLocale: "ru" }, createElement(StarOnGitHub)));
await stream.allReady;
const star = await new Response(stream).text();
assert.match(star, /Поставить звезду на GitHub/);
assert.match(star, /target="_blank"/);
console.log(`v0.45.0 Russian UI: ${review.entries.length} translations, ${Object.keys(WATCH_LINES).length} watch templates, 4 themes, six locale switches, ID-based roll fronts, authored underscores, machine records and upstream catalog hashes passed.`);
