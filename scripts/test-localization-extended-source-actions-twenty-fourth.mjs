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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twenty-fourth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 35);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 28);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 19);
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
has(971,'Ловкости со Сл 14','21 (6d6)','магический предмет, эффект заклинания или заклинатель','урон силовым полем','из жизненной энергии','словно преуспел');
has(972,'схваченное чуулом','Телосложения со Сл 14','отравлено на 1 минуту','существо парализовано','в конце каждого своего хода');
has(973,'оглохшим и не сможет говорить','1 минуты');has(974,'обе атаки','Среднего или меньшего размера','Пожирающие объятия');
has(975,'полное укрытие','в начале каждого хода сипактли','проверке Силы со Сл 14','только одну цель');assert.doesNotMatch(selected(975).russian,/спасброске Силы|захват оканчивается/);
has(976,'слышит песню','Харизмы со Сл 14','10 минут','другое существо действием','конструктов и нежить');
has(977,'Распылением желчи или Брызгами сока','25 футов прямо');has(979,'спасброске Силы со Сл 13','один удерживаемый предмет','10 футов');assert.doesNotMatch(selected(979).russian,/урона/);
has(982,'Вместо нанесения урона','или один предмет, который несёт','рубашка или доспех','5 футов');
has(984,'максимум её хитов','величину нанесённого урона','умирает','до 0','Высшее восстановление');
has(985,'Лепки руки','Силы со Сл 16','сбита с ног при дробящем','оттолкнута на расстояние до 10 футов','на 10 футов до конца её следующего хода при рубящем');
has(986,'бонус +2 к КД','спасброски Ловкости с преимуществом','бонусным действием','Ударом');
has(987,'Сл высвобождения 11','две атакующие лозы','только одно существо');assert.doesNotMatch(selected(987).russian,/опутана|урона/);
has(988,'спасброске Силы со Сл 11','5 (2d4) дробящего');assert.doesNotMatch(selected(988).russian,/протискива/i);
has(990,'Большого или меньшего размера','с преимуществом','к голове цели','не может дышать','в начале каждого хода плащевика','не расходуя собственного перемещения','проверке Силы со Сл 15');
has(991,'не является аберрацией','40 (9d8)','не становится испуганным');
has(992,'не находится на ярком свету','1 минуты или до попадания','Скрытности плащевика равно 20','с помехой');assert.doesNotMatch(selected(992).russian,/невидим|бонус.*20|\+20/);
has(993,'Адский источник энергии','20-футовым','22 (4d10)','Ловкости со Сл 14');
has(995,'Бонусным действием','из меча в молот или обратно','между дробящим и рубящим');has(996,'58 (13d8) урона излучением');
has(997,'Телосложения со Сл 11','всё, что сейчас держит');assert.doesNotMatch(selected(997).russian,/Силы/);
has(998,'дробящему, колющему и рубящему','иммунитет к состоянию сбитый с ног','один предмет своего размера или меньше','никто не носит и не несёт','Бонусным действием');
has(999,'11 (2d10) урона ядом','отравленной на 1 минуту');assert.doesNotMatch(selected(999).russian,/повторить спасбросок/);
has(1000,'половина урона ядом','Телосложения со Сл 10');has(1001,'до 4 существ');has(1002,'не может совершать реакции до начала своего следующего хода');
has(1003,'+5 к броскам атаки, броскам урона и проверкам характеристик','до конца следующего хода дирижёра','от 1 до 4','При результате 5 или 6','Метрономическая аура','короткого отдыха');assert.doesNotMatch(selected(1003).russian,/умирает|теряет.*хит|бонус.*спасброск/);
has(1004,'до начала следующего хода дирижёра','Телосложения для поддержания концентрации','бросить d4');has(1005,'конструкт уничтожен','7 (2d6)','Ловкости со Сл 12');
has(1006,'дистанция 5/15 футов','20-футовым тросом','действием освободить','проверке Силы со Сл 10','Нанесение сети 5 рубящего урона также освобождает','до четырёх сетей');has(1007,'10 (3d6)','Ловкости со Сл 13');
for(const dependency of review.existingDependencies)assert.deepEqual(registry[dependency.registryKey].abilities[dependency.sourceTitle+'\0'+dependency.english],{name:dependency.russianName,desc:dependency.russian});
for(const ref of review.sourceReferences){assert.equal(selected(ref.fromSourceIndex).registryKey,selected(ref.toSourceIndex).registryKey);assert.ok(selected(ref.fromSourceIndex).russian.includes(ref.russianSurface));}
assert.deepEqual(review.pendingDependencies.map(row=>[row.sourceIndex,row.otherSourceIndex,row.russianName]),[[981,983,'Отдача приказов']]);assert.equal(review.pendingDependencies[0].status,'resolved');assert.equal(review.pendingDependencies[0].resolvedBy,'city-watch-orders-recovery-review');
let negativeSources=0;
for(const row of review.entries){
 const section=/^printed\.(\w+)\[/.exec(row.field)[1];
 for(const source of[undefined,{name:'Captain_Willow',document:row.sourceTitle},{name:row.name,document:'My authored notebook'}]){
  const block={source,traits:[],actions:[],bonus:[],reactions:[],legendary:[]};block[section].push({name:row.ability,desc:row.english,engine:row.sourceEngine});assert.strictEqual(printedBlockDisplay(block,'ru'),block);negativeSources++;
 }
}
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,existingDependencies:review.existingDependencies.length,resolvedKnownMissingSource:983,sourceSpecificRulesPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
