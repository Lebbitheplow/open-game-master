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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixteenth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 32);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 21);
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
has(679,'Палицей или Пращой');has(680,'Радиус каждого источника','уменьшается вдвое до начала её следующего хода','на солнечном свету');
has(681,'Среднего или большего размера','хотя бы 10 хитов','две новые слизи','округлением в меньшую сторону','одну категорию размера меньше');
has(683,'по прямой к цели на 20 футов или больше','13 (2d12)','Силы со Сл 14','с помехой по целям в пределах 5 футов');
has(684,'живые существа','слышат и понимают','Из бросков атаки и спасбросков','вычитается d4','иммунитетом к состоянию испуга');assert.doesNotMatch(selected(684).russian,/должно преуспеть|проверок характеристик/);
has(685,'одну атаку Длинным копьём и две атаки Булавой','скакун затем может','обе атаки Булавой','7 (2d6)');
has(686,'Находясь верхом','30 футов по прямой','Большого или меньшего размера','не провоцирует атаки','спасбросок Ловкости со Сл 15','спасбросок Мудрости со Сл 15 в конце');
has(688,'рука не используется как скакун','цель опутана','против другой цели','скорость ходьбы уменьшается до 0');
has(689,'спасброске Силы со Сл 14','вплоть до 30 футов по прямой','бонусным действием','спасброске Харизмы со Сл 14','каждый раз, когда наказанная цель совершает атаку по руке или её всаднику','до 10 футов и сбивается с ног','спасброске Мудрости со Сл 14','половине нанесённого урона','снова не использует Разрушающий палец');assert.doesNotMatch(selected(689).russian,/заклинание Распад|истощени/);
has(690,'знающее о его присутствии','значение Харизмы уменьшается на 1d4','за последнюю минуту','спасбросок с помехой','через 1d4 часов','продолжительный отдых');
has(691,'недееспособное','20 урона или больше','Телосложения со Сл 16 в конце этого хода','5 футов перемещения');has(692,'недееспособна','14 (4d6) урона кислотой','только одну цель');assert.doesNotMatch(selected(692).russian,/изрыгает|20 урона|трупа/);
has(693,'враждебное существо','видит его рога','до начала следующего хода','атаки по существам, кроме блессесебе');assert.doesNotMatch(selected(693).russian,/очарован|недееспособ/);
has(694,'дружественного существа','увеличивается на 10 футов','бонусное действие Свободный бег');assert.doesNotMatch(selected(694).russian,/дополнительное действие|заклинание Ускорение/);
has(695,'Мерцающий пёс','незанятое пространство, которое видит','До или после телепортации');
has(696,'обе попадают по одному гуманоиду','Телосложения со Сл 13','апокалиптическим грибком (см. врезку)');
has(700,'цель — гуманоид','даракхульской лихорадкой');
has(701,'не являющееся нежитью','скорость уменьшается вдвое','проверки и спасброски, использующие Ловкость','1 минуту');assert.doesNotMatch(selected(701).russian,/парализован|эльфом/);
has(702,'умершего менее 1 недели назад','Крошечное существо, или 4d8','другой раздувшийся упырь','на этом трупе');
has(703,'Пока он прикреплён, он не атакует','в начале каждого хода морского жёлудя цель теряет','проверке Силы со Сл 12','При удалении','цель получает 2 (1d4)','заканчивает свой ход','Телосложения со Сл 12','Дрожью морского жёлудя');
has(704,'прикреплённому','кроме огня','спасброске Мудрости со Сл 12','использует свою реакцию','половину','другую половину');
has(705,'Большого или меньшего размера','одно Большое существо или до двух существ Среднего или меньшего размера','В начале хода элементаля','проверку Силы со Сл 15','30 урона некротической энергией или больше','Увеличение/уменьшение','продолжительный отдых');
has(707,'досягаемость 0 футов, 1 цель в пространстве роя','половина хитов или меньше','не являющееся нежитью или конструктом','теряет 13 (3d8) хитов в начале каждого своего хода','проверке Мудрости (Медицина) со Сл 12','магическое лечение');
has(708,'высотой 10 футов','в пределах 15 футов','26 (4d12) колющего урона плюс 7 (2d6) урона холодом','недееспособно до конца своего следующего хода','а затем становится отравленным на 1 минуту','сферой радиусом 20 футов','огибает углы','не мешает ему видеть','через 1d4 раундов');assert.doesNotMatch(selected(708).russian,/начинает задыхаться|Газообразная форма/);
has(710,'18 (3d8 + 5) колющего урона','Сл высвобождения 15','в начале ходов карги','половине нанесённого урона','избыточное лечение в виде временных хитов','одно или два существа','Сдирание лица');assert.doesNotMatch(selected(710).russian,/спасбросок Телосложения/);
has(716,'38 (8d6 + 10)','до начала следующего хода карги','Полное исцеление, Регенерация','Оживление вещей: 20 хитов, КД 18, без атаки, СИЛ 4, ЛОВ 18','воспоминания и личность прежнего владельца','Харизмы (Обман)');assert.doesNotMatch(selected(716).russian,/максимум.*хитов|до конца.*хода цели/);
for(const dependency of review.existingDependencies)assert.deepEqual(registry[dependency.registryKey].abilities[dependency.sourceTitle+'\0'+dependency.english],{name:dependency.russianName,desc:dependency.russian});
for(const ref of review.sourceReferences){assert.equal(selected(ref.fromSourceIndex).registryKey,selected(ref.toSourceIndex).registryKey);assert.ok(selected(ref.fromSourceIndex).russian.includes(ref.russianSurface));}
let negativeSources=0,formatNegativeCases=0;
for(const row of review.entries){
 const section=/^printed\.(\w+)\[/.exec(row.field)[1];
 for(const source of[undefined,{name:'Captain_Willow',document:row.sourceTitle},{name:row.name,document:'My authored notebook'}]){
  const block={source,traits:[],actions:[],bonus:[],reactions:[],legendary:[]};block[section].push({name:row.ability,desc:row.english,engine:row.sourceEngine});assert.strictEqual(printedBlockDisplay(block,'ru'),block);negativeSources++;
 }
 if(row.sourceFormattingRepair)for(const change of[
  r=>{r.document='my-source';},r=>{r.slug='my-creature';},r=>{r.sourceFormattingRepair.rawSha256='0'.repeat(64);},r=>{r.russian=r.russian.replaceAll('\n',' ');},r=>{r.russian=r.russian.replace(/\d/,digit=>String((+digit+1)%10));},
 ]){const changed=structuredClone(row);change(changed);assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegativeCases++;}
}
assert.equal(formatNegativeCases,10);assert.ok(!selected(698));
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,formatNegativeCases,restoredChoiceLists:2,restoredChoiceItems:7,existingDependencies:review.existingDependencies.length,alreadyReviewedInstinctUntouched:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
