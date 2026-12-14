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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninetieth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 35);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 25);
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
assert.equal(review.existingDependencies.length,16);let formatNegatives=0;
const pillar=selected(3577);for(const mutate of [x=>{x.sourceFormattingRepair.rawEnglish+=' My own effect.'},x=>{x.russian=x.russian.replace('**2. Кислотный дождь.**','**2. Дождь огня.**')},x=>{x.russian=x.russian.replace('Силы Сл 14','Силы Сл 15')},x=>{x.russian=x.russian.split('\n* **4.')[0]}]){const changed=structuredClone(pillar);mutate(changed);assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}
has(3575,'Телосложения Сл 15','10 минут','получает урон','действием будит');has(3576,'с помехой','прикрывающего голову щитом','пронзатель умирает');
has(3577,'Бросьте d4','**1. Изменённые растения.**','Силы Сл 14','2d4 раунда','**2. Кислотный дождь.**','высотой 40 футов','Ловкости Сл 14','**3. Ядовитое облако.**','в начале своего хода','до начала своего следующего хода','1d4 раунда','**4. Уменьшающий луч.**','половины своего размера');
has(3579,'5 футов','Ловкости Сл 16','проверку Силы Сл 16');
has(3582,'Мудрости Сл 13','каждый раунд','3d6 раундов','каждые 1d4 часа','Даже при успешном спасброске одержимость сохраняется','долговременное безумие','мировоззрение, Интеллект, Мудрость и Харизму','не получает доступ к её знаниям, классовым умениям и владениям','бонусным действием','риса','святой воде','первоначального спасброска');
has(3584,'Телосложения Сл 20','отравлена на 1 минуту','21 (6d6)','в начале каждого своего хода');has(3585,'Силы Сл 22','15 футов','сбита с ног');
has(3586,'высотой 15 футов, толщиной 1 фут и диаметром 20 футов','непрозрачен','Ловкости Сл 18','впервые за ход','оканчивает там свой ход','недееспособным');assert.ok(selected(3586).russianName.includes('пока окровавлен'));
has(3587,'120 футов','21 (6d6)');has(3588,'60 футов','Мудрости Сл 18','парализовано на 1 минуту');has(3589,'Сл высвобождения 22','этот коготь против другого существа');
has(3590,'две атаки Броском пламени попадают по одному существу','10 футов','Ловкости Сл 21','14 (4d6)');has(3591,'Телосложения Сл 21','не может восстанавливать хиты','в конце каждого своего хода');assert.doesNotMatch(selected(3591).russian,/1 минут/);
has(3596,'Телосложения Сл 10','на 5 или больше','отравлена до конца своего следующего хода');has(3597,'30 футов','20 футов прочь','не вызывая провоцированных атак');
has(3599,'Силы цели уменьшается на 1d6','Силу до 0','короткий или продолжительный отдых');
has(3600,'которое видит его','Телосложения Сл 16','28 (8d6)','испугано на 1 минуту');
has(3601,'заменить одну атаку','Колдовства','Телосложения Сл 19','ослеплена до конца своего следующего хода');has(3602,'враждебное существо','Ловкости Сл 19','56 (16d6)','дружественное существо','все броски рукопашной атаки','до начала следующего хода планетара');has(3603,'30 (6d8+3)','проклятия, болезни, яда, слепоты или глухоты');
has(3604,'заменить две атаки');has(3605,'Сл высвобождения 16','ещё не держит в захвате другое существо','не может лгать','без согласия наблюдателя планов');has(3606,'проверки Силы и Ловкости');assert.doesNotMatch(selected(3606).russian,/спасброс/);
has(3607,'немагический доспех','постоянный и накапливающийся штраф −1','КД которого уменьшается до 10');has(3608,'мёртвого гуманоида','Тело уничтожается','свободной волей');
has(3609,'Телосложения Сл 13','скорость уменьшена вдвое','первый бросок атаки в каждый свой ход');assert.doesNotMatch(selected(3609).russian,/сбит.*с ног/);
has(3611,'Мудрости Сл 12','10 минут','только одно существо','прежний эффект очарования немедленно оканчивается');has(3612,'заменить одну атаку');has(3613,'Ловкости Сл 11','на 1 за каждую другую порчеллину','с конца предыдущего хода этой порчеллины','максимальной Сл 15');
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
