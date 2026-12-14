import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
import { assertPublishedSourceFormatting } from "./lib/localization-source-formatting.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifty-fourth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 24);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 23);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 13);
assert.equal(new Set(review.entries.map(row => row.document)).size, 7);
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
  assertPublishedSourceFormatting(row);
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
    assert.equal(actual[field[1]][Number(field[2])].engine, row.sourceEngine);
    actual.source = { name: entry.name, document: entry.document };
    assert.equal(printedBlockDisplay(actual, "ru")[field[1]].filter(item => item.name === row.russianName && item.desc === row.russian).length, 1, "Every reviewed complete source field appears once");
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
const selected=index=>review.entries.find(row=>row.sourceIndex===index);
const has=(index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`);};
assert.equal(review.existingDependencies.length,4);let formatNegatives=0;
for(const i of [2211,2212,2213,2214,2215,2226])assert.ok(!selected(i),'Abbreviated weapon/story/choice-list records need separate review');
has(2200,'одно существо','21 (6d6)','10 (3d6)','на 1 минуту','в конце каждого своего хода');assert.doesNotMatch(selected(2200).russian,/1d4 раунда|каждая цель|17 \(5d6\)/);
has(2201,'досягаемость 0 фт.','10 (4d4)','5 (2d4)');
has(2202,'для рукопашной атаки','Телосложения Сл 13','урон ядом уменьшает хиты цели до 0','стабилизирована','даже после восстановления хитов','парализована');
has(2203,'Сл высвобождения 15','опутана магическими лозами','по другим целям');
has(2204,'рукопашная атака','успешно бросил вызов','боевым топором с преимуществом');
has(2205,'15-футовым конусом','Телосложения Сл 11','21 (6d6)');
has(2206,'для каждой выбирая','Мучение','по одному существу','Мудрости Сл 14','с помехой броски атаки','до конца своего следующего хода');assert.doesNotMatch(selected(2206).russian,/испуган/);
has(2207,'1 **гигантского паука**','2 **гигантских ядовитых змей**','2d4 **ядовитых змей**','через 1d4 раунда','на 1 час','бонусным действием');
has(2208,'не наложит заклинание','концентрацию','не оставляет физических следов','только магией','снаряжение');
has(2209,'<br>','не выдерживают физического осмотра','действием зрительно изучить','проверке Интеллекта (Анализ) Сл 20');assert.doesNotMatch(selected(2209).russian,/спасбросок/);
has(2210,'Телосложения Сл 13','канализационной чумой');
has(2216,'Гуманоида Среднего или Маленького размера','Харизмы Сл 17','1 час','рассеяна (Сл 17)');assert.doesNotMatch(selected(2216).russian,/меньшего размера|Сл 19/);
has(2217,'не действует на Нежить и Конструктов','Все остальные существа','1d4 раунда','недееспособна','В конце своего хода в каждом раунде','Телосложения Сл 17','до 0','лишив жертву сознания','Высшее восстановление');assert.doesNotMatch(selected(2217).russian,/14 \(4d6\)/);
has(2218,'заклинание, восстанавливающее хиты','вместо исцеления нанести урон');assert.doesNotMatch(selected(2218).russian,/некротическ|спасбросок/);
has(2219,'как минимум на 20 футов по прямой','Силы Сл 12');
has(2221,'одному существу, которое видит','на 5 или больше','вместо этого уменьшаются до 0','в течение 1 минуты','14 (4d6) некротического урона');assert.doesNotMatch(selected(2221).russian,/Телосложения|1d4 раунда|Все остальные существа/);
has(2222,'Среднего или меньшего размера','проверке Интеллекта (Анализ) Сл 19','длятся 1 минуту','шут не умрёт');assert.doesNotMatch(selected(2222).russian,/Харизмы Сл|Гуманоида|1 час/);
has(2223,'Сл высвобождения 12','не может дышать','никакую атаку, кроме удушения','только схваченную цель','с преимуществом');assert.doesNotMatch(selected(2223).russian,/никакое действие/);
has(2224,'30/120 фт.','слышен с расстояния 30 футов','Перезарядка мушкетона требует действия');
has(2225,'до 20 футов','30 футов от этой точки','сильно заслонённой на 1 минуту','сильный ветер');
has(2228,'18 (4d8)','9 (2d8)','Интеллекта Сл 17','21 (6d6) урона психической энергией');
has(2229,'досягаемость 10 фт.','Сл высвобождения 13','цель опутана','против другой цели');
has(2230,'под водой','радиусом 20 футов','на 1 минуту','сильное течение','Рывок','бонусным действием');
for(const dependency of review.existingDependencies)assert.deepEqual(registry[dependency.registryKey].abilities[dependency.sourceTitle+'\0'+dependency.english],{name:dependency.russianName,desc:dependency.russian});
for(const ref of review.sourceReferences){assert.equal(selected(ref.fromSourceIndex).registryKey,selected(ref.toSourceIndex).registryKey);assert.ok(selected(ref.fromSourceIndex).russian.includes(ref.russianSurface));}
let negativeSources=0;
for(const row of review.entries){
 const section=/^printed\.(\w+)\[/.exec(row.field)[1];
 for(const source of[undefined,{name:'Captain_Willow',document:row.sourceTitle},{name:row.name,document:'My authored notebook'}]){
  const block={source,traits:[],actions:[],bonus:[],reactions:[],legendary:[]};block[section].push({name:row.ability,desc:row.english,engine:row.sourceEngine});assert.strictEqual(printedBlockDisplay(block,'ru'),block);negativeSources++;
 }
}
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,existingDependencies:review.existingDependencies.length,formatNegatives,sourceSpecificRulesPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
