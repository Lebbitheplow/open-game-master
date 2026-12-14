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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventeenth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 30);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 25);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 15);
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
has(717,'три атаки','Кровавым зарядом','Кровососущие волосы или Сдирание лица','Одну атаку','Кровавого проклятия');
has(718,'19 (4d6 + 5)','Сл высвобождения 17','два когтя','каждый из которых');
has(719,'Телосложения со Сл 17','18 (4d8)','половине полученного целью');
has(720,'14 (4d6)','до конца своего следующего хода','Максимум хитов','продолжительного отдыха','все проверки Харизмы с помехой');assert.doesNotMatch(selected(720).russian,/оживлён|38|до начала/);
has(721,'видит или ощущает','Мудрости со Сл 17','нет крови','недееспособна','в начале каждого своего хода','в конце каждого своего хода');assert.doesNotMatch(selected(721).russian,/Телосложения|список.*эффект/);
has(722,'он не атакует','в начале каждого хода кровососа цель теряет','25 хитов или когда цель умрёт','проверке Силы со Сл 14','КД 12; 20 хитов','продолжительный отдых или уменьшает хиты существа до 0');
has(723,'15-футовым конусом','14 (4d6) урона кислотой','не становится отравленным','хотя бы 25 хитов');assert.doesNotMatch(selected(723).russianName,/5.?6/);
has(724,'две атаки','Одну атаку','Мрачного взгляда');has(725,'видят','Мудрости со Сл 13','все атаки с помехой','до конца своего следующего хода');
has(726,'Когда атака попадает','восстанавливают 5 (1d10)','сопротивление урону этого типа','до конца своего следующего хода');
has(727,'обе атаки попадают по одному существу','Силы со Сл 13','сбита с ног');
has(728,'испугана до конца своего следующего хода','с помехой следующий спасбросок','этим кабаном');
for(const i of[729,730])has(i,'до своей скорости','до половины своей скорости','не провоцируя атаки','в конце этого перемещения','Копьём с преимуществом');
has(731,'Силы со Сл 11','по своему выбору','до 10 футов','сбивает её с ног или заставляет выронить');assert.doesNotMatch(selected(731).russian,/урона|схвачен/);
has(732,'12 (2d8 + 3)','7 (2d6) урона ядом','При попадании','не провоцируя атаки');
has(733,'лягушка с атакой Укус','свою реакцию');has(734,'ни лягушкой, ни боггардом','Телосложения со Сл 12','урона звуком','падает ничком');
has(735,'двух лягушек-стражей Среднего размера','свободном пространстве','Интеллект равен 2','нет атаки Копьём','как часть Прыжка с наскоком');
has(736,'до 4 минут','только под водой','в начале своего хода','Ловкости со Сл 15','Сл высвобождения 11','отталкивается на 5 футов');
has(737,'Силы со Сл 12','Сл высвобождения 12','половину урона');assert.doesNotMatch(selected(737).russian,/Ловкости|5 футов|начале/);
has(738,'Маленького размера','хотя бы половина его тела','освобождается','снаряжение','превращается вместе с ним','В случае смерти');
has(739,'по одной атаке каждым из своих арбалетов');has(740,'Телосложения со Сл 16','Яда драконьей крови');
has(741,'только магическими средствами','3 (1d6) каждые 24 часа','до 0');
has(742,'Мудрости со Сл 10','броски атаки против собирателя костей','в конце каждого своего хода');
has(743,'досягаемость 0 футов','21 (6d6)','10 (3d6)','половина хитов или меньше');
has(744,'в физический контакт','в конце столкновения','через 24 часа','две степени истощения','Малым восстановлением','одна степень истощения','обе степени истощения');
has(745,'четыре атаки Когтем','одной атакой Хвостом');has(746,'Сл высвобождения 19','цель опутана','4 когтя','1 цель');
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
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,formatNegativeCases,restoredChoiceLists:0,restoredChoiceItems:0,existingDependencies:review.existingDependencies.length,sourceSpecificRulesPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
