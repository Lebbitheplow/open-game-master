import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const review = read("docs/localization/upgrades/v0.44.1/complete-trait-projection-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 887);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 697);
assert.equal(new Set(review.entries.map(row => row.document)).size, 7);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 15);
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256, "Only the pinned public release pack is accepted");
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
const cached = new Map();
let liveFields = 0;
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(row.russian.match(/\d+/g), row.english.match(/\d+/g));
  assert.doesNotMatch(row.russian, /[A-Za-z]{3,}/);
  assert.ok(["Open Gaming License", "ORC License"].includes(row.license));
  const record = registry[row.registryKey];
  assert.equal(record.sourceName, row.name);
  assert.equal(record.sourceDocument, row.sourceTitle);
  assert.deepEqual(record.abilities[`${row.ability}\0${row.english}`], { name: row.russianName, desc: row.russian });
  const original = { name: row.ability, desc: row.english, engine: { kind: "source-rule", count: 3 } };
  const block = { source: { name: row.name, document: row.sourceTitle }, traits: [original], actions: [], reactions: [], legendary: [] };
  const before = JSON.stringify(block);
  const shown = printedBlockDisplay(block, "ru");
  assert.equal(shown.traits[0].name, row.russianName);
  assert.equal(shown.traits[0].desc, row.russian);
  assert.equal(shown.traits[0].engine, original.engine);
  assert.equal(JSON.stringify(block), before, "Rules, counters and saved English prose are unchanged");
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(printedBlockDisplay(block, locale), block);
  const edited = { ...block, traits: [{ ...original, desc: `${original.desc} My conditional rule.` }] };
  assert.equal(printedBlockDisplay(edited, "ru").traits[0], edited.traits[0], "No partial translation of an edited field");
  const own = { ...block, source: { name: row.name, document: "My own book", rulebook: "aboleth" } };
  assert.equal(printedBlockDisplay(own, "ru"), own, "A borrowed page ID is not a publication identity");
  if (getEntryDetail) {
    let actual = cached.get(row.slug);
    if (!actual) {
      const entry = getEntryDetail("monsters", row.slug);
      assert.equal(entry.name, row.name);
      assert.equal(entry.document, row.sourceTitle);
      actual = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
      assert.ok(actual);
      actual.source = { name: entry.name, document: entry.document };
      cached.set(row.slug, actual);
    }
    const [, field, index] = /^printed\.(\w+)\[(\d+)\]$/.exec(row.field);
    assert.equal(actual[field][index].name, row.ability);
    assert.equal(actual[field][index].desc, row.english);
    assert.equal(printedBlockDisplay(actual, "ru")[field][index].desc, row.russian);
    liveFields++;
  }
}
console.log(`Complete source-qualified traits: 887 fields, 697 creatures, 15 titles, 7 publications; whole-field/source identity, quantities, original-state preservation and all foreign-locale identities passed. Actual pinned public fields checked: ${liveFields}.`);
