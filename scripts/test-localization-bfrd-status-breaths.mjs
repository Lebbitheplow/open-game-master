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
const review = read("docs/localization/upgrades/v0.44.1/bfrd-status-breaths-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 20);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 5);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 20);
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
const selected=index=>review.entries.find(row=>row.sourceIndex===index);
const has=(index,pattern)=>assert.match(selected(index).russian,pattern,`${index}: source mechanic`);
for(const row of review.entries){assert.equal(row.document,'blackflag');assert.match(row.russianName,/перезарядка 6/);assert.doesNotMatch(row.russian,/2024/);
 for(const ref of row.sourceReferences??[]){assert.equal(hash(ref.english),ref.sourceSha256);const owner=registry[ref.registryKey];assert.equal(owner.sourceDocument,row.sourceTitle);assert.equal(owner.abilities[ref.ability+'\0'+ref.english].name,ref.russianName)}
}
assert.equal(review.entries.filter(row=>row.sourceReferences).length,9);
for(const[index,duration]of [[0,5],[5,10],[10,1],[15,1]]){
 has(index,new RegExp(`бессознательным на ${duration} минут`));has(index,/Каждое существо.*Телосложения.*эффект оканчивается.*получении урона.*другое существо тратит действие/);assert.doesNotMatch(selected(index).russian,/повторить спасбросок|хитов/);
}
for(const[index,distance]of [[1,30],[6,45],[11,5],[16,15]]){has(index,new RegExp(`расстояние до ${distance} футов`));has(index,/Каждое существо.*от дракона.*спасбросок Силы/);assert.doesNotMatch(selected(index).russian,/сбита с ног|урона/)}
has(12,/не может использовать реакции.*скорость уменьшается вдвое.*в свой ход.*больше одной атаки.*действие либо бонусное действие, но не оба.*1 минуту.*В конце каждого своего хода.*при успехе/);
has(13,/броски атаки, использующие Силу, проверки Силы и спасброски Силы/);assert.doesNotMatch(selected(13).russian,/Ловкости|Мудрости|все броски атаки/);
has(14,/парализованным на 1 минуту.*В конце каждого своего хода.*при успехе/);
for(const index of [2,3,4,7,8,9,17,18,19]){has(index,/Как у \*\*вирмлинга.*длина конуса.*Сл спасброска/);assert.equal(selected(index).sourceReferences[0].ability,selected(index).ability)}
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:20,creatures:20,publications:1,ages:4,families:5,exactSamePublicationReferences:9,liveFields,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
