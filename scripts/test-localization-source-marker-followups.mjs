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
const review = read("docs/localization/upgrades/v0.44.1/source-marker-followups-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 12);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 7);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 11);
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
const { assertPrintedTitleRepair } = await import("./lib/localization-source-title-repair.mjs");
const selected=index=>review.entries.find(row=>row.sourceIndex===index);
const has=(index,pattern)=>assert.match(selected(index).russian,pattern,`${index}: source mechanic`);
assert.equal(review.entries.filter(row=>row.sourceStructureRepairs.length).length,8);
for(const row of review.entries){
 assert.doesNotMatch(row.russian,/\[\+\]|\[\/\+\]/);
 for(const repair of row.sourceStructureRepairs){assert.equal(repair.kind,'split-title-marker');assert.equal(repair.sourceTitle,row.ability);assert.ok(row.english.startsWith(repair.sourcePrefix));assert.equal(repair.russianTitle,row.russianName)}
 for(const ref of row.sourceReferences??[]){assert.equal(hash(ref.english),ref.sourceSha256);const owner=registry[ref.registryKey];assert.equal(owner.sourceDocument,row.sourceTitle);assert.equal(owner.abilities[ref.ability+'\0'+ref.english].name,ref.russianName)}
}
for(const index of [19,34,458,473,494])assert.equal(selected(index).russianName,'Ложная внешность');
has(34,/неподвижно и не летит/);has(494,/Пока существо не атакует/);assert.doesNotMatch(selected(494).russian,/неподвижно/);
assert.equal(selected(52).russianName,'Острый слух и нюх');has(52,/Мудрости \(Внимательность\).*слух или обоняние/);
has(98,/Существо и любая Нежить.*60 футов.*спасброски/);has(274,/Существо и любая Нежить.*30 футов.*спасброски/);
has(79,/три атаки Удар или две атаки Грязевой удар/);assert.equal(selected(79).sourceReferences.length,2);
has(747,/24 \(3d12\+5\).*спасбросок Ловкости со Сл 15.*скорость уменьшается на 10 футов.*включая саму цель.*действием очистить/);
assert.match(selected(747).russianName,/только в насыщенном состоянии/);assert.doesNotMatch(selected(747).russian,/вдвое/);
has(748,/до 0.*10 футов.*3 \(1d6\).*огнём.*восстанавливает.*общему количеству урона/);
has(519,/Как у фениксорождённого.*7 \(2d6\)/);assert.equal(selected(519).sourceReferences.length,2);assert.doesNotMatch(selected(519).russian,/3 \(1d6\)/);
const glossary=read("docs/localization/rpg-glossary-ru.json");
const repairedTerm=glossary.entries.find(entry=>entry.english==='Turning Defiance'&&entry.definitionBinding?.review==='source-marker-followups-review');assert.ok(repairedTerm);
const repairedRow=review.entries.find(row=>row.sourceSha256===repairedTerm.definitionBinding.sourceSha256&&row.registryKey===repairedTerm.definitionBinding.registryKey);assert.ok(repairedRow);
assertPrintedTitleRepair(repairedTerm,repairedRow,registry);
for(const change of [
 entry=>{entry.english='Turning Resistance'},entry=>{entry.russian='Другой перевод'},
 entry=>{entry.definitionBinding.sourceTitle='My own heading'},entry=>{entry.definitionBinding.registryKey='homebrew'},
 entry=>{entry.sourceTitleRepair.sourcePrefix='Appearance'},
]){const changed=structuredClone(repairedTerm);change(changed);assert.throws(()=>assertPrintedTitleRepair(changed,repairedRow,registry))}
assert.throws(()=>assertPrintedTitleRepair(repairedTerm,{...repairedRow,english:repairedRow.english+' My own rule.'},registry));
const wrongOwner=structuredClone(registry);wrongOwner[repairedRow.registryKey].sourceDocument='Another publication';assert.throws(()=>assertPrintedTitleRepair(repairedTerm,repairedRow,wrongOwner));
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:12,creatures:11,publications:1,sourceMarkersRecombined:8,wholeSourceDependencies:4,liveFields,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
