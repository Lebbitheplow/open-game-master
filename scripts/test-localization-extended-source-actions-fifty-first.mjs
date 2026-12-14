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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifty-first-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 31);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 26);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 21);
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
assert.equal(review.existingDependencies.length,12);for(const index of [2073,2074,2086])assert.ok(!selected(index),'An approved source remains unchanged');
has(2052,'Бонусным действием','не более чем на двух существ','13 (3d8) колющего урона','навсегда становится ослеплённой','на 24 часа');
has(2058,'Одно существо','13 (3d8) дробящего урона','до окончания короткого отдыха','уязвимость к дробящему урону');assert.doesNotMatch(selected(2058).russian,/навсегда|24 часа|Телосложения/);
const {parseRulesBlocks}=await import('../src/lib/help/rules-text.ts');
assert.deepEqual(parseRulesBlocks(selected(2052).russian).map(x=>x.kind),['paragraph','table']);
assert.equal(parseRulesBlocks(selected(2052).russian)[1].rows.length,9);
assert.deepEqual(parseRulesBlocks(selected(2058).russian).map(x=>x.kind),['paragraph','list','paragraph']);assert.equal(parseRulesBlocks(selected(2058).russian)[1].items.length,4);
const whispers=parseRulesBlocks(selected(2061).russian);assert.deepEqual(whispers.map(x=>x.kind),['paragraph','list']);assert.equal(whispers[1].items.length,3);
has(2061,'броски атаки по цели с преимуществом','действие или бонусное действие','Цель использует реакцию','рукопашную атаку оружием');
let formatNegatives=0;
for(const index of [2052,2058,2061]){
 const row=selected(index);
 for(const bad of [{...row,slug:'authored-copy'},{...row,russian:row.russian.replace(/\s+/g,' ')},{...row,sourceFormattingRepair:{...row.sourceFormattingRepair,rawEnglish:row.sourceFormattingRepair.rawEnglish+' Changed.'}}]){assert.throws(()=>assertPublishedSourceFormatting(bad));formatNegatives++;}
}
for(const [index,fragment]of [[2052,'| Иное | Без дополнительных эффектов. |'],[2058,'- Туловище. Цель получает уязвимость к дробящему урону.']]){const row=selected(index);assert.throws(()=>assertPublishedSourceFormatting({...row,russian:row.russian.replace(fragment,'')}));formatNegatives++;}assert.equal(formatNegatives,11);
const claw=review.existingDependencies.find(x=>x.sourceIndex===2059&&x.sourceTitle==='Claw');assert.equal(claw.russianName,'Коготь');assert.equal(selected(2060).russianName,'Клешня');assert.notEqual(claw.russianName,selected(2060).russianName);
has(2062,'проверке Мудрости (Медицина) Сл 12','в начале каждого своего хода','через 1 неделю');assert.doesNotMatch(selected(2062).russian,/в конце каждого своего хода|спасброске Мудрости/);
has(2064,'18 (4d8) урона кислотой и 18 (4d8) урона огнём','4 (1d8) урона кислотой и 4 (1d8) урона огнём','действием смыть или стереть');
has(2069,'5 (2d4) раундов','на расстояние своей скорости');
has(2071,'в пределах 5 футов от дна','до половины своей скорости','не перемещается вместе');assert.doesNotMatch(selected(2071).russian,/2d4/);
has(2072,'совершает действие Уклонение','недееспособным','теряет сознание и стабилизируется','постоянными галлюцинациями','проверки характеристик с помехой','Снятие проклятия');
has(2077,'гнарльяка нельзя сбить с ног','досягаемость его атаки цепным хвостом уменьшается до 5 футов','существо опутано');
has(2079,'первая атака гнолла по этой цели в этом ходу','не провоцируя атаки');assert.doesNotMatch(selected(2079).russian,/20 футов/);
has(2081,'Каждое другое существо','бонусным действием «Неистовый укус»','использовать свою реакцию');
has(2082,'кроме тех, которые гнолл приказал','проверки навыков');assert.doesNotMatch(selected(2082).russian,/очарован|в конце каждого/);
has(2083,'в свой следующий ход','до своей скорости','одну атаку по гноллу');
has(2084,'броски атаки по нему совершаются с преимуществом');
has(2088,'Существо, испуганное таким образом','этого козла','24 часов');assert.doesNotMatch(selected(2088).russian,/преуспевшее в спасброске.*иммунитет/);
has(2089,'продолжающегося урона огнём','Можно заменить огонь кислотой');
has(2090,'используют свои реакции','каждый совершил одну рукопашную атаку');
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
