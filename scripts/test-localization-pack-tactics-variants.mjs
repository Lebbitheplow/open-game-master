import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { createRequire, register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const { parseRulesBlocks } = await import("../src/lib/help/rules-text.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const hash = text => createHash("sha256").update(text).digest("hex");
const review = read("docs/localization/upgrades/v0.44.1/pack-tactics-variants-review.json");
const prior = read("docs/localization/upgrades/v0.44.1/supplemental-published-traits-review.json").entries.find(row => row.ability === "Pack Tactics");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
assert.equal(review.entries.length, 41);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 41);
assert.equal(Object.keys(review.documents).length, 6);
assert.deepEqual(review.counts.byRule, { "complete-pack-tactics-source-alias": 19, "complete-pack-tactics-compact": 19, "complete-pack-tactics-species-neighbor": 1, "complete-pack-tactics-capable-ally": 2 });
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
let liveFields = 0;
for (const row of review.entries) {
  assert.equal(row.ability, "Pack Tactics");
  assert.equal(row.russianName, prior.russianName);
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(parseRulesBlocks(row.russian).map(block => block.kind), parseRulesBlocks(row.english).map(block => block.kind));
  assert.doesNotMatch(row.russian, /[a-z]{3,}/i);
  if (row.parameters.rule === "complete-pack-tactics-source-alias") assert.equal(row.russian, prior.russian, "Approved shared wording is reused without rewriting the existing translation");
  if (row.parameters.rule === "complete-pack-tactics-compact") {
    assert.match(row.russian, /хотя бы 1.*5 футов.*не является недееспособным/);
  }
  if (row.parameters.rule === "complete-pack-tactics-capable-ally") {
    assert.match(row.russian, /5 футов.*способен атаковать/);
    assert.doesNotMatch(row.russian, /недееспособн/);
  }
  if (row.parameters.rule === "complete-pack-tactics-species-neighbor") {
    assert.equal(row.slug, "burrowling");
    assert.match(row.russian, /рядом.*другим норником, способным атаковать/);
    assert.doesNotMatch(row.russian, /союзник|недееспособн|5/, "Adjacent same-species attacker is not replaced by a five-foot generic ally template");
  }
  const record = registry[row.registryKey];
  assert.equal(record.sourceName, row.name);
  assert.equal(record.sourceDocument, row.sourceTitle);
  assert.deepEqual(record.abilities[`${row.ability}\0${row.english}`], { name: row.russianName, desc: row.russian });
  const original = { name: row.ability, desc: row.english, engine: { kind: "source-rule", uses: 3 } };
  const block = { source: { name: row.name, document: row.sourceTitle }, traits: [original], actions: [], reactions: [], legendary: [] };
  const before = JSON.stringify(block);
  const shown = printedBlockDisplay(block, "ru").traits[0];
  assert.equal(shown.name, row.russianName);
  assert.equal(shown.desc, row.russian);
  assert.equal(shown.engine, original.engine);
  assert.equal(JSON.stringify(block), before);
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(printedBlockDisplay(block, locale), block);
  const custom = { ...block, source: { name: row.name, document: "My own book" } };
  assert.equal(printedBlockDisplay(custom, "ru"), custom);
  const edited = { ...block, traits: [{ ...original, desc: `${original.desc} My additional rule.` }] };
  assert.equal(printedBlockDisplay(edited, "ru").traits[0], edited.traits[0]);
  if (getEntryDetail) {
    const entry = getEntryDetail("monsters", row.slug);
    assert.equal(entry.name, row.name);
    assert.equal(entry.document, row.sourceTitle);
    const actual = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    const [, section, index] = /^printed\.(traits|actions)\[(\d+)\]$/.exec(row.field);
    assert.equal(actual[section][Number(index)].name, row.ability);
    assert.equal(actual[section][Number(index)].desc, row.english);
    actual.source = { name: entry.name, document: entry.document };
    assert.equal(printedBlockDisplay(actual, "ru")[section][Number(index)].desc, row.russian);
    liveFields++;
  }
}
let uniqueFamilyFields = 0;
if (fixture) {
  const require = createRequire(import.meta.url), Database = require("better-sqlite3-multiple-ciphers");
  const db = new Database(fixture, { readonly: true, fileMustExist: true }), seen = new Set();
  for (const { slug } of db.prepare("SELECT slug FROM monsters").all()) {
    const entry = getEntryDetail("monsters", slug);
    if (seen.has(entry.slug)) continue;
    seen.add(entry.slug);
    const block = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    block.source = { name: entry.name, document: entry.document };
    const shown = printedBlockDisplay(block, "ru");
    for (const section of ["traits", "actions", "bonus", "reactions", "legendary"]) for (const [index, ability] of (block[section] ?? []).entries()) if (ability.name === "Pack Tactics") {
      assert.doesNotMatch((shown[section][index].name + " " + shown[section][index].desc), /[a-z]{3,}/i, `${slug}: complete pack-tactics family`);
      uniqueFamilyFields++;
    }
  }
  db.close();
  assert.equal(uniqueFamilyFields, 125);
  assert.equal(uniqueFamilyFields, review.completeUniquePackTacticsFields);
}
console.log(`Pack tactics: 41 complete new bindings, unchanged approved base wording, source-specific capable-attacker/species/adjacency/numeric-minimum conditions, immutable source commands and ru/en/fr/es/de passed. Actual fields: ${liveFields}; unique complete family fields: ${uniqueFamilyFields}.`);
