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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fiftieth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 39);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 29);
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
assert.equal(review.existingDependencies.length,10);assert.ok(!selected(2020),'Keep the previously approved complete Dash definition');
has(2017,'свой бонус Атлетики','должен видеть атакующего');assert.doesNotMatch(selected(2017).russian,/проверку Атлетики|бонус мастерства/);
has(2021,'удваивает кости урона','уже учтено выше','проверки Силы и спасброски Силы с преимуществом');
has(2024,'Ловкости Сл 15','Сл высвобождения 15','цель опутана');
has(2028,'Силы Сл 15','половину этого урона','ошеломлённым до конца своего следующего хода');
has(2029,'Ловкости Сл 12','Телосложения Сл 13','на 1 минуту');assert.doesNotMatch(selected(2030).russian,/отравлен/);
has(2034,'До начала своего следующего хода','инструментов кузнеца','шесть черепов');assert.doesNotMatch(selected(2034).russian,/череп уничтожается|расходует череп/);
const {parseRulesBlocks}=await import('../src/lib/help/rules-text.ts');const blessing=selected(2036),parts=parseRulesBlocks(blessing.russian);
assert.deepEqual(parts.map(x=>x.kind),['paragraph','list']);assert.equal(parts[1].items.length,3);
assert.ok(parts[1].items[0].startsWith('Жар очага.'));assert.ok(parts[1].items[1].startsWith('Утешение очага.'));assert.ok(parts[1].items[2].startsWith('Защита очага.'));
has(2036,'5 (1d10) временных хитов','её доспех получает иммунитет','Раскалённый металл','ржавника');assert.doesNotMatch(selected(2036).russian,/восстанавливает.*хитов|цель получает иммунитет ко всем/);
let formatNegatives=0;
for(const bad of [{...blessing,slug:'authored-priestess'},{...blessing,russian:blessing.russian.replace(/\s+/g,' ')},{...blessing,russian:blessing.russian.replace(/\n- Защита очага\.[^]*$/,'')},{...blessing,sourceFormattingRepair:{...blessing.sourceFormattingRepair,rawEnglish:blessing.sourceFormattingRepair.rawEnglish+' Changed.'}}]){assert.throws(()=>assertPublishedSourceFormatting(bad));formatNegatives++;}
assert.equal(formatNegatives,4);
has(2038,'21 (6d6)','отталкивается на 5 футов','10 (3d6)','предотвращает и урон, и падение ничком');
has(2039,'недееспособным','не провоцируя атаки');assert.doesNotMatch(selected(2039).russian,/ошеломлён|испуган/);
has(2040,'не может дышать воздухом','с полной скоростью','одно существо Большого размера','до четырёх существ');
has(2042,'значение Силы цели уменьшается на 1d4','Сила уменьшается таким образом до 0','короткий или продолжительный отдых');assert.doesNotMatch(selected(2042).russian,/максимум хитов|спасбросок/);
has(2047,'случайному эффекту кратковременного ужаса','на 1 минуту');assert.doesNotMatch(selected(2047).russian,/становится испуганным/);
has(2050,'в начале каждого хода гигантуры','2 существ Огромного размера','4 существ Большого размера','6 существ Среднего размера','8 существ Маленького размера','в конце этого хода','Телосложения Сл 20','20 футов перемещения');
has(2051,'этой гигантуры','24 часа');
has(2054,'Бонусным действием','тяжёлый цеп +2','следующего короткого отдыха','1 минуту');
has(2055,'до 1 000 зм','надетых предметов схваченного противника','Ловкости Сл 13');has(2057,'1 кубического фута','в пределах 5 футов','Ловкости Сл 15');assert.doesNotMatch(selected(2057).russian,/до 1 000|схваченного/);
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
