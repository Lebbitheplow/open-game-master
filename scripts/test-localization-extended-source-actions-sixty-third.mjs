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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixty-third-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 42);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 32);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 21);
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
assert.equal(review.existingDependencies.length,10);let formatNegatives=0;
has(2504,'Ловкости Сл 16','опутано льдом до конца своего следующего хода','труднопроходимой местностью');
has(2505,'исходном пространстве и в месте назначения','снег или лёд');
has(2506,'1-й бросок атаки в каждом своём ходу','уменьшается на 10 футов','включая саму цель','действием очистить');assert.doesNotMatch(selected(2506).russian,/все броски/);
has(2507,'Сл высвобождения 18','цель опутана','по другой цели');
has(2508,'Максимум хитов цели уменьшается на величину полученного урона','слизь восстанавливает столько же','половину этого урона','продолжительный отдых');
has(2509,'применяет','и совершает две');has(2511,'может применить','Затем');
has(2510,'Защита от зла и добра','Магический круг','по выбору');assert.doesNotMatch(selected(2510).russian,/спасброске Мудрости|Сл 16/);
has(2512,'спасброске Мудрости Сл 16','жрецы, паладины или аасимары','этот спасбросок с помехой');
has(2513,'В истинном облике','две атаки когтями','В гибридном облике','одну атаку боданием');
has(2516,'Каждое существо, схваченное','спасбросок Силы Сл 16');
has(2517,'Вода в пределах 60 футов','на палубе корабля','начинающее свой ход','падает за борт');
has(2519,'40 или больше','в конце этого хода','Телосложения Сл 22','всех проглоченных существ','15 футов перемещения');
has(2520,'Ловкости Сл 20','54 (12d8)','не отталкивается и не сбивается с ног');
has(2521,'дробящего, колющего или рубящего','основной атаки облика Зверя');
has(2522,'не применит «Смену облика»','его концентрация','снаряжение');
has(2524,'30 или больше','Телосложения Сл 17','всех проглоченных существ','15 футов перемещения');
has(2525,'до половины или ниже','1d4 роя пингвинов','инициативы 20 следующего раунда','бонусным действием');
has(2527,'впервые входит','во время этого перемещения','Большого или меньшего размера','10 (3d6) дробящего урона и 10 (3d6) колющего');
has(2530,'досягаемость в источнике не указана','эльфом или Нежитью','Телосложения Сл 11','парализована на 1 минуту');assert.doesNotMatch(selected(2530).russian,/досягаемость 5/);
has(2532,'рой жуков-скарабеев','вместо обычной атаки укусами','следующая атака');
has(2533,'5 (2d4) урона ядом в начале каждого своего хода','в конце каждого своего хода');
has(2535,'следующий бросок атаки по цели','до конца следующего хода раскалённого');
has(2536,'Каждый раз','до начала следующего хода раскалённого','может бросить d4');assert.doesNotMatch(selected(2536).russian,/следующий бросок атаки/);
has(2537,'Огромного или меньшего размера','не отходить','один уровень истощения','не перемещается вместе с ним','действием совершив проверку Мудрости Сл 18');assert.doesNotMatch(selected(2537).russian,/проверку Силы|спасбросок Мудрости/);
has(2538,'если это существо Большого или меньшего размера','отталкивается перед инцинисом','половину урона');
has(2541,'броски атаки и проверки характеристик, основанные на Силе или Ловкости');
has(2542,'полученного некротического урона','продолжительный отдых');
has(2543,'существо с 0 хитов','Если существо живо','Телосложения Сл 18','мертво менее 1 минуты','захватывается автоматически','восстанавливает 30 хитов','в начале его следующего хода','Исполнение желаний','направленное на двуручный меч','спасбросок Харизмы','все души');
has(2544,'любое существо','на 1 час','проверке своей заклинательной характеристики Сл 18');assert.doesNotMatch(selected(2544).russian,/спасброс/);
has(2545,'две скимитаром и одну ударом либо три скимитаром','три атаки укусами');
has(2547,'Сл высвобождения 17','в начале каждого своего хода цель получает 14 (4d6) колющего');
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
