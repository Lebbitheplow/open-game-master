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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifty-seventh-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 29);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 22);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 11);
assert.equal(new Set(review.entries.map(row => row.document)).size, 6);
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
assert.equal(review.existingDependencies.length,9);let formatNegatives=0;
has(2270,'проверку Ловкости Сл 17','автоматически следует','14 (2d8 + 5)');assert.doesNotMatch(selected(2270).russian,/спасбросок/);
has(2272,'спасброске Силы Сл 18','14 (4d6)');
has(2273,'21 (6d6) урона ядом и 27 (6d8) некротического','спасброски от смерти','в конце каждого своего хода');
has(2276,'12 (2d8 + 3)','7 (2d6)','Телосложения Сл 16','недееспособной до конца своего следующего хода','на 5 или больше','вместо этого парализована');assert.doesNotMatch(selected(2276).russian,/половину|ошеломлён/);
has(2278,'33 (6d10)','ошеломлённым до конца своего следующего хода','половину урона');
has(2279,'4 рифовых акул','2 роя квипперов','1 Зверя','опасности не выше 2','через 1d4 раунда','на 1 час','бонусным действием');
has(2281,'если карга не удерживает в захвате другое существо','Сл высвобождения 15');
has(2282,'Среднего или меньшего размера','недееспособно','захват или недееспособность оканчиваются','только одно существо','полное укрытие','проверку Силы Сл 15','при успехе','5 футов перемещения','падает ничком');assert.doesNotMatch(selected(2282).russian,/спасбросок Силы/);
has(2283,'Мудрости Сл 15','недееспособным на 1 минуту','по самому безопасному доступному пути','в конце каждого своего хода');assert.doesNotMatch(selected(2283).russian,/ошеломлён/);
has(2285,'максимум хитов уменьшается на величину полученного некротического урона','канализационной чумой, глазной гнилью','Сл спасбросков против болезни равна 13 независимо от её вида');assert.doesNotMatch(selected(2285).russian,/продолжительный отдых|короткий отдых|полученного урона/);
has(2286,'10 (2d8 + 1) хитов','болезней и ядов');
has(2287,'1d3 роя крыс','через 1d4 раунда','Телосложения Сл 10','восстанавливать хиты только магией','каждые 24 часа уменьшается на 3 (1d6)','до 0','умирает');
has(2289,'Дальнобойная атака заклинанием','Телосложения Сл 16','Пока цель отравлена таким образом, она парализована','в конце каждого своего хода','проверке Мудрости (Медицина) Сл 13','оканчивает состояние отравления');
assert.equal(review.sourceClarifications.length,1);const clarification=review.sourceClarifications[0];assert.equal(clarification.sourceIndex,2289);assert.equal(clarification.sourceName,selected(2289).name);assert.equal(clarification.sourceDocument,selected(2289).sourceTitle);assert.equal(clarification.rawShorthand,'Effect: target paralyzed.');assert.equal(clarification.publishedEnglishClause,'While poisoned in this way, the target is paralyzed.');assert.equal(clarification.url,'https://kpogl.wikidot.com/monster:wood-hag');
has(2290,'может слышать и понимать','Харизмы Сл 16','до конца своего следующего хода','рукопашной атаки','не отличает друга от врага','кроме карги','в случайном направлении','Броски атаки по разъярённому существу совершаются с преимуществом');assert.doesNotMatch(selected(2290).russian,/сопротивление|варвар/);
has(2292,'Интеллекта Сл 15','недееспособной до конца своего следующего хода');assert.doesNotMatch(selected(2292).russian,/ошеломлён/);
has(2293,'до трёх согласных существ','Среднего или меньшего размера','15 футов от халеши','уже посещал','вместить пассажиров','возвращается к обычному размеру');
has(2294,'добавляет 3 к своему КД','галлона воды или большего','Вместо этого','урон огнём от атаки или заклинания');
has(2295,'22 (4d8)','Мудрости Сл 12');assert.ok(review.sourceIssues.some(x=>x.sourceIndex===2295));
has(2297,'в начале каждого своего хода','Нежить и Исчадия','проверки характеристик для высвобождения');assert.doesNotMatch(selected(2297).russian,/спасброски для высвобождения/);
has(2298,'голова','тело совершает две атаки когтями','В цельном облике','три атаки рапирой');
has(2299,'на величину полученного некротического урона','восстанавливает столько же хитов','продолжительный отдых','максимум хитов до 0','прежнее тело умерло','В противном случае','через 24 часа');
has(2300,'Сл высвобождения 15','цель опутана','против другой цели');
has(2301,'Большого или меньшего размера','не удерживает в захвате двух других существ');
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
