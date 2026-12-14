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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twenty-second-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 44);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 35);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 24);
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
has(892,'до трёх существ','Огнями смерти','55 (10d10)','Мудрости со Сл 18','ошеломлённое','с помехой','половине суммарного','1d4 раунда','тридцати');
has(894,'до 20 футов прямо к себе','Огнями смерти'); has(896,'одну атаку Хвостом');
has(900,'Телосложения со Сл 14','1 степень истощения','24 часа','5 временных хитов');
has(901,'Если обе атаки','Большого или меньшего размера','Сл высвобождения 15','в начале каждого своего хода','Телосложения со Сл 15','24 часов','только одно существо');
has(904,'на 2 до начала его следующего хода'); has(906,'Силы со Сл 14','сбит с ног или оттолкнут','по выбору кентавра');
has(908,'никто не носит и не несёт','до двух существ','проверке Силы со Сл 15','бонусное действие','одной из прежних целей');
has(909,'начинает свой ход','видит маску','до конца своего хода'); has(911,'жреца или паладина','проверкой характеристики','+5','без необходимости в компонентах');
has(914,'перемещался в этот ход','с преимуществом');has(915,'злое мировоззрение','нейтральным или добрым');has(919,'присутствие которого ощущает','Интеллекта со Сл 12');
has(920,'деревянного вместилища','бонусным действием','Материальный план','пока его не призовут');
has(921,'досягаемость 10 футов','Сл высвобождения 16','Телосложения со Сл 16','1d4 урона Силе','4 раунда','в конце своего хода');
has(922,'досягаемость 5 футов','Телосложения со Сл 15','1 минуту','Среднего или меньшего размера','не удерживают в захвате другое существо');assert.doesNotMatch(selected(922).russian,/урона Силе|4 раунда/);
has(923,'36 (8d8)','не вытянут магию','продолжительный отдых');has(924,'одну ячейку','наивысшего уровня','одно израсходованное использование Колдовства');
has(926,'хохочущей лихорадкой');has(927,'Интеллектом 5 или выше','слышит песню','бонусное действие','безопасный путь','получает урон','в конце каждого своего хода','24 часа');
has(929,'до 100 футов','в пределах 60 футов');has(932,'2d4 × 10 футов','перемещается вместе с краем','автоматически обрушивает','вытесняя всех');
has(934,'не является драконорождённым или кобольдом','Мудрости со Сл 14','1 минуту');has(935,'держит щит','рукопашная атака','5 (2d4)');
has(936,'Если обе атаки','Колючий захват');has(938,'каждое должно потратить действие','хотя бы одного','не обязана быть центрирована','Силы со Сл 13');has(939,'Среднего размера','в конце хода дитя терновника');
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
