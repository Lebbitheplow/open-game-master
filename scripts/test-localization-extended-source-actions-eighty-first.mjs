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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighty-first-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 40);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 26);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 17);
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
assert.equal(review.existingDependencies.length,12);const formatNegatives=0;
has(3185,'Среднего или меньшего','захват оканчивается','14 (4d6)','в начале каждого хода мургрика','20 урона за один ход','в конце этого хода','Телосложения Сл 14','только одно существо','10 футов перемещения','снаружи ничком');
has(3186,'которое слышит его','Мудрости Сл 14','21 (6d6)','на 1 минуту','не становится испуганным','в конце каждого своего хода');
has(3187,'Сдавливанием','укусом');has(3188,'21 (3d10 + 5)','убивает цель','голову');has(3189,'Интеллекта больше 3','Мудрости Сл 16','реакцией','до своей скорости','избегая опасностей, но не провоцированных атак','магический эффект очарования');
has(3190,'на 1 минуту','в начале'.replace('в начале','начинающее свой ход'),'Телосложения Сл 11','в конце каждого своего хода','В течение 1 часа','Мудрости (Внимательность) и Мудрости (Выживание)','не менее 10 минут');has(3193,'Как у кабарги','12');
has(3192,'0 фт.','в пространстве роя','18 (4d8)','или 9 (2d8)','не больше половины хитов');
has(3195,'Мудрости Сл 13','5 (2d4)','до конца своего следующего хода','скорость'.replace('скорость','Скорость'),'уменьшается вдвое','не может совершать реакции');assert.doesNotMatch(selected(3195).russian,/Телосложения/);
for(const i of [3196,3201]){has(i,'Среднего или большего','восстанавливает'.replace('восстанавливает','восстанавливает'),'другой миколид уже использовал');assert.doesNotMatch(selected(i).russian,/временных/);}has(3196,'5 (2d4)');has(3201,'7 (2d6)');
has(3197,'две атаки Грибным посохом','Метание сока');has(3198,'11 (2d8+2)','4 (1d8)','в начале каждого своего хода','действием соскрести сок');
has(3199,'ощущает','120 футов','радиусом 15 футов','не являющееся миколидом','Телосложения Сл 14','13 (3d8)','5 (2d4) временных хитов');
has(3200,'Мудрости Сл 14','9 (2d8)','на 1 минуту','получает урон','действием будит');assert.doesNotMatch(selected(3200).russian,/повторять|повторить/);
has(3202,'в начале хода мюлинга','уже находилась в его захвате','попадает автоматически');
has(3203,'Среднего или большего','Маленькое — по шею','следующего хода мюлинга','считается ошеломлённым','Силы (Атлетика) Сл 20','только одна проверка','иначе как магией','Телосложения Сл 10','модификатору Телосложения + 1','сразу начинает задыхаться','четыре минуты, разделённые на число копающих','половиной копающего');assert.doesNotMatch(selected(3203).russian,/минимум|не менее 1/);
has(3204,'Ловкости Сл 13','не может атаковать','17 (5d6)','в начале каждого хода мюлинга');
has(3205,'прикрепление оканчивается','опутано','не может дышать и вставать','в том числе само погребённое','проверку Силы Сл 13');assert.doesNotMatch(selected(3205).russian,/ошеломл/);
for(const i of [3206,3209]){has(i,'атака заклинанием','1 цель','15 футов','уменьшается вдвое до конца её следующего хода');assert.doesNotMatch(selected(i).russian,/спасброс|урона/);}has(3213,'10 футов','уменьшается на 5 футов');assert.doesNotMatch(selected(3213).russian,/вдвое/);
for(const i of [3207,3211])has(i,'Каменная стена','только одну панель','10 фт. × 10 фт.','КД 13 и 15 хитами');
for(const i of [3208,3212,3214])has(i,'30 футов','куб с ребром 5 футов','карикатуры','колонии','10 футов','из земли или камня','постоянны');
has(3210,'18 (4d8)','Интеллекта Сл 15');has(3215,'Когтем Пустоты','Заряд Пустоты');has(3216,'5 (1d6 + 2)','4 (1d8)','Телосложения Сл 13','на 10 футов до конца её следующего хода');has(3217,'не более чем трём','Мудрости Сл 13','до конца своего следующего хода');has(3218,'выбирает его целью','спасбросок Телосложения','выше броска атаки');assert.doesNotMatch(selected(3218).russian,/выше или равен|попадает/);
has(3219,'три атаки Героическим выпадом','вместо одной атаки');has(3220,'Максимум хитов','полученного урона некротической энергией','восстанавливает столько же','продолжительный отдых','максимум хитов до 0','Телосложения Сл 16','Могильная оспа');
has(3221,'Сл высвобождения 12','против другой цели','плыть с полной скоростью');has(3222,'Только в облике дрейка','20-футовый','ядовитого, парализующего или усыпляющего');
has(3223,'18 (4d8)','Телосложения Сл 17','предотвращает состояние','в конце каждого своего хода','9 (2d8)','при успехе отравление оканчивается');
has(3224,'Телосложения Сл 17','на 2d4 раунда','в конце каждого своего хода');has(3225,'Телосложения Сл 17','на 6 раундов','в конце каждого своего хода');assert.doesNotMatch(selected(3225).russian,/получает урон/);has(3226,'одну атаку укусом и две атаки когтем либо три атаки ударом');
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
