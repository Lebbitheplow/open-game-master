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
const review = read("docs/localization/upgrades/v0.44.1/source-bound-multiattack-followups-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 12);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 4);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 9);
assert.equal(new Set(review.entries.map(row => row.document)).size, 4);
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
    assert.equal(printedBlockDisplay(actual, "ru")[field[1]].filter(item => item.name === row.russianName && item.desc === row.russian).length, 1, "Every reviewed complete source field appears once");
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
const expected = {'faerie-noble-a5e':2,piasa:3,roper_bf:4,'scroll-mummy':2,hezrou_bf:4,'philosophers-ghost':2,'servant-of-the-vine':3,'thorned-sulfurlord':2,vallowex:2};
let references=0;
for(const row of review.entries){
 if(row.ability==='Multiattack'){assert.equal(row.russianName,'Мультиатака');assert.equal(row.attackCount,expected[row.slug]);}
 for(const ref of row.sourceReferences){
  const approved=registry[row.registryKey].abilities[ref.canonicalName+'\0'+ref.englishDefinition];assert.ok(approved);assert.equal(approved.desc,ref.russianDefinition);assert.ok(approved.name===ref.russianName||approved.name.startsWith(ref.russianName+' ('));assert.equal(hash(ref.englishDefinition),ref.sourceSha256);assert.equal(hash(ref.russianDefinition),ref.russianSha256);assert.ok(row.russian.includes('«'+ref.russianName+'»'));references++;
 }
}
const text=(slug,ability='Multiattack')=>review.entries.find(x=>x.slug===slug&&x.ability===ability).russian;
assert.match(text('piasa'),/^Может использовать/);assert.match(text('piasa'),/«Укус» или «Хвост»/);assert.match(text('piasa'),/две атаки «Коготь»/);
assert.match(text('roper_bf'),/три атаки «Хватающее щупальце»/);assert.doesNotMatch(text('roper_bf'),/четыре/);
assert.match(text('thorned-sulfurlord'),/две атаки «Серный удар» или две атаки «Огненный шип»/);
assert.match(text('hezrou_bf','Sticky Tongue'),/спасброске Силы Сл 16/);assert.match(text('hezrou_bf','Sticky Tongue'),/до 15 футов/);
assert.match(text('philosophers-ghost','Burning Touch'),/в начале каждого своего хода/);assert.match(text('philosophers-ghost','Burning Touch'),/Любое существо может действием/);assert.match(text('philosophers-ghost','Burning Touch'),/проверку Мудрости \(Медицина\) Сл 12/);assert.doesNotMatch(text('philosophers-ghost','Burning Touch'),/спасброс/);
assert.match(text('vallowex','Spiked Tongue'),/схвачена/);assert.match(text('vallowex','Spiked Tongue'),/цель опутана/);assert.match(text('vallowex','Spiked Tongue'),/против другой цели/);
assert.equal(references,18);
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:12,liveFields,sameSourceReferences:references,allConjunctionsAndCountsPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
