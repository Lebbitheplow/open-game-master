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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twenty-first-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 35);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 31);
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
const clauses={
844:['свободном пространстве','до конца следующего хода камбиона','Только камбион','14 (4d6)'],
845:['Мудрости со Сл 15','на 1 день','или его союзник','самоубийственное','является его союзником','этого камбиона на 24 часа'],
846:['союзнику','который слышит','доступная реакция','совершив действие или переместившись'],
860:['1 часа','1 минуту','проверки Харизмы с помехой'],
861:['другому капимедведю','новой целью атаки'],862:['30 футов','шириной 5 футов','Ловкости со Сл 13','10 (3d6) урона излучением'],
863:['7 (2d6)','Ловкости со Сл 13','При провале она опутана','При успехе её скорость вместо этого уменьшается вдвое','в конце каждого своего хода'],
864:['которое видит','2 (1d4) хита','1 минуты','1 хит в начале каждого своего хода'],
865:['трёх точек','которые видит','18 (4d8) рубящего'],
866:['400 футов по прямой','предметы Огромного или меньшего размера','сложной местностью','проверку Мудрости со Сл 15','инструментов навигатора'],
867:['32 (5d12)'],868:['26 (4d12)'],869:['Харизмы со Сл 11','до конца своего следующего хода','этой кошки','24 часа'],
870:['Каменная стена.','Расщелина.','Сотрясения.','по выбору катамаунта','окружила бы существо со всех сторон','использовать свою реакцию','перемещается вместе с краем','автоматически обрушивается','всех находящихся внутри существ на поверхность','Силы со Сл 14 предотвращает оба эффекта'],
871:['одну атаку Укусом и две атаки Когтем','три атаки Психическим зарядом','Колдовства'],
872:['Интеллект','не нуждаясь в компонентах заклинаний','Сл спасброска от заклинаний 15','1/день каждое'],
873:['4 к своему КД','одной атаки','должен видеть атакующего','30 футов'],
874:['до двух существ','14 (4d6)','7 (2d6)','половина хитов или меньше'],
875:['10 (3d6) урона ядом','семейства кошачьих','кошачьей фугой'],
876:['4 (1d8)','9 (2d8)','до 15 футов','Ловкости со Сл 12','Телосложения со Сл 12'],
877:['Каждый раз','на 5 футов','максимума в 15 футов','Класс Доспеха уменьшается на 1'],
878:['Все зелья','10 футов','Ловкости со Сл 13','отдельный спасбросок за каждое зелье'],
879:['две атаки Тараном','Одну атаку','Щупальцами'],
880:['22 (4d8 + 4)','Большого или меньшего размера','непосредственно перед попаданием','10 футов по прямой','с помехой'],
881:['7 (1d6 + 4)','14 (4d6)','парализована на 1 минуту','за пределами своего пространства','половину урона кислотой','с преимуществом'],
882:['парализованным его атакой Щупальцами','максимум хитов','на половину урона кислотой','вызвавшей паралич','равное этому уменьшению','продолжительного отдыха','до 0'],
883:['Среднего или меньшего размера','Сл высвобождения 15','не может атаковать Когтями другую цель'],
884:['Телосложения со Сл 13','14 (4d6)','продолжительный или короткий отдых','Малым восстановлением'],
885:['Попадание: цель отравлена на 1 минуту','Телосложения со Сл 13','пока отравлена таким образом'],
886:['+12 к попаданию','22 (4d6 + 8) рубящего','Силы со Сл 20'],
887:['+13 к попаданию','22 (4d6 + 8) рубящего','Силы со Сл 20'],
888:['Ловкости со Сл 14','24 (7d6)','в начале каждого своего хода','бонусным действием','ближайшей своей стене','проверке Силы со Сл 15','обычный урон от падения'],
889:['все существа в пределах 5 футов','Среднего или меньшего размера','Силы со Сл 14','на 10 футов от огра'],
890:['одну атаку Укусом и две атаки Ударом','Вместо Укуса','Хвостом'],
891:['26 (3d12+7) рубящего','Сл высвобождения 18','цель опутана','против другой цели'],
};
for(const[index,parts]of Object.entries(clauses))has(+index,...parts);
for(const i of[860,875])assert.doesNotMatch(selected(i).russian,/становится отравлен|станет отравлен/);
assert.doesNotMatch(selected(883).russian,/цель опутана/);assert.doesNotMatch(selected(888).russian,/спасброске Силы/);
const {contentName}=await import('../src/lib/content/names.ts');
for(const name of['Detect Thoughts','Divination','Confusion','Scrying','Suggestion'])assert.ok(selected(872).russian.includes(contentName('spells',name,'ru')));
assert.ok(selected(870).russian.includes(contentName('spells','Earthquake','ru')));
assert.equal(selected(870).sourceFormattingRepair.kind,'restore-explicit-published-inline-named-options');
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
assert.equal(formatNegativeCases,5);
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,formatNegativeCases,restoredChoiceLists:1,restoredChoiceItems:3,existingDependencies:review.existingDependencies.length,sourceSpecificRulesPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
