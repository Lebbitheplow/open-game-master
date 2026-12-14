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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighteenth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 32);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 23);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 13);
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
assert.equal(review.duplicateSourceFields.length,4);
for(const row of review.duplicateSourceFields){
 const prior=review.entries.find(value=>value.sourceIndex===row.sameAsSourceIndex);assert.ok(prior);assert.equal(prior.registryKey,row.registryKey);assert.equal(prior.ability,row.ability);assert.equal(prior.english,row.english);
 if(getEntryDetail){const entry=getEntryDetail('monsters',row.slug),actual=printedBlockOf(entry.data,entry.data.actions??[],entry.data.special_abilities??[],entry.data.bonus_actions??[]);actual.source={name:entry.name,document:entry.document};const field=/^printed\.(\w+)\[(\d+)\]$/.exec(row.field),source=actual[field[1]][+field[2]];assert.equal(source.name,row.ability);assert.equal(source.desc,row.english);assert.equal(source.engine,row.sourceEngine);const shown=printedBlockDisplay(actual,'ru')[field[1]][+field[2]];assert.equal(shown.name,prior.russianName);assert.equal(shown.desc,prior.russian);assert.equal(shown.engine,source.engine);}
 duplicateFields++;
}
const selected=index=>review.entries.find(row=>row.sourceIndex===index);
const has=(index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`);};
has(747,'не более чем четырём','которых видит','свою реакцию','не провоцирует атаки');
has(748,'одному дружественному','30 футов','одну атаку оружием');assert.doesNotMatch(selected(748).russian,/видит/);
has(749,'Слуг смерти');has(750,'Швырок');
has(755,'каждое враждебное существо');has(756,'31 (5d8 + 9)','Сила кости');
has(757,'с его обычной скоростью','не действующая по области','50 процентов');assert.doesNotMatch(selected(757).russian,/Большого|только одно|с преимуществом/);
has(758,'Харизмы со Сл 15','шипастый дьявол или лемур','с помехой','рукопашную или дальнобойную','по выбору дьявола','немедленно падает ничком','в свой следующий ход','не избегает местности, наносящей урон');
has(759,'две атаки Когтем или одну атаку Когтем и одну атаку Укусом');
has(760,'гуманоида Маленького размера','Крошечных костей','не может восстанавливать хиты или получать временные хиты','пространство другого существа');
has(761,'18 (3d8 + 5) урона плюс 1d4 урона Силе','Сл 17','количество раундов, равное 1d4 + 1','втором спасброске Телосложения со Сл 19');assert.doesNotMatch(selected(761).russian,/колющего|некротической|до 0|отдыха/);
has(762,'66 (12d10)','теряют 1d6 Силы','предотвращает потерю Силы','через один раунд');
has(763,'18 (3d8 + 5) колющего','9 (2d8) урона некротической','Силу до 0','короткого или продолжительного отдыха','Телосложения со Сл 17');assert.doesNotMatch(selected(763).russian,/парализован|Сл 19/);
has(764,'Ловкости со Сл 17','иначе получит 13 (3d8)','оно также должно преуспеть в спасброске Телосложения');assert.doesNotMatch(selected(764).russian,/половину|При провале.*Телосложения/);
has(765,'55 (10d10)','Силы уменьшается на 1d6','Силу до 0','короткого или продолжительного отдыха');
has(766,'не являющемуся конструктом или нежитью','только в уплотнённом облике','количества минут, равного общему урону','бонусным действием');
has(767,'обе атаки наносят урон одному и тому же существу','Сл 16','парализована на 1 минуту','в конце каждого своего хода');
has(768,'1 степень истощения','не более 2 степеней истощения');
has(769,'Силы со Сл 16','20 (3d12)','27 (6d8)','1 минуту или до смерти призрака','ослеплено и оглохло','18 (4d8)','следующее новолуние','Благословение');
has(770,'Укусом','Костяным шипом');
has(771,'Большого или меньшего размера','17 (5d6) урона кислотой','преимущественно из костей','за один ход','существа внутри себя','Телосложения со Сл 20 в конце этого хода','в пределах 10 футов','20 футов перемещения');
for(const i of[772,773])has(i,'Большого или меньшего размера','5 футов','проверку Силы со Сл 18','КД 12; 15 хитов','уязвимость к дробящему','иммунитет к урону ядом и психической');
has(774,'две атаки Кружащимися костями','если она доступна');has(775,'36 (8d8)','18 (4d8)','по выбору костяного роя');
has(776,'Большого или меньшего размера','существо опутано','любая атака','только одно существо','проверки характеристик','с преимуществом','половина хитов или меньше');assert.doesNotMatch(selected(776).russian,/не действующая по области/);
has(777,'внутри своей книги','пока хранитель не атакует','концентрация','также невидим');
has(778,'яркий свет или существо','30 футов','300 футов','1d4 своих ходов');
has(779,'Клейкость','цель опутана','против других целей');
has(780,'слышит только цель','Мудрости со Сл 11','самому короткому и прямому пути','заканчивая свой ход','5 футов');
has(782,'ледяным Копьём');has(783,'Перезарядка 5-6','Телосложения со Сл 15','28 (8d6)','10 футов','на 5 или больше','вместо этого окаменевает во льду','до конца своего следующего хода');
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
