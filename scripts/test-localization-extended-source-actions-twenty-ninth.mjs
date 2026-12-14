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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twenty-ninth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 52);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 34);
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
has(1183,'Рукопашная или дальнобойная','20/60','7 (2d6) урона ядом','двумя руками для рукопашной атаки');
has(1184,'магический свет','враждебное существо','Телосложения со Сл 13','полное укрытие');assert.doesNotMatch(selected(1184).russian,/магическую тьму|которое слышит/);
has(1186,'две атаки Длинным копьём','скакун','одну рукопашную атаку оружием');
has(1187,'КД своего скакуна на 3','одной рукопашной атаки','видеть атакующего и держать рукопашное оружие');
has(1190,'автоматически попадать','Игольчатым когтем','не может использовать этот же коготь против других целей','два Игольчатых когтя');assert.doesNotMatch(selected(1190).russian,/автоматически совершать атаку/);
has(1191,'Телосложения со Сл 16','в начале каждого своего хода','Мудрости со Сл 16','весь ход','Телосложения в конце каждого своего хода');
for(const i of [1192,1195])has(i,'рубящего урона','парализована, сбита с ног, ошеломлена или без сознания','2 (1d4)');
has(1193,'дружественному существу','видит в пределах 5 футов','уменьшить его хиты до 0','урон вместо этого существа');
has(1195,'Рукопашная атака оружием','20/60','по выбору фанатика');
has(1196,'Дальнобойная атака заклинанием','10 (2d6+3)','огнём или некротического');
has(1197,'Харизмы со Сл 13','до начала следующего хода фанатика','Исчадия и культисты','броски атаки');
for(const i of [1199,1202])has(i,'32 (5d10 + 5)','Плохое восприятие глубины');
for(const i of [1201,1204]){has(i,'попадает','рукопашной атакой','Следующий бросок атаки Дубинкой','против атакующего','до конца следующего хода циклопа');assert.doesNotMatch(selected(i).russian,/немедленно атакует|атакует в ответ/);}
assert.ok(review.sourceIssues.find(x=>x.sourceIndex===1204).issue.includes('MAUL'),'The importedMyrmidonCLUBreferenceisdocumented,notquietlychanged');
has(1205,'враждебное','которое его слышит','удерживающее другое существо','с помехой');
has(1206,'дружественное','Свободы перемещения','безоружных ударов','1d6 + свой модификатор Силы','вместо дробящего','до начала следующего хода ционаксина');
has(1207,'роняет всё','действие Рывок','самому безопасному','если ему есть куда двигаться');
has(1208,'До трёх существ','видят лепестки','скорость 0','другое существо действием','14 (4d6) рубящего');assert.doesNotMatch(selected(1208).russian,/повторять спасбросок/);
const dance=selected(1208);assert.ok(dance.sourceFormattingRepair);let formatNegativeCases=0;
for(const mutate of [x=>{x.slug='my-dance';},x=>{x.russian=x.russian.replace('Чарующий танец.','Мой танец.');},x=>{x.russian=x.russian.replace('14 (4d6)','13 (4d6)');},x=>{x.sourceFormattingRepair.rawEnglish+=' Edited.';},x=>{x.sourceFormattingRepair.sourceDocument='My notebook';}]){const changed=structuredClone(dance);mutate(changed);assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegativeCases++;}
has(1209,'выбирает её целью атаки','этот бросок атаки');
has(1210,'три атаки','четыре атаки Длинным мечом');
for(const i of [1212,1217,1221,1224]){has(i,'не являющееся Нежитью','более 2 раундов','даракхульской лихорадкой','в конце каждого своего хода');}
has(1214,'невраждебное','d4','если слышит и понимает','только от одной кости','капитан становится недееспособным');assert.doesNotMatch(selected(1214).russian,/дружественное|с преимуществом/);
has(1222,'одну атаку Укусом, одну атаку Когтем и одну атаку Боевой киркой','использует щит','одну атаку Когтем или Боевой киркой');
has(1223,'Телосложения со Сл 11','врезку Даракхульская лихорадка');has(1224,'Телосложения со Сл 12');
has(1225,'мёртв не дольше 1 часа','В конце своего следующего хода','имущество не затрагиваются','Исполнение желаний');
has(1226,'школы Воплощения или Некромантии','+5','проверке заклинательной характеристики','независимо от уровня заклинания');
has(1227,'Теневом языке','только солнечный свет','не принадлежащее к тёмному народу','до начала своего следующего хода');
has(1228,'Среднего или меньшего размера','с преимуществом','не может совершать атаки Сдавливанием','<br>','не расходуя своё перемещение','проверке Силы со Сл 13');
has(1229,'Если цель проваливает спасбросок, уже будучи сбитой с ног','она опутана','пока тёмная мантия прикреплена');
has(1230,'полученного некротического урона','продолжительный отдых');assert.doesNotMatch(selected(1230).russian,/умирает/);has(1233,'причинённого некротического урона','Существо умирает','до 0');
for(const i of [1231,1235])has(i,'10 минут','немагический','коснуться иллюзии','5 кубических футов');
has(1232,'атака должна попасть','заклинание должно подействовать');has(1234,'существо, которое дау видит','атакует его или выбирает его целью');
has(1236,'40 футов по прямой','Огромного или меньшего размера','впервые за это перемещение','54 (12d8)','14 (4d6)','предотвращает ошеломление');
has(1237,'до начала своего следующего хода','20 футов и тусклый свет ещё на 20 футов','коснувшееся','попавшее','прекращает лететь');
has(1238,'Телосложения со Сл 19','ослеплено до конца своего следующего хода');
const terminologyRules=read('docs/localization/terminology-scan-rules.json');
for(const i of [1199,1202]){const row=selected(i),key=row.registryKey+':'+row.ability+':'+row.sourceSha256;const exception=terminologyRules.reviewedExceptions.find(x=>x.scope==='printed-registry'&&x.key===key&&x.kind==='perception');assert.ok(exception);assert.equal(exception.english,row.english);assert.equal(exception.russian,row.russian);assert.ok(exception.reason.includes('Плохое восприятие глубины'));}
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
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,formatNegativeCases,existingDependencies:review.existingDependencies.length,sourceSpecificRulesPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
