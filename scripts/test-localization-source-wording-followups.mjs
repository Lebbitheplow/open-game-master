import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { parseRulesBlocks } = await import("../src/lib/help/rules-text.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const review = read("docs/localization/upgrades/v0.44.1/source-wording-followups-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 2);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 2);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 1);
assert.equal(new Set(review.entries.map(row => row.document)).size, 1);
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
const bySlug = new Map();
let liveFields = 0;
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(parseRulesBlocks(row.russian).map(block=>block.kind),parseRulesBlocks(row.english).map(block=>block.kind));
  assert.deepEqual(ruleQuantities(row.russianName), ruleQuantities(row.ability));
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ""), /[A-Za-z]{3,}/);
  const record = registry[row.registryKey];
  assert.ok(record, `${row.slug}: exact source owner has a reviewed translation`);
  assert.equal(record.sourceName, row.name);
  assert.equal(record.sourceDocument, row.sourceTitle);
  assert.deepEqual(record.abilities[`${row.ability}\0${row.english}`], { name: row.russianName, desc: row.russian });
  const field = /^printed\.(\w+)\[(\d+)\]$/.exec(row.field);
  assert.ok(field);
  const block = { source: { name: row.name, document: row.sourceTitle, rulebook: "aboleth" }, traits: [], actions: [], bonus: [], reactions: [], legendary: [] };
  const original = { name: row.ability, desc: row.english, engine: { kind: "unchanged", id: "canonical-action", counter: 3 } };
  block[field[1]].push(original);
  const frozen = JSON.stringify(block);
  const result = printedBlockDisplay(block, "ru")[field[1]][0];
  assert.equal(result.name, row.russianName);
  assert.equal(result.desc, row.russian);
  assert.strictEqual(result.engine, original.engine);
  assert.equal(JSON.stringify(block), frozen);
  for (const locale of ["en", "fr", "es", "de", "zh"]) assert.strictEqual(printedBlockDisplay(block, locale), block);
  const authored = { ...block, [field[1]]: [{ ...original, desc: `${row.english} My own rule.` }] };
  assert.equal(printedBlockDisplay(authored, "ru")[field[1]][0].desc, authored[field[1]][0].desc);
  const renamed = { ...block, [field[1]]: [{ ...original, name: "My custom ability" }] };
  assert.equal(printedBlockDisplay(renamed, "ru")[field[1]][0].name, "My custom ability");
  if (getEntryDetail) {
    const entry = getEntryDetail("monsters", row.slug);
    const before = JSON.stringify(entry);
    assert.equal(entry.documentSlug, row.document);
    const actual = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    assert.equal(actual[field[1]][Number(field[2])].name, row.ability);
    assert.equal(actual[field[1]][Number(field[2])].desc, row.english);
    actual.source = { name: entry.name, document: entry.document };
    assert.equal(printedBlockDisplay(actual, "ru")[field[1]][Number(field[2])].desc, row.russian);
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
const absorption=review.entries.find(row=>row.ability==='Fire Absorption'),burst=review.entries.find(row=>row.ability==='Death Burst');
assert.ok(absorption&&burst);assert.equal(absorption.registryKey,burst.registryKey);
const cleanup=absorption.sourceTextCleanup;assert.equal(cleanup.kind,'verified-stray-export-tail');assert.equal(cleanup.discardedSuffix,' me');assert.equal(cleanup.sourceEnglish,absorption.english);assert.equal(cleanup.retainedEnglish+cleanup.discardedSuffix,absorption.english);assert.equal(cleanup.sourceUrl,'https://www.5esrd.com/database/creature/golem-altar-flame/');assert.equal(cleanup.publication,'Creature Codex');assert.equal(cleanup.sourceRole,'same-publication-Open-Game-Content-transcription-not-WotC-SRD');
assert.equal(absorption.sourceSha256,'bf892e97f90a7fe2e5cf80dd98aaad8a84775a07b482515bf7d8c543fb51c9fc');
assert.equal(cleanup.retainedEnglish,'Whenever the golem is subjected to fire damage, it takes no damage and instead regains a number of hp equal to the fire damage dealt.');
assert.equal(absorption.russianName,'Поглощение огня');assert.match(absorption.russian,/не получает урона.*вместо этого восстанавливает количество хитов, равное нанесённому урону огнём/);assert.doesNotMatch(absorption.russian,/me|магического огня|временных/);
assert.equal(burst.russianName,'Предсмертный взрыв');assert.match(burst.russian,/опускаются до 0.*15 футов.*Ловкости со Сл 16.*28 \(8d6\).*половину.*не обладает иммунитетом.*другого голема алтарного пламени.*не поглощает/);assert.ok(burst.english.includes("another altar flame golem's death burst and doesn't absorb it"));
if(getEntryDetail){const actual=getEntryDetail('monsters',absorption.slug);for(const[field,value]of Object.entries(review.sourceIdentity))assert.equal(actual.data[field],value,`Same-publication source identity ${field}`)}
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:2,creatures:1,publications:1,liveFields,verifiedStrayTailsOmittedFromRussian:1,explicitAbsorptionExceptionRetained:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
