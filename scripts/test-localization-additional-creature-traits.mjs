import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const { translate, translatePlural } = await import("../src/lib/i18n/translate.ts");
await import("../src/lib/i18n/fr-catalog.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const review = read("docs/localization/upgrades/v0.44.1/additional-creature-traits-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(translate("ru", "Traits", { context: "workshop.bestiary.printed.traits" }), "Особенности");
assert.equal(translate("ru", "Traits"), "Расовые особенности", "The race editor keeps its existing label");
for (const locale of ["en", "fr"]) assert.equal(translate(locale, "Traits", { context: "workshop.bestiary.printed.traits" }), "Traits");
assert.equal(translate("ru", "Copied from {name} ({document}).", { context: "workshop.bestiary.printed.source", name: "Captain Moss", document: "Creature Codex" }), "Источник: Captain Moss (Creature Codex).");
for (const [total, noun] of [[1, "запись"], [2, "записи"], [5, "записей"], [21, "запись"]]) {
  assert.equal(translatePlural("ru", "{total} entry, {unrun} yours to run", "{total} entries, {unrun} yours to run", { count: total, total, unrun: 0 }), `${total} ${noun}; вручную: 0`, "The caption describes manual adjudication, not launching a program");
}
assert.equal(review.entries.length, 162);
assert.equal(review.entries.filter(row => row.ability === "Amphibious").length, 124);
assert.equal(review.entries.filter(row => row.ability === "Hold Breath").length, 38);
assert.equal(review.entries.filter(row => row.parameters.rule === "manual-complete-source").length, 4);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 162);
assert.equal(new Set(review.entries.map(row => row.document)).size, 7);
assert.deepEqual(review.unrecognized, [], "No remaining variant of these two exact traits in the reviewed publications is silently omitted");
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
let liveFields = 0;
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(row.russian.match(/\d+/g), row.english.match(/\d+/g));
  assert.doesNotMatch(row.russian, /[A-Za-z]{3,}/);
  assert.ok(["Open Gaming License", "ORC License"].includes(row.license));
  assert.equal(registry[row.registryKey].sourceName, row.name);
  assert.equal(registry[row.registryKey].sourceDocument, row.sourceTitle);
  assert.deepEqual(registry[row.registryKey].abilities[`${row.ability}\0${row.english}`], { name: row.russianName, desc: row.russian });
  const original = { name: row.ability, desc: row.english, engine: { kind: "source-rule", count: 3 } };
  const block = { source: { name: row.name, document: row.sourceTitle }, traits: [original], actions: [], reactions: [], legendary: [] };
  const frozen = JSON.stringify(block);
  const shown = printedBlockDisplay(block, "ru");
  assert.equal(shown.traits[0].name, row.russianName);
  assert.equal(shown.traits[0].desc, row.russian);
  assert.equal(shown.traits[0].engine, original.engine);
  assert.equal(JSON.stringify(block), frozen);
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(printedBlockDisplay(block, locale), block);
  const edited = { ...block, traits: [{ ...original, desc: `${original.desc} My conditional rule.` }] };
  assert.equal(printedBlockDisplay(edited, "ru").traits[0], edited.traits[0]);
  const own = { ...block, source: { name: row.name, document: "My own book", rulebook: row.registryKey } };
  assert.equal(printedBlockDisplay(own, "ru"), own);
  if (getEntryDetail) {
    const entry = getEntryDetail("monsters", row.slug);
    assert.equal(entry.name, row.name);
    assert.equal(entry.document, row.sourceTitle);
    const actual = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    assert.ok(actual);
    actual.source = { name: entry.name, document: entry.document };
    const index = Number(/^printed\.traits\[(\d+)\]$/.exec(row.field)[1]);
    assert.equal(actual.traits[index].name, row.ability);
    assert.equal(actual.traits[index].desc, row.english);
    assert.equal(printedBlockDisplay(actual, "ru").traits[index].desc, row.russian);
    liveFields++;
  }
}
const bySlug = slug => review.entries.find(row => row.slug === slug).russian;
assert.match(bySlug("siren-a5e"), /дышать и петь[^.]+под водой/);
assert.match(bySlug("giant-water-scorpion"), /1 час[^.]*\. [^.]+15 футов[^.]+хвост[^.]+дыхательную трубку/);
assert.match(bySlug("coastline-reaper"), /^Вне воды[^.]+30 минут/);
assert.match(bySlug("deep-one-hybrid-priest"), /с одинаковой лёгкостью/);
assert.match(bySlug("bukavac"), /до 20 минут/);
console.log(`Additional intrinsic traits: 162 complete source bindings (124 Amphibious, 38 Hold Breath), 162 creatures, seven publications, four full special variants; original data and foreign locales unchanged. Actual public fields checked: ${liveFields}.`);
