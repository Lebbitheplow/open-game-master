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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifty-sixth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 28);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 21);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 15);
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
assert.equal(review.existingDependencies.length,13);let formatNegatives=0;
assert.ok(!selected(2255),'The incomplete Gug2023Swallow tail is not marked translated as a short prefix');
has(2235,'Силы Сл 13','иначе получает 7 (2d6)','сбивается с ног');
has(2236,'получает 14 (4d6) дробящего урона и должно','Телосложения Сл 15','ошеломлённым до конца своего следующего хода');
has(2237,'с белого на бурый или обратно');
has(2238,'Сл высвобождения 13','против другой цели');assert.doesNotMatch(selected(2238).russian,/опутан/);
has(2239,'17 (5d6)','половина этого урона','если отряд окровавлен');
has(2240,'добавляет 2 к своему КД','видеть атакующего','держать рукопашное оружие');assert.doesNotMatch(selected(2240).russian,/помех/);
has(2242,'тусклом свете или темноте','свободном пространстве, которое видит','30 футов','бонусного действия');
has(2243,'создать помеху броску этой атаки','видеть атакующего','держать рукопашное оружие');assert.doesNotMatch(selected(2243).russian,/добавляет 2/);
has(2244,'для каждой выбирая','Сдавливание','заменить одну атаку','Колдовства');
for(const i of [2245,2246])has(i,'_Попадание:_ 11 (2d6 + 4)','13 (3d8) некротического урона или урона излучением по выбору наги');has(2245,'дробящего');has(2246,'11 (2d6 + 4) урона ядом');
has(2247,'до 120 футов','священного места или храма','30 футов от внешней границы','бонусного действия');
has(2248,'две атаки ударом, две атаки растаптыванием или по одной');
has(2251,'«две четыре»','ошибка исходного текста: количество атак неоднозначно','две атаки хватающими когтями и две атаки растаптыванием','заменить одну атаку');
has(2252,'Большого или меньшего размера','Сл высвобождения 17','четыре хватающих когтя','только одну цель');has(2253,'Силы Сл 17');
has(2254,'до 60 футов в случайном направлении','3 (1d6)','за каждые 10 футов','Ловкости Сл 17','получает такой же урон');
for(const i of [2258,2259]){has(i,'15-футовым конусом','спасброске Силы Сл 12','до 15 футов');assert.doesNotMatch(selected(i).russian,/Сл 11|проверку Силы/);}
has(2261,'радиусом 15 футов','Телосложения Сл 16','31 (7d8)');
has(2262,'40 (6d10 + 7)','Сл высвобождения 16','не может кусать другую цель');
has(2263,'Большого или меньшего размера','в начале каждого хода исполина','за один ход','20 или больше','в конце этого хода','Телосложения Сл 15','15 футов перемещения');assert.doesNotMatch(selected(2263).russian,/30 или больше|Сл 19/);
has(2264,'21 (6d6)','ошеломлённым до конца своего следующего хода','не становится ошеломлённым');
has(2265,'может видеть гуменника','Телосложения Сл 12','ослеплено на 1 минуту');assert.doesNotMatch(selected(2265).russian,/телепорт/);
has(2266,'атака по гуменнику промахивается','Мудрости Сл 12','следующий бросок атаки или спасбросок');
has(2267,'три атаки когтем либо четыре атаки','заменить использованием «Колдовства»');
has(2268,'в начале каждого хода цели','до начала следующего хода цели','в конце каждого своего хода','Когда цель перемещается','в случайном направлении','Действие, бонусное действие или реакция','не расходуется','броски атаки оружием');
const {parseRulesBlocks}=await import('../src/lib/help/rules-text.ts');const row=selected(2268),parts=parseRulesBlocks(row.russian);assert.deepEqual(parts.map(x=>x.kind),['paragraph','list']);assert.equal(parts[1].items.length,3);
for(const changed of [{...row,slug:'authored-choice'},{...row,russian:row.russian.replace(/\s+/g,' ')},{...row,russian:parts[0].text+'\n\n- '+parts[1].items.slice(0,2).join('\n- ')},{...row,russian:parts[0].text+'\n\n- '+[parts[1].items[1],parts[1].items[0],parts[1].items[2]].join('\n- ')},{...row,sourceFormattingRepair:{...row.sourceFormattingRepair,rawEnglish:row.sourceFormattingRepair.rawEnglish+' Changed.'}}]){assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}assert.equal(formatNegatives,5);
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
