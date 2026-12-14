import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const review = read("docs/localization/upgrades/v0.44.1/bfrd-metallic-multiattacks-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 15);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 1);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 15);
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
assert.equal(review.counts.mandatoryFrightful,10);assert.equal(review.counts.sourceReferences,55);assert.equal(review.alreadyTranslated.length,5);
for(const row of review.entries){
 assert.equal(row.document,'blackflag');assert.equal(row.parameters.biteCount,1);assert.equal(row.parameters.clawCount,2);assert.equal(row.parameters.requiresAvailable,true);
 assert.match(row.russian,/одну атаку «Укус» и две атаки «Коготь»/);assert.match(row.russian,/может заменить атаку «Укус».*если это дыхание доступно/);
 assert.equal(row.russian.startsWith('Дракон использует «Ужасающее присутствие».'),row.parameters.frightful);
 assert.equal(row.parameters.frightful,!row.slug.startsWith('young_'));
 assert.equal(row.sourceReferences.length,row.parameters.frightful?4:3);
 for(const ref of row.sourceReferences){assert.equal(ref.slug,row.slug);assert.equal(ref.registryKey,row.registryKey);assert.equal(hash(ref.english),ref.sourceSha256);const owner=registry[ref.registryKey];assert.equal(owner.sourceDocument,row.sourceTitle);assert.equal(owner.abilities[ref.ability+'\0'+ref.english].name,ref.russianName);assert.ok(row.russian.includes('«'+ref.referenceName+'»'));
  if(ref.ability.endsWith(' (Recharge 6)')){assert.equal(ref.russianName,ref.referenceName+' (перезарядка 6)');assert.doesNotMatch(row.russian,/перезарядка/)}
 }
 assert.doesNotMatch(row.russian,/может использовать.*Ужасающее присутствие|заменить.*Коготь.*применением/);
}
for(const prior of review.alreadyTranslated){assert.match(prior.slug,/_wyrmling_bf$/);assert.equal(review.entries.some(row=>row.slug===prior.slug),false)}
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:15,creatures:15,publications:1,mandatoryFrightful:10,exactSourceReferences:55,previousWyrmlingTranslationsPreserved:5,liveFields,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
