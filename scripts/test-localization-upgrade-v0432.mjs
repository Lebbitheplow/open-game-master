// Stable-upgrade Russian projections: whole source fields, shared names,
// source-qualified stat blocks and class readers without rewriting rules.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
const { displayRulesText } = await import("../src/lib/i18n/rules-display-logic.ts");
const { publishedClassRules } = await import("../src/lib/i18n/published-class-display-logic.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { contentName, classFeatureName } = await import("../src/lib/content/names.ts");
const { parseRulesBlocks } = await import("../src/lib/help/rules-text.ts");
const { ruleQuantities } = await import("./lib/localization-rule-quantities.mjs");
const { levelProgressionRows } = await import("../src/app/characters/builder/levelProgression.ts");
const { queryContentRows } = await import("./lib/read-content-fixture.mjs");
const { systemDisplayText } = await import("../src/lib/i18n/system-display-logic.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const hash = text => createHash("sha256").update(text).digest("hex");
const folder = "docs/localization/upgrades/v0.43.2/";
const display = read("src/lib/i18n/ru-display.json");
const shape = text => parseRulesBlocks(text).map(block => [block.kind, ...(block.kind === "list" ? [block.items.length] : block.kind === "table" ? [block.rows.map(line => line.split(/(?<!\\)\|/).length)] : [])]);

const ui = read(`${folder}ui-additions.json`).entries;
assert.equal(ui.length, 60);
for (const row of ui) {
  assert.equal(hash(row.english), row.englishSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(translate("ru", row.english), row.russian);
  const vars = Object.fromEntries([...row.english.matchAll(/\{([^}]+)\}/g)].map(([, key]) => [key, key === "at" ? 13 : key === "dice" ? "2d6+3" : "Имя Without Translation"]));
  const shown = translate("ru", row.english, vars);
  assert.ok(!shown.includes("{name}"));
  if (Object.values(vars).includes("Имя Without Translation")) assert.ok(shown.includes("Имя Without Translation"), "Interpolation never translates an author's name");
  for (const locale of ["en", "fr", "es", "de"]) {
    // Foreign catalog identity is pinned by the shared upgrade regression.
    assert.equal(typeof translate(locale, row.english, vars), "string");
  }
}
for (const [source, expected] of [
  ["O'Neil plays Искра Лесная for now, in Dr. Stone's place.", "O'Neil временно управляет персонажем Искра Лесная вместо игрока Dr. Stone."],
  ["Искра Лесная is back in O'Neil's hands.", "Управление персонажем Искра Лесная возвращено игроку O'Neil."],
  ["The session is over: Искра Лесная, Mira back in their own players' hands.", "Сессия завершена. Управление персонажами возвращено их владельцам: Искра Лесная, Mira."],
]) {
  assert.equal(systemDisplayText(source, "ru"), expected);
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(systemDisplayText(source, locale), source);
}
assert.equal(systemDisplayText("Mira plays the lute for now.", "ru"), "Mira plays the lute for now.");

const prose = read(`${folder}v2-additional-prose-review.json`);
assert.equal(prose.entries.length, 111);
for (const row of prose.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(display[row.english], row.russian);
  assert.equal(displayRulesText("ru", row.english, row.slug), row.russian, `${row.slug}/${row.field}: complete published field`);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(shape(row.russian), shape(row.english));
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ""), /[A-Za-z]{3,}/, `${row.slug}/${row.field}: no unreviewed English prose`);
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(displayRulesText(locale, row.english, row.slug), row.english);
  if (row.classContext?.subclass_of?.key === "a5e_marshal") assert.doesNotMatch(row.russian, /Командирск[а-я]* напор/);
}
const titles = read(`${folder}published-name-review.json`);
for (const row of titles.entries) if (row.classId) assert.equal(classFeatureName(row.classId, row.english, "ru"), row.russian);
assert.equal(classFeatureName("marshal", "Skirmisher", "ru"), "Застрельщик", "A5E's feature does not inherit the unrelated homonym");
assert.equal(classFeatureName("marshal", "Commanding Presence", "ru"), "Командное присутствие");

