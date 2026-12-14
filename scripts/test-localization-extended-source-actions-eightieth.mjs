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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eightieth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 27);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 23);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 13);
assert.equal(new Set(review.entries.map(row => row.document)).size, 5);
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
assert.equal(review.existingDependencies.length,16);const formatNegatives=0;
has(3149,'на 1 минуту','Харизмы Сл 16','недееспособно','не избегает провоцированных атак','не от дриады','Среднего или меньшего','без проверки','на 20 футов','бросается вниз','падает'.replace('падает','приземляется ничком'),'в конце каждого своего хода');
has(3150,'20 футов по прямой','ещё 6 (1d12)','Силы Сл 13','с помехой','5 футов');
has(3152,'невраждебным','видят или слышат','реакцией','с преимуществом');has(3153,'кость экспертности (1d4)','бросков атаки и спасбросков','не может выбрать целью себя');assert.doesNotMatch(selected(3152).russian+selected(3153).russian,/капитан/);
has(3154,'атакует','пределах 5 футов','помеху для этой атаки','видеть атакующего и держать щит');
has(3155,'5 (1d6 + 2)','или 9 (2d6 + 2)','союзника, который не является недееспособным');
has(3157,'Ловкости Сл 22','58 (9d12)','падает ничком и становится опутанным','не падает ничком и не становится опутанным','проверку Силы (Атлетика) или Ловкости (Акробатика) Сл 20');
has(3161,'Ловкости Сл 13','7 (2d6)');has(3162,'хиты союзника','уменьшаются до 0','до половины своей скорости','Ударом головой');assert.doesNotMatch(selected(3162).russian,/умрёт|погибнет/);
has(3163,'3 (1d6)','ослеплена до конца своего следующего хода');assert.doesNotMatch(selected(3163).russian,/спасброс/);
has(3164,'Ударом ногой','Липким языком');has(3165,'12 (2d6+5)','Силы Сл 15','до 15 футов');has(3166,'Телосложения Сл 15','не становится ошеломлённым','под водой','с помехой','27 (6d8)','вместо 18 (4d8)');
has(3167,'обе атаки попадают по одному','Телосложения Сл 15','Болотного разжижения');has(3168,'обе атаки попадают','не являющемуся Конструктом или Нежитью','Телосложения Сл 13','Гниение мумии');
has(3169,'Мудрости Сл 13','до конца своего следующего хода','на 5 или больше','парализованной на тот же срок');assert.doesNotMatch(selected(3169).russian,/24|иммунитет/);
has(3170,'две атаки Благословенным хопешем и одну атаку Гниющим кулаком','четыре атаки Божественным разрядом','Одну атаку','Колдовства');
has(3171,'11 (2d6+4)','14 (4d6)','или излучением по выбору');has(3172,'13 (2d8+4)','21 (6d6)','Телосложения Сл 17','Гниение мумии');has(3173,'21 (5d6+4)','или излучением по выбору');
has(3174,'2d6 **скелетов** или **зомби**','1d4 **спектров** или 2 **мумии**','через 1d4 раунда','на 1 час','бонусным действием','любым количеством','суммарный показатель опасности не превышает 6');
has(3175,'кроме себя','восстанавливает 14 (4d6) хитов','свой следующий бросок атаки до начала следующего хода лорда-мумии');assert.doesNotMatch(selected(3175).russian,/временные/);
has(3176,'не более чем на два','Мудрости Сл 17','до конца своего следующего хода','на 5 или больше');
has(3181,'14 (2d10+3)','Сл высвобождения 13','только схваченное','с преимуществом');has(3182,'Силы Сл 13','до начала следующего хода муренида','не более 300 фунтов','никто не носит и не держит','простым инструментом');
has(3183,'Один Зверь со скоростью плавания','Мудрости Сл 12','на 1 день','муренид не умрёт','больше чем на 1 милю','не может совершать реакции','на одном плане','любого вреда');assert.doesNotMatch(selected(3183).russian,/24 часа|концентраци/);
has(3184,'9 (1d6 + 6)','Сл высвобождения 18','Среднего или меньшего','двух других существ','цель опутана');
for(const row of review.entries)assert.doesNotMatch(row.russian,/[А-Яа-яЁё][A-Za-z]|[A-Za-z][А-Яа-яЁё]/);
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
