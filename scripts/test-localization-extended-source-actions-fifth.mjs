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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 49);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 37);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 25);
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
const selected = index => review.entries.find(row => row.sourceIndex === index);
const has=(index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`);};
has(173,'Рукопашная атака оружием','колющего урона','Аптекарь');has(174,'Дальнобойная атака заклинанием','Аптекарь');
has(175,'не являющееся драконорождённым или кобольдом','сопротивление','1 минуту');
has(176,'не становится отравленным','в конце каждого своего хода');
has(177,'становится отравленным на 1 минуту','спасброске Телосложения со Сл 14','ошеломлённым на 1d6 раундов');assert.doesNotMatch(selected(177).russian,/повторять|половину/);
has(178,'+3 к проверкам навыков, основанным на Ловкости','к рукопашным атакам','Смятение','Харизмы');
has(179,'недееспособно','в случайном направлении');
has(181,'остаётся недееспособным','союзников','в конце каждого своего хода');
has(183,'42 (12d6)','Рассеивание магии');has(185,'33 (6d10)','4-го уровня или ниже');
has(184,'до начала следующего хода алгорита');has(186,'видит в пределах 100 футов','до конца своего следующего хода');
has(187,'Впервые','Среднего или меньшего размера','дробящего урона','колющего урона');
has(188,'атаки оружием','видеть атакующего','не должен лежать ничком');
has(189,'способное слышать','при следующем перемещении','электричеством');
has(190,'колющего урона','цель опутана');has(191,'рубящего урона');assert.doesNotMatch(selected(191).russian,/опутана/);
has(195,'несколько единиц оружия','только одну');
has(196,'ветка, люстра, выступ, мачта, перила','не провоцирует атаки');
has(197,'до начала следующего хода плута','спасброске Мудрости','спасброске Телосложения','не теряет ячейку');
has(198,'рубящего урона','как минимум на 10 футов','с преимуществом');
has(199,'огнём','силовым полем','не может использовать Вспышку, пока голодает');
has(201,'спала или была без сознания','состояние опутанного','ещё одном спасброске','последующем раунде');
has(202,'только одна');has(205,'если у него есть костяной осколок');
has(206,'проверке Мудрости (Медицина)','начале каждого своего хода','магическое исцеление','3 (1d6)','из трупа в пределах 5 футов');
assert.ok(selected(206).english.endsWith(' Derro'));assert.equal(selected(206).sourceCleanup.exactTrailingCanonicalHeading,'Derro');assert.doesNotMatch(selected(206).russian,/Дерро|Derro/);
has(207,'дружественным Зверям','Мудрости','при успехе просыпается');has(208,'Гуманоиды и Великаны','другое существо действием');
has(210,'больше половины максимума хитов','более одной степени','короткого отдыха');
has(211,'+3 к попаданию (+5 с Дубинкой)','при использовании двумя руками');
has(212,'атакующий видит','Мудрости (Внимательность)','Мудрости (Выживание)','1 минуту','Фокусы');
has(215,'отказавшееся от отталкивания','через 1d4 раунда','24 часа после выхода','проверку Силы (Атлетика)');
has(217,'парализованной','в конце каждого своего хода');
has(218,'бонусным действием','физической проверки','проверке Интеллекта (Анализ)');
has(219,'силовым полем');has(220,'Большого или меньшего размера','цель опутана');
const table=selected(209);for(const clause of ['1d4 раунда','бонусным действием','61–71','Звери не откликаются','1d3 гигантских грифа','1d4 ворга'])assert.ok(table.russian.includes(clause));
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
