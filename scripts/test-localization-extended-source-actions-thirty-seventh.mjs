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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-seventh-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 39);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 28);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 16);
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
assert.equal(review.existingDependencies.length,1);
has(1551,'две атаки Когтем и одну атаку Волосами','каждую из которых','одной атакой Поцелуем');
has(1552,'14 (2d10 + 3)','20 футов','Сл высвобождения 16','три существа');
has(1553,'схвачена и находится рядом','Харизмы со Сл 15','Сила уменьшается на 1d6');assert.doesNotMatch(selected(1553).russian,/психической|продолжительный|умирает|5 футов/);
has(1554,'три атаки Волосами','заменить одну атаку');
has(1555,'12 (2d8 + 3)','Большого или меньшего размера','КД 15; 15 хитов','иммунитет');assert.doesNotMatch(selected(1555).russian,/КД 19|сопротивление/);
has(1556,'5 футов','она удерживает в захвате','10 (3d6)','Сила уменьшается на 1d6','Сила не уменьшается','продолжительный отдых','Сила уменьшается до 0');
has(1557,'гуманоидного телосложения','бонусным действием','физической проверки','действием','проверке Интеллекта (Анализ) со Сл 15');assert.doesNotMatch(selected(1557).russian,/спасбросок/);
has(1558,'пять атак','вместо двух');
has(1559,'Большого или меньшего размера','Ловкости со Сл 16','4 ловчих кувшина','только одно существо','30 или больше урона','Телосложения со Сл 14 в конце того хода','15 футов перемещения');assert.doesNotMatch(selected(1559).russian,/спасброске Телосложения со Сл 16|проверку Силы/);
has(1560,'обе атаки','по одному существу','Силы со Сл 14','до конца своего следующего хода');
has(1561,'Зверя или Гуманоида','Мудрости со Сл 14','не находится под её контролем','до двух существ');
has(1562,'1 роя крыс','инициативы 20 следующего раунда','на 1 час','срок оканчивается досрочно','бонусным действием');assert.match(selected(1562).russianName,/21 хит или меньше/);
has(1563,'Мудрости со Сл 13','14 (4d6)','испуганное дубиусом','с помехой');
has(1564,'При провале','в свой следующий ход совершить одну атаку','при необходимости переместившись','При успехе','не может помогать им или получать от них помощь','заклинаний и действия Помощь');
has(1565,'бросить d6','вычесть результат','атака промахивается','ошеломлённым до начала следующего хода дубиуса');
has(1566,'восстанавливает хиты','половине восстановленного существом');assert.doesNotMatch(selected(1566).russian,/временные/);
has(1567,'промахивается','видит в пределах 5 футов','с преимуществом');
has(1568,'две атаки Рапирой и одну атаку Кинжалом');
has(1569,'20/60 футов','14 (4d6)','Телосложения со Сл 14','в конце каждого своего хода');
has(1570,'тусклом свете или темноте','свободном пространстве','видит','бонусное действие');
has(1571,'добавляет 2 к своему КД','одной атаки оружием','другого двергара','тоже держит щит');
has(1573,'15 (2d10 + 4)','10 (3d10)','Телосложения со Сл 15');
has(1574,'Смертным роком','Телосложения со Сл 15','до 0','24 часа');assert.doesNotMatch(selected(1574).russian,/половины/);
has(1575,'попадает рукопашная атака','Гибельному взору','всё равно должно совершить спасбросок','с преимуществом');
has(1576,'три атаки','Некротическим зарядом','заменить одну атаку');
has(1577,'11 (2d6 + 4)','10 (3d6)','Телосложения со Сл 17');
has(1578,'Телосложения со Сл 17','ниже половины максимума','При успехе','24 часа');
has(1579,'на 1 час','только одно существо','предыдущей цели оканчивается','на одном плане существования');
has(1580,'всех существ','больше не схвачено','18 (4d8)','в начале каждого хода дюнного мимика','проверку Силы со Сл 15');
has(1581,'три атаки Ложноножкой','Поглощения');
has(1582,'Большого или меньшего размера','Телосложения со Сл 15','10 (3d6) рубящего урона','не больше двух');assert.doesNotMatch(selected(1582).russian,/18 \(4d8\)|полное укрытие|проверку Силы/);
has(1583,'1d4 кабанов, удавов или волков','1 дитя терновника','через 1d4 раунда','срок оканчивается досрочно');
has(1584,'4 (1d8)','Телосложения со Сл 13','в конце каждого своего хода');
has(1585,'Сл высвобождения 14','ещё никого не удерживает в захвате');
has(1586,'атаку Щупальцем','Среднего или меньшего размера','захват оканчивается','только одно существо','10 или больше урона','в конце того хода','обычный урон от падения','Предсмертных спор','с помехой');
for(const i of [1587,1588]){has(i,'теряет 2 (1d4) хита','в начале своего следующего хода');assert.doesNotMatch(selected(i).russian,/получает 2 \(1d4\) урона/);}
has(1589,'Ловкости со Сл 11','5 (2d4)','ослеплённым на 1 минуту','половину урона и не становится ослеплённым','в конце каждого своего хода');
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
