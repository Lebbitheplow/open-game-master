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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventy-second-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 28);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 22);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 15);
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
assert.equal(review.existingDependencies.length,20);let formatNegatives=0;
has(2855,'Захватом лица','Взмахом когтем');
has(2856,'уже прикреплён к цели, он не причиняет урона','до конца своего следующего хода','скорость также становится равна 0','не может получать никаких бонусов к скорости','проверке Силы Сл 14','5 футов перемещения');
has(2857,'60-футовым конусом','Ловкости Сл 16','35 (10d6) урона кислотой');
has(2861,'3d6 лосей или кабанов','1d4 гигантских кабанов','1 слона','через 1d4 раунда','сумма их ПО не превышает 8');
has(2862,'без затрат перемещения','40 хитов','бонусы Владыки к спасброскам','ждать 1 час');
has(2865,'одного гуманоида','видит или слышит','Мудрости Сл 17','не контролирует цель','прямо или косвенно','её спутники','другом плане существования','бонусным действием');
has(2866,'Мудрости Сл 17','на 2 раунда','той же лорелеи','24 часов');
has(2867,'Психическим выбросом','Порочного поцелуя');
has(2868,'одно согласное существо либо существо, которое недееспособно или опутано','14 (2d8 + 5)','восстанавливает столько же хитов');
has(2869,'Мудрости Сл 15','до конца своего следующего хода','После успешного спасброска');assert.doesNotMatch(selected(2869).russian,/окончания эффекта/);
has(2870,'Сл уменьшается на 2','бросок совершается с помехой','20 хитов','1 заряд','Магический резерв');
has(2871,'2 (1d4) урона ядом','Телосложения Сл 13','до конца своего хода');assert.doesNotMatch(selected(2871).russian,/следующего хода/);
has(2872,'досягаемость 60 фт.','цель опутана','тот же липкий язык');assert.doesNotMatch(selected(2872).russian,/урона|схвачена/);
has(2873,'Большого или меньшего размера','30 футов','бонусным действием','одну атаку укусом');
has(2874,'не более одной','молотом или метательным копьём');
has(2875,'касающееся земли существо','36 (8d8)','в конце своего следующего хода','10 (3d6)','не получает дополнительного урона звуком');
has(2876,'Харизмы Сл 16','Убывающей удачи','не получает проклятия','1 единицу удачи');
has(2877,'дважды использовать Метание лунного света');has(2878,'три атаки Метанием лунного света');
has(2879,'1d4 гигантских сов','исчадиями','но не его особенностью Световая бестелесность','25 процентов','1d4 раунда');
has(2880,'Взмахом хвоста','хопешем');
has(2881,'Сл высвобождения 12','не может кусать другую цель','Если цель — гуманоид','Телосложения Сл 12');
has(2882,'не схваченная крокодилом-оборотнем','7 (2d4+2) дробящего','Силы Сл 12');
has(2883,'Одну атаку метательным копьём можно заменить Сетью');
has(2884,'Если цель — гуманоид','Телосложения Сл 11');
has(2885,'5/15 фт.','бесформенных существ','Огромного или большего размера','проверке Силы Сл 11','5 рубящего урона (КД 10)','не причиняя ей вреда');
has(2886,'21 (6d6)','10 (3d6)','не больше половины хитов');
has(2887,'строго вверх','до скорости полёта роя','В конце своего хода','обычный урон от падения');
assert.ok(!review.entries.some(x=>x.sourceIndex>=2858&&x.sourceIndex<=2860),'The already reviewedLordZombieboundaryrecovery is preserved');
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
