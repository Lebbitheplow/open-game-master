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
const review = read("docs/localization/upgrades/v0.44.1/reused-published-ability-bindings.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 112);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 105);
assert.equal(new Set(review.entries.map(row => row.document)).size, 6);
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
const cache = new Map();
let liveFields = 0;
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english), `${row.slug}: every mechanical quantity remains`);
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ""), /[A-Za-z]{3,}/);
  const pair = `${row.ability}\0${row.english}`;
  const donor = registry[row.reusedFrom.registryKey];
  assert.equal(donor.sourceName, row.reusedFrom.sourceName);
  assert.equal(donor.sourceDocument, row.reusedFrom.sourceDocument);
  const approved = { name: row.russianName, desc: row.russian };
  assert.deepEqual(donor.abilities[pair], approved, "The exact already translated definition remains the single source of wording");
  assert.deepEqual(registry[row.registryKey].abilities[pair], approved);
  assert.equal(registry[row.registryKey].sourceName, row.name);
  assert.equal(registry[row.registryKey].sourceDocument, row.sourceTitle);
  assert.ok(["Open Gaming License", "ORC License"].includes(row.license));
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
  assert.equal(printedBlockDisplay(own, "ru"), own, "A borrowed ID cannot translate author text");
  if (getEntryDetail) {
    let actual = cache.get(row.slug);
    if (!actual) {
      const entry = getEntryDetail("monsters", row.slug);
      assert.equal(entry.name, row.name);
      assert.equal(entry.document, row.sourceTitle);
      actual = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
      assert.ok(actual);
      actual.source = { name: entry.name, document: entry.document };
      cache.set(row.slug, actual);
    }
    const [, field, index] = /^printed\.(\w+)\[(\d+)\]$/.exec(row.field);
    assert.equal(actual[field][index].name, row.ability);
    assert.equal(actual[field][index].desc, row.english);
    assert.equal(printedBlockDisplay(actual, "ru")[field][index].desc, row.russian);
    liveFields++;
  }
}
console.log(`Reused complete definitions: 112 new publication bindings, 105 creatures, six publications; full source identity, existing wording, quantities, original state, author boundaries and foreign locales passed. Actual public fields checked: ${liveFields}.`);
