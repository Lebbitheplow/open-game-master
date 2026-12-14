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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighty-second-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 35);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 26);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 18);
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
assert.equal(review.existingDependencies.length,9);const formatNegatives=0;
has(3227,'одно из следующих');has(3228,'60-футовым','Телосложения Сл 17','40 (9d8)','отравленным на 1 минуту','в конце каждого своего хода');has(3229,'30-футовым','Телосложения Сл 17','парализованным на 1 минуту');has(3230,'20 футов','на 10 минут','получает урон','действием будит');assert.doesNotMatch(selected(3230).russian,/повторить|повторять|раунд/);
has(3231,'две Когтями-ножницами и одну Хвостом-косой','обе атаки','по одной цели','Ловкости Сл 14','7 (2d6)');
has(3232,'28 (4d8+5)','испуганному','восстанавливает хиты','половине причинённого урона');has(3233,'20 футов','до 0 или оно умирает','до своей скорости','не провоцируя атаки','на 5 футов','удвоенному показателю опасности или удвоенному классовому уровню','следующий спасбросок от смерти');
has(3234,'цель видит','Мудрости Сл 12','до конца следующего хода Налусы Фалайи');
has(3235,'четыре атаки Корнями или Шипами');has(3236,'18 (2d10+7)','Сл высвобождения 18','опутана','3 (1d6)','в начале каждого своего хода','четыре корня');has(3237,'захват оканчивается','опутана','не может дышать и вставать','в том числе сама жертва','проверке Силы Сл 18');
has(3238,'не является Нежитью или Конструктом','Телосложения Сл 13','теряет 2 (1d4) хита','в начале каждого своего хода','Любое существо может действием','магическое лечение');
has(3239,'18 (2d12+5)','Сл высвобождения 18','автоматически попадать','против других целей');has(3240,'назад','90 футов и шириной 10 футов','15 футов от пространства, которое покинул','Телосложения Сл 18','45 (10d8)','20 футов','не отталкивается и не падает ничком');has(3241,'выбирает его целью','+5 к КД до начала своего следующего хода');assert.doesNotMatch(selected(3241).russian,/попадает/);
has(3242,'сколько у неё голов');has(3243,'Ловкости Сл 17','21 (6d6) урона ядом и 18 (4d8) урона некротической энергией','половину');
has(3251,'спасброске Силы Сл 16','11 (2d6+4)');has(3252,'две атаки Цепным хлыстом');has(3253,'четыре цепи','каждая','одну цель');has(3254,'Ловкости Сл 15','21 (6d6)','на 5 или больше','до 15 футов','не падает ничком');
has(3255,'не более двух','120 футов','не может выбрать точку в пределах 10 футов','5 футов','Телосложения Сл 15','14 (4d6)','от обеих точек','с помехой, но получает урон только от одного эффекта');has(3256,'20 футов','35 (10d6)','одну степень истощения','не получает степень истощения');
has(3257,'Среднего или меньшего','Ловкости Сл 16','14 (4d6)','в начале каждого хода неофрона','Гуманоид умирает','в вурдалака','в начале'.replace('в начале','В начале своего следующего хода'),'сразу после него','20 урона за один ход','Телосложения Сл 20','10 футов','5 футов перемещения');
has(3258,'Телосложения Сл 19','на 1 минуту','получения урона','действием','драконорождённые','с помехой');has(3259,'автоматически преуспевает','не получает урона, если при успешном спасброске обычно получил бы половину');
has(3260,'Ударом шипами','Выстрел шипом');has(3261,'Телосложения Сл 16','вдвое до конца её следующего хода','При критическом попадании','не совершает спасбросок','парализованной');
has(3262,'радиусом 15 футов','перемещается вместе с ним и огибает углы','концентрацию','10 минут','оттенках серого','никакой естественный свет','полностью находящиеся','иммунитет к урону звуком','оглохшие','вербальным компонентом','2-го уровня или ниже');
has(3263,'две атаки когтем или Зарядом похищения удачи');has(3264,'22 (4d8 + 4)','проверки характеристик и броски атаки','до конца своего следующего хода');assert.doesNotMatch(selected(3264).russian,/спасброс/);
has(3265,'кроме самого нични','+1 к спасброскам','не более трёх','четвёртый','самого старого','не тратя действия');has(3266,'снаряжением','120 футов','видимое свободное пространство');has(3267,'Сл высвобождения 12','две клешни','одну цель');has(3268,'Причинение скорби','Затем','две атаки','Одну атаку','Колдовства');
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
