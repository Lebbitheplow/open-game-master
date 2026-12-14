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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twenty-sixth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 30);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 24);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 17);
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
const {contentName}=await import('../src/lib/content/names.ts');assert.equal(contentName('monsters','Colláis','ru'),'Коллаис','The published source header already handles the accented canonical name; no name normalization change is needed');
const selected=index=>review.entries.find(row=>row.sourceIndex===index);
const has=(index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`);};
has(1044,'Окутанной облаком булавой','Выбросом ветра');has(1045,'Дальнобойная атака заклинанием','31 (5d10+4) дробящего','Силы со Сл 16','и сбита с ног');
has(1046,'со стороной 20 футов','которую видит','сильно заслонена','1 минуту','бонусное действие снова');
has(1047,'радиусом 20 футов','сложной местностью','начинающее свой ход','опутано до начала своего следующего хода');
has(1048,'КД на 4','должен видеть атакующего');assert.doesNotMatch(selected(1048).russian,/до начала|до конца|одной атаки/);
has(1050,'Силы со Сл 13','до 5 футов','критическое попадание','при провале спасброска','до 10 футов');assert.doesNotMatch(selected(1050).russian,/сбит.*с ног/);
has(1051,'одно существо','досягаемость 5 футов или дистанция 20/60');has(1052,'одна цель','досягаемость 5 футов или дистанция 20/60');
has(1053,'Дальнобойная атака заклинанием','Мудрости со Сл 13','недееспособна','до конца своего следующего хода','по выбору цели');assert.doesNotMatch(selected(1053).russian,/очарована|ошеломлена/);
has(1055,'9 (2d8) урона ядом','парализована на 1 минуту','Испуганное существо','с помехой','в конце каждого своего хода');assert.doesNotMatch(selected(1055).russian,/становится отравленной/);
has(1056,'Каждый гуманоид','который его видит','21 (6d6)','Мудрости со Сл 16','предотвращает испуг');
has(1057,'10 (4d4)','5 (2d4)');has(1058,'15 (6d4)','7 (3d4)');
has(1060,'будет опутана','в конце своего следующего хода','При успехе эффект оканчивается','При провале существо становится окаменевшим на 24 часа');
has(1061,'которое куролиск видит','30 футов','атакует его','Мудрости со Сл 11','бросок атаки с помехой');
has(1062,'Харизмы со Сл 16','24 часа','звери и чудовища с Интеллектом 4 или ниже','преуспевают','или проваливают','по выбору коллаиса');
for(const i of[1063,1064])has(i,'до двух целей','толпа окровавлена','половина максимума хитов или меньше');
has(1065,'дружественный простолюдин','реакцией','Если начавший действие простолюдин','5 футов','2 (1d4)','после первого','10 футов','урон увеличивается на 1','кроме первого','короткий или продолжительный отдых');
has(1066,'который её слышит','следующий бросок атаки','на 10 футов до конца его следующего хода');
has(1067,'Среднего или меньшего размера','не удерживает в захвате другое существо','4 (1d8)','в начале каждого своего хода');assert.doesNotMatch(selected(1067).russian,/опутана/);
has(1068,'одному существу двумя атаками','цель опутана','9 (2d8) урона ядом','только одну цель');
has(1069,'любого пространства','до схлопывания','27 (6d8)','покрывается ядовитой слизью','предотвращает покрытие слизью','Любое существо','может действием очистить');assert.doesNotMatch(selected(1069).russian,/становится отравлен|состояние отравлен/);
has(1070,'Громадного или меньшего размера','квадрата со стороной 20 футов','то же пространство','бонусным действием','свободное пространство');
has(1071,'21 (6d6) колющего','1d4 раунда');assert.doesNotMatch(selected(1071).russian,/повторять спасбросок|1 минуту/);
has(1072,'Шипастым плавником','атакой Жалом');has(1073,'21 (6d6) колющего','ослеплённым на 1 минуту','в конце каждого своего хода');
has(1074,'от окаменения','цель опутана','Малое восстановление','Если существо всё ещё опутано','в конце своего следующего хода','окаменевшим на 24 часа');assert.doesNotMatch(selected(1074).russian,/Высшее восстановление/);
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
