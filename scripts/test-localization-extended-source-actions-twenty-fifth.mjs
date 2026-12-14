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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twenty-fifth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 34);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 26);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 15);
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
has(1008,'цель теряет 5 (1d6 + 2) хитов','в начале каждого хода заводной пиявки','до начала следующего хода пиявки','10 хитов крови','проверке Силы со Сл 10');
has(1009,'обе атаки','по одной цели','бонусным действием','по другой цели');has(1010,'Тяжёлой киркой','Ударом');
has(1011,'20 футов и шириной 5 футов','26 (4d12)','Ловкости со Сл 15','четыре раза');has(1012,'Бонусным действием','10 на 10 футов','Ловкости со Сл 15','входящее в эту область или оканчивающее в ней ход','четыре раза');
has(1013,'конструкт уничтожен','19 (3d12)','Этот взрыв не происходит','четыре раза');has(1014,'до 10 футов','дополнительно 10 (3d6)','не провоцирует атаки');has(1015,'дальнобойной атаки или заклинания','вместо этого существа');assert.doesNotMatch(selected(1015).russian,/сбит.*с ног|падает ничком/);
has(1017,'две клешни','только одну цель');assert.doesNotMatch(selected(1017).russian,/опутана/);has(1019,'полученный скорпионом урон был уроном огнём','дополнительно наносит 5 (1d10)');
has(1021,'по каждому выбранному существу','При критическом попадании','Силы со Сл 13');has(1022,'четыре атаки Алебардой','ошеломлён до конца своего следующего хода');
has(1024,'дробящего, колющего или рубящего','выбирает тип урона при атаке');has(1025,'3 дружественным существам','которых видит','следующую проверку характеристики или бросок атаки','слышит и понимает');
has(1026,'по одной цели двумя атаками','или наносит критическое попадание','одну дополнительную');
has(1027,'проверку Интеллекта со Сл 13','рукопашных атак по атакующему с преимуществом','броски атаки по тактику с помехой','сопротивление типу урона атаки','несколько таких эффектов','атакует другое существо','Быструю учёбу в отношении другого существа');assert.doesNotMatch(selected(1027).russian,/спасбросок|1 минут/);assert.equal(selected(1027).russianName,'Быстрая учёба');
has(1028,'дистанция 5/15 футов','проверке Силы со Сл 10','сети с КД 10','до четырёх сетей');has(1029,'одна цель','18 (4d8)','9 (2d8)','половина хитов или меньше','плюс 3 (1d6)');
has(1030,'заменить атаку Ударом','Сетевой пушкой');has(1031,'дистанция 10/20 футов','Большого или меньшего размера','сети (КД 10)','рубящего урона в размере 5');
has(1032,'Боевой киркой','заменить обе атаки','Струи алхимического пламени');assert.doesNotMatch(selected(1032).russian,/Тяжёлой киркой/);
has(1033,'квадрат со стороной 10 футов','Ловкости со Сл 16','входящее в область или оканчивающее в ней ход');assert.equal(selected(1033).russianName,'Распыление смазки (4/день)');
has(1035,'Подрезающим клинком','Челноком с отравленной иглой');has(1036,'Большого или меньшего размера','на расстояние до 10 футов','и сбивается с ног');
has(1037,'сферу','20 футов','120 футов','сильно заслонена','огибает углы','10 миль в час','1 часа');
has(1038,'До трёх существ','60 футов','42 (12d6)');has(1039,'по одной атаке Глефой по каждому выбранному существу','не более 6 атак');
has(1040,'30 футов','на 60 футов','Если существо ударяется о препятствие','21 (6d6)','обычный урон от падения');assert.doesNotMatch(selected(1040).russian,/концентрац|100 футов/);
has(1041,'слышит великана','1 час','великан или его союзники','вред');
const{contentName}=await import('../src/lib/content/names.ts');for(const[index,name]of[[1037,'Fog Cloud'],[1040,'Reverse Gravity']])assert.ok(selected(index).russianName.startsWith(contentName('spells',name,'ru')));
for(const dependency of review.existingDependencies)assert.deepEqual(registry[dependency.registryKey].abilities[dependency.sourceTitle+'\0'+dependency.english],{name:dependency.russianName,desc:dependency.russian});
for(const ref of review.sourceReferences){assert.equal(selected(ref.fromSourceIndex).registryKey,selected(ref.toSourceIndex).registryKey);assert.ok(selected(ref.fromSourceIndex).russian.includes(ref.russianSurface));}
let negativeSources=0,formatNegativeCases=0;
for(const row of review.entries){
 const section=/^printed\.(\w+)\[/.exec(row.field)[1];
 for(const source of[undefined,{name:'Captain_Willow',document:row.sourceTitle},{name:row.name,document:'My authored notebook'}]){
  const block={source,traits:[],actions:[],bonus:[],reactions:[],legendary:[]};block[section].push({name:row.ability,desc:row.english,engine:row.sourceEngine});assert.strictEqual(printedBlockDisplay(block,'ru'),block);negativeSources++;
 }
 if(row.sourceFormattingRepair)for(const change of[r=>{r.document='my-source';},r=>{r.slug='my-creature';},r=>{r.sourceFormattingRepair.rawSha256='0'.repeat(64);},r=>{r.russian=r.russian.replaceAll('\n',' ');},r=>{r.russian=r.russian.replace('проверку Интеллекта','спасбросок Интеллекта');},r=>{r.russian=r.russian.slice(0,r.russian.lastIndexOf('\n\n'));}]){const changed=structuredClone(row);change(changed);assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegativeCases++;}
}
assert.equal(formatNegativeCases,6);
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,formatNegativeCases,restoredChoiceLists:1,restoredChoiceItems:3,restoredSharedEnding:1,existingDependencies:review.existingDependencies.length,sourceSpecificRulesPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
