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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 43);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 30);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 14);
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
const selected = index => review.entries.find(row => row.sourceIndex === index);
const has=(index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`);};
has(335,'Отблеск небес','три атаки');has(337,'33 (6d10) урона огнём и 33 (6d10) урона излучением','Ловкости со Сл 20','7-го уровня или ниже');
has(338,'включая спровоцировавший реакцию урон','на 1 минуту или до повторного');assert.doesNotMatch(selected(338).russian,/иммунитет/);
has(341,'видит','+2 к КД','20 временных хитов','до конца следующего хода зирнитрана');
has(343,'проклятой','не может восстанавливать хиты','Исцеляющее прикосновение','Снятие проклятия');assert.doesNotMatch(selected(343).russian,/болезн/);
has(344,'каждого враждебного существа, опутанного его нитями','прекращает атаки');
has(345,'13 (3d8) урона кислотой','спасброске Ловкости со Сл 12','Сл высвобождения 12','22 (5d8) урона кислотой','не его нитями-ловушками','немедленно');assert.doesNotMatch(selected(345).russian,/дробящего/);
has(348,'12 (3d6 + 2) дробящего','Сл высвобождения 13','10 (3d6) дробящего','в начале каждого хода червя','против другой цели');assert.doesNotMatch(selected(348).russian,/спасброс|кислот/);
has(346,'Все остальные существа','Мудрости со Сл 12','автоматически проваливает','невидимым');assert.doesNotMatch(selected(346).russian,/60 футов|с помехой/);
has(349,'не являющееся червём-удильщиком','60 футов','Мудрости со Сл 13','в пределах 5 футов','не избегает провоцированных атак','перед перемещением','с помехой');assert.doesNotMatch(selected(349).russian,/автоматически|невидимым/);
has(351,'предмет Большого или меньшего размера','Это не прекращает','случайном направлении','другое существо');
has(352,'1d10+17','урон до 0','не использует хобот','противопоставленную','по его выбору','с помехой','2 или более руками','в рамках той же реакции');
has(353,'до конца своего следующего хода');has(355,'не провоцирует атаки');has(356,'которые слышат','следующий бросок атаки, проверку характеристики или спасбросок','до конца своего следующего хода');
has(359,'Уклонение','В конце каждого своего хода и при получении урона');
has(360,'недееспособным','до конца своего следующего хода','При успешном спасброске','Выступление','на 1 день');assert.doesNotMatch(selected(360).russian,/очарован/);
has(361,'+1 к броскам атаки, проверкам характеристик и спасброскам','бонусное действие','в любой момент','только от одного');
has(364,'1 цель в пространстве роя','половина хитов или меньше');has(365,'22 (4d10) урона звуком','13 (2d12) урона психической энергией','11 (2d10)','6 (1d12)');
has(367,'после конца её прошлого хода','проверку Выступления','Сл заклинателя + уровень заклинания','исходного заклинателя');assert.doesNotMatch(selected(367).russian,/спасброс|уровень персонажа/);
has(368,'временные хиты от этой особенности к временным хитам','не могут превышать 48','должны превысить 48','Маленький размер','не обладает этим бонусным действием','10 хитов','Воскрешение');
has(369,'ощущает','спасброске Силы','5 (2d4)');has(371,'ошеломлённым');assert.doesNotMatch(selected(371).russian,/отравленн/);
has(372,'Среднего или меньшего','опутана');has(373,'рубящего урона','Если этот урон убивает цель');
has(374,'без спасброска только ей');has(376,'проверку Силы','уже лежит ничком','половины своей скорости');assert.doesNotMatch(selected(376).russian,/спасброс/);
has(377,'Большого или меньшего');assert.doesNotMatch(selected(377).russian,/опутана/);has(378,'если не держит в захвате');
has(379,'оканчивая захват','не может дышать или встать','включая само закопанное существо','проверке Силы со Сл 13');assert.doesNotMatch(selected(379).russian,/спасброс/);
for(const dependency of review.existingDependencies){
 assert.deepEqual(registry[dependency.registryKey].abilities[dependency.sourceTitle+'\0'+dependency.english],{name:dependency.russianName,desc:dependency.russian});
}
for(const ref of review.sourceReferences){
 assert.equal(selected(ref.fromSourceIndex).registryKey,selected(ref.toSourceIndex).registryKey);
 assert.ok(selected(ref.fromSourceIndex).russian.includes(ref.russianSurface));
}
let negativeSources=0;
for(const row of review.entries){
 const section=/^printed\.(\w+)\[/.exec(row.field)[1];
 for(const source of [undefined,{name:'Captain_Willow',document:row.sourceTitle},{name:row.name,document:'My authored notebook'}]){
  const block={source,traits:[],actions:[],bonus:[],reactions:[],legendary:[]};
  block[section].push({name:row.ability,desc:row.english,engine:row.sourceEngine});
  assert.strictEqual(printedBlockDisplay(block,'ru'),block);negativeSources++;
 }
}
let duplicateSourceFields=0;
if(getEntryDetail)for(const row of review.entries){
 const entry=getEntryDetail('monsters',row.slug),actual=printedBlockOf(entry.data,entry.data.actions??[],entry.data.special_abilities??[],entry.data.bonus_actions??[]);actual.source={name:entry.name,document:entry.document};
 for(const duplicate of row.sourceDuplicateFields??[]){
  const field=/^printed\.(\w+)\[(\d+)\]$/.exec(duplicate.field),raw=actual[field[1]][+field[2]];
  assert.equal(raw.name,row.ability);assert.equal(raw.desc,row.english);assert.equal(raw.engine,duplicate.sourceEngine);
  const shown=printedBlockDisplay(actual,'ru')[field[1]][+field[2]];assert.equal(shown.name,row.russianName);assert.equal(shown.desc,row.russian);assert.equal(shown.engine,duplicate.sourceEngine);duplicateSourceFields++;
 }
}
let formatNegativeCases=0;
for(const row of review.entries.filter(row=>row.sourceFormattingRepair)){
 for(const change of [r=>{r.document='my-source';},r=>{r.slug='my-creature';},r=>{r.sourceFormattingRepair.rawSha256='0'.repeat(64);},r=>{r.russian=r.russian.replaceAll('\n\n',' ');},r=>{r.russian=r.russian.replace(/\d/,digit=>String((+digit+1)%10));}]){
  const changed=structuredClone(row);change(changed);assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegativeCases++;
 }
}
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,duplicateSourceFields,formatNegativeCases,existingDependencies:review.existingDependencies.length,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