const creatures = read(`${folder}monster-name-review.json`);
assert.equal(creatures.entries.length, 1972);
assert.equal(creatures.entries.reduce((count, row) => count + row.sources.length, 0), 2295);
assert.equal(creatures.lateEntries.length, 2);
assert.equal(creatures.lateEntries.reduce((count, row) => count + row.sources.length, 0), 3);
for (const row of [...creatures.entries, ...creatures.lateEntries]) {
  assert.equal(hash(row.english), row.englishSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.doesNotMatch(row.russian, /[A-Za-z]/);
  assert.equal(contentName("monsters", row.english, "ru"), row.russian);
  for (const source of row.sources) {
    assert.ok(creatures.documents[source.document]);
    assert.equal(contentName("monsters", { name: source.name, slug: source.slug, source: "open5e" }, "ru"), row.russian);
    assert.equal(contentName("monsters", { name: source.name, slug: source.slug, source: "homebrew" }, "ru"), source.name);
    assert.equal(contentName("monsters", { name: source.name, slug: source.slug, source: "open5e" }, "en"), source.name);
  }
  if (/wyrmling/i.test(row.english)) assert.match(row.russian, /вирмлинг/i);
}

const matching = read(`${folder}exact-srd-projection-review.json`);
assert.equal(matching.entries.length, 765);
assert.equal(matching.sourceStructureRepairs.length, 3);
let printedCount = 0;
for (const row of matching.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  if (!row.review.structureRepair) assert.deepEqual(shape(row.russian), shape(row.english));
  else assert.ok(matching.sourceStructureRepairs.some(repair => repair.slug === row.slug && repair.sourceSha256 === row.sourceSha256 && repair.russianSha256 === row.russianSha256));
  if (!row.field.startsWith("printed.")) {
    assert.equal(displayRulesText("ru", row.english), row.russian);
    continue;
  }
  printedCount++;
  const source = { name: row.name, document: row.targetSource.title, rulebook: "aboleth" };
  const ability = { name: row.ability, desc: row.english, engine: { dice: "2d6+3" } };
  const block = { source, traits: [], actions: [ability], reactions: [], legendary: [] };
  const before = JSON.stringify(block);
  const shown = printedBlockDisplay(block, "ru");
  const corrections = read("docs/localization/upgrades/v0.45.0/term-corrections.json").entries.filter(value => value.sourceName === row.name && value.sourceDocument === row.targetSource.title && value.ability === row.ability && value.english === row.english && value.field === "name");
  assert.ok(corrections.length <= 1);
  if (corrections.length) {
    assert.equal(corrections[0].previousRussianName, row.russianName);
    assert.equal(corrections[0].previousRussian, row.russian);
    assert.equal(corrections[0].russian, row.russian);
    assert.equal(shown.actions[0].name, corrections[0].russianName);
  } else assert.equal(shown.actions[0].name, row.russianName);
  assert.equal(shown.actions[0].desc, row.russian);
  assert.equal(shown.actions[0].engine, ability.engine);
  assert.equal(JSON.stringify(block), before);
  const own = { ...block, source: { ...source, document: "An author's own book" } };
  assert.equal(printedBlockDisplay(own, "ru"), own, "A known page link cannot override an unrelated source document");
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(printedBlockDisplay(block, locale), block);
}
assert.equal(printedCount, 678);

const classProse = read("docs/localization/upgrades/v0.43.1/v2-class-prose-review.json");
for (const [slug, documentSlug] of [["marshal", "a5e-ag"], ["mechanist", "bfrd"]]) {
  const long = classProse.entries.filter(row => row.slug === slug).sort((a, b) => b.english.length - a.english.length)[0];
  const row = { slug, source: "open5e", documentSlug, data: { desc: "", features: [{ name: "Proficiencies", desc: "" }, { name: slug === "marshal" ? "Lessons of War" : "Augmentation Effects", desc: long.english }] } };
  const before = JSON.stringify(row);
  assert.ok(publishedClassRules(row, "ru").includes(long.russian), "The complete longest source field reaches the class reader");
  assert.equal(JSON.stringify(row), before);
  assert.equal(publishedClassRules({ ...row, source: "homebrew" }, "ru"), null);
  assert.equal(publishedClassRules({ ...row, documentSlug: "another-book" }, "ru"), null);
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(publishedClassRules(row, locale), null);
  const input = { classId: slug, subclass: "", level: 2, baseAbilities: null, asiSlotLevels: [], asiChoices: [] };
  const sourceRows = levelProgressionRows(input);
  const ruRows = levelProgressionRows(input, (key, vars) => translate("ru", key, vars), "ru");
  assert.deepEqual(ruRows.map(row => row.features), sourceRows.map(row => row.features), "Canonical feature names and style selections are retained");
  for (const level of ruRows) assert.deepEqual(level.featureLabels, level.features.map(name => classFeatureName(slug, name, "ru")));
}

let actualPackFields = 0;
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), creatures.publicPackSha256, "The complete published-pack check must use the reviewed exact source");
  for (const slug of ["marshal", "mechanist"]) {
    const [row] = queryContentRows("SELECT slug,name,document_slug,data_json FROM classes WHERE slug = ?", slug);
    const entry = { ...row, source: "open5e", documentSlug: row.document_slug, data: JSON.parse(row.data_json) };
    const before = JSON.stringify(entry);
    const shown = publishedClassRules(entry, "ru");
    for (const feature of entry.data.features) if (feature.desc?.trim()) {
      const sourceRepairs=read('src/lib/i18n/published-class-source-repairs-ru.json');
      const repair=sourceRepairs.find(repair=>repair.sourceSlug===slug&&repair.features.some(row=>JSON.stringify(row)===JSON.stringify(feature)));
      assert.ok(shown.includes(repair?.replacement.desc??displayRulesText('ru',feature.desc,slug)),`${slug}: every complete supplied field or its exact reviewed source recovery`);
      actualPackFields++;
    }
    assert.equal(JSON.stringify(entry), before);
  }
  assert.equal(actualPackFields, 49);
}
console.log(`Stable Russian upgrade: ${ui.length} UI/roll captions, ${prose.entries.length} complete fields, ${creatures.entries.length} creature names, ${matching.entries.length} exact SRD projections, ${printedCount} additional printed abilities; ${actualPackFields} actual class fields checked; canonical commands/data and foreign locales retained.`);
