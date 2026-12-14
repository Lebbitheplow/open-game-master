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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twentieth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 29);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 21);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 14);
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
let duplicateFields=0;
assert.equal(review.duplicateSourceFields.length,1);
for(const row of review.duplicateSourceFields){
 const prior=review.entries.find(value=>value.sourceIndex===row.sameAsSourceIndex);assert.ok(prior);assert.equal(prior.registryKey,row.registryKey);assert.equal(prior.ability,row.ability);assert.equal(prior.english,row.english);
 if(getEntryDetail){const entry=getEntryDetail('monsters',row.slug),actual=printedBlockOf(entry.data,entry.data.actions??[],entry.data.special_abilities??[],entry.data.bonus_actions??[]);actual.source={name:entry.name,document:entry.document};const field=/^printed\.(\w+)\[(\d+)\]$/.exec(row.field),source=actual[field[1]][+field[2]];assert.equal(source.name,row.ability);assert.equal(source.desc,row.english);assert.equal(source.engine,row.sourceEngine);const shown=printedBlockDisplay(actual,'ru')[field[1]][+field[2]];assert.equal(shown.name,prior.russianName);assert.equal(shown.desc,prior.russian);assert.equal(shown.engine,source.engine);}
 duplicateFields++;
}
const selected=index=>review.entries.find(row=>row.sourceIndex===index);
const has=(index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`);};
has(814,'Телосложения со Сл 17','36 (8d8)','оглохшими навсегда','Малым восстановлением');assert.doesNotMatch(selected(814).russian,/1 минуту|Сл 16/);
has(815,'одну атаку Укусом','одну атаку Рогами','две атаки Когтем');
has(816,'Сл высвобождения 16','Среднего или меньшего размера','не более двух существ');
has(817,'радиусе 15 футов','Телосложения со Сл 16','или сходной магией');assert.doesNotMatch(selected(817).russian,/Сл 17|1 минуту/);
has(818,'в начале каждого своего хода','два усика','только одну цель','до 0','восстанавливает 7 (2d6) хитов');
has(819,'вплоть до 30 футов','видит или ощущает','5 футов','10 футов','Силы со Сл 15','14 (4d6) дробящего','14 (4d6) урона звуком','Если в пределах этой дистанции нет свободного пространства','в пространстве панцирницы');assert.doesNotMatch(selected(819).russian,/Ловкости|рубящего/);
has(820,'видит или ощущает','видит или слышит панцирницу','Мудрости со Сл 15','до конца своего следующего хода','до начала своего следующего хода');
has(821,'Сл высвобождения 17','не может кусать другую цель');
has(822,'выбранное им существо','видит и слышит','120 футов','Мудрости со Сл 17','на 1 минуту','или эффект на нём оканчивается','этого буньипа','24 часа');
has(823,'может использовать','Затем','две атаки Ударом','обе атаки попадают','Большого или меньшего размера','Сл высвобождения 17','Поглощение');
has(824,'до трёх существ','которых видит','Ловкости со Сл 18','половину урона и не воспламеняется','какое-либо существо','действие на тушение','7 (2d6)','Вода не тушит');
has(825,'оканчивая этот захват','в начале каждого хода бутатша','четырёх целей Среднего','двух Больших целей','30 урона','Телосложения со Сл 21 в конце этого хода','10 футов','20 футов перемещения');
has(826,'с преимуществом','лишена уверенности');has(827,'Харизмы со Сл 12','5 (2d4)','лишённая уверенности','с помехой');assert.doesNotMatch(selected(827).russian,/испуган/);
for(const i of[828,830])has(i,'две атаки','Подтягивание');
has(829,'не является ни нежитью, ни конструктом','в начале каждого своего хода','Телосложения со Сл 13','максимум хитов','3 (1d6)','вдоволь воды','Высшее восстановление');assert.doesNotMatch(selected(829).russian,/галлон/);
has(831,'максимум хитов','предварительно выпив хотя бы один галлон воды','до 0');assert.doesNotMatch(selected(831).russian,/Высшее восстановление/);
has(832,'ниже половины','Ловкости со Сл 14','10 (3d6)');
has(833,'результат её спасброска равен 5 или меньше','на ту же длительность','пока не получит урон','другое существо действием');assert.doesNotMatch(selected(833).russian,/на 5 или|натуральн/);
has(834,'2 (1d4) урона некротической','в начале своего следующего хода');assert.doesNotMatch(selected(834).russian,/каждого/);
has(835,'коршун не удерживает в захвате другое существо','может автоматически попадать','против других целей');
has(836,'не может говорить и задыхается','за пределами 20 футов');
has(837,'две атаки Ударом','дважды использовать Стальной снаряд');has(838,'36 (8d8) колющего','не падает ничком','немедленно рассыпается');
has(839,'Телосложения со Сл 22','Силы уменьшается на 1d4','Силу до 0','продолжительного отдыха','Гуманоид, умерший от этого уменьшения','через 1d4 дней','его тело не уничтожат','не более пяти вампиров');
has(840,'4d6','2d6 вроков','перепончатыми крыльями вместо перьевых','телепатическим приказам','двадцати четырёх','двенадцати вроков');
has(841,'гася обычные и магические источники света','Ловкости со Сл 22','14 (4d6) урона огнём');assert.doesNotMatch(selected(841).russian,/половину|половин.*скорости/);
has(843,'5 (1d10) периодического рубящего урона','действием остановив кровотечение','магически вылечив цель');assert.doesNotMatch(selected(843).russian,/начале.*хода|конце.*хода/);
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
assert.equal(formatNegativeCases,0);
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:review.entries.length,duplicateFields,liveFields,negativeSources,formatNegativeCases,restoredChoiceLists:0,restoredChoiceItems:0,existingDependencies:review.existingDependencies.length,sourceSpecificRulesPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
