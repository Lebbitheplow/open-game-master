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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-forty-ninth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 47);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 27);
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
const selected=index=>review.entries.find(row=>row.sourceIndex===index);
const has=(index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`);};
assert.equal(review.existingDependencies.length,11);
assert.ok(!selected(1995),'An already approved full definition remains a dependency, not a rewrite');
has(1970,'21 (3d10 + 5)','в своём истинном облике','13 (3d8) урона ядом','даже после восстановления хитов');
has(1971,'30/60','проверку Силы Сл 15','КД 12; 15 хитов','иммунитет к дробящему урону, урону ядом и психической энергией');assert.doesNotMatch(selected(1971).russian,/сопротивление урону|кроме пауков|Сл 14/);
assert.equal(selected(1971).russianName,'Призрачные силки (только в призрачном облике; перезарядка 4–6)');
has(1974,'одну атаку укусом','боевой киркой','Используя щит','но не обе');
has(1976,'Телосложения Сл 12','2 или более раундов','как минимум 2 спасброска','подряд или нет','даракхульской лихорадкой');
for(const i of [1979,1980])has(i,'не являющееся эльфом или нежитью','отдельном спасброске Телосложения Сл 13');
has(1981,'не являющемуся Конструктом или Нежитью','голодом упыря');assert.doesNotMatch(selected(1981).russian,/даракхульской/);
has(1985,'половины своей скорости полёта','не провоцируя атаки','за каждые 10 футов','одно существо Большого размера','до четырёх существ Среднего');
for(const i of [1987,1988]){has(i,'дробящего урона','цель опутана','не может кусать другую цель');assert.doesNotMatch(selected(i).russian,/колющего/);}
has(1990,'не может рыть','с преимуществом');assert.doesNotMatch(selected(1990).russian,/цель опутана/);
has(1993,'радиусом 10 футов и высотой 40 футов','на 1 минуту','действие','оканчивая эффект');
has(1994,'проверке Силы Сл 11');assert.doesNotMatch(selected(2010).russian,/проверке|спасброске/);
has(1997,'одна или две цели','до двух существ Среднего','одно существо Большого');
has(1999,'25 (4d10+3)','предотвращает уменьшение скорости','Исчадия');assert.doesNotMatch(selected(1999).russian,/половину урона|урон вдвое/);
has(2000,'пока не атакует','концентрация');has(2001,'добавляет 4','должен видеть атакующего','не может быть невидимым');
has(2006,'спасброски Мудрости и проверки характеристик');assert.doesNotMatch(selected(2006).russian,/проверки Мудрости/);
has(2008,'в пределах 10 футов от узора','Мудрости Сл 14','недееспособно','скорость равна 0');assert.doesNotMatch(selected(2008).russian,/30-футов|Мудрости Сл 13/);
has(2009,'не может наложить и это заклинание, и заклинание 1-го уровня или выше');
has(2012,'Независимо от того, попала атака по цели или нет','оглохшей и ошеломлённой','до конца своего следующего хода');
has(2013,'до начала своего следующего хода','скорости плавания','не провоцируя атаки');
has(2015,'Ловкости Сл 12','Сл высвобождения 14','опутана, не может дышать и начинает задыхаться');
has(2016,'не удерживаемое ею в захвате','Силы Сл 14','до 15 футов','сбивается с ног');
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
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,existingDependencies:review.existingDependencies.length,sourceSpecificRulesPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
