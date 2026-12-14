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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixtieth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 26);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 22);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 18);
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
assert.equal(review.existingDependencies.length,6);let formatNegatives=0;
has(2381,'Среднего или меньшего размера','не может использовать это бонусное действие','При смерти','снаряжение');
has(2382,'Силы Сл 14','сбивается с ног или отталкивается','по его выбору');
has(2383,'Находясь в полёте','под собой','20 футов','Силы Сл 13');assert.doesNotMatch(selected(2383).russian,/половину/);
has(2384,'Телосложения Сл 13','недееспособным до конца своего следующего хода');assert.doesNotMatch(selected(2384).russian,/ошеломлён/);
has(2385,'Телосложения Сл 15','некротического урона или урона излучением','по выбору бегемота','ошеломлённым до конца своего следующего хода');assert.doesNotMatch(selected(2385).russian,/недееспособ/);
has(2386,'другого существа','10 (3d6)','болезней, ядов, слепоты и глухоты');
has(2387,'120 футов','священного места','30 футов от его внешней границы');
has(2389,'3 (1d6) некротического','сколько нанёс некротического урона');
has(2390,'не замечает урон','по-прежнему замечает урон от других источников','на 5 или больше','От этой атаки','более трёх уровней истощения','для поддержания концентрации','доступную ячейку заклинания самого низкого уровня');assert.doesNotMatch(selected(2390).russian,/иммунитет|подготовленное заклинание/);
has(2393,'Следующий бросок атаки','до окончания этого эффекта','до конца её следующего хода');assert.doesNotMatch(selected(2393).russian,/отравлен|все броски/);
has(2394,'10 (4d4)','17 (5d6)','Затем в свободном пространстве','под контролем');
has(2395,'Скорость','уменьшается вдвое','потратит действие','примерно 50 зм');assert.doesNotMatch(selected(2395).russian,/скорость.*0|опутан/);
has(2396,'иммунитет ко всему рубящему и колющему','самый ценный видимый предмет','включая предметы в руках','но не доспех','до 3 раундов','бонусным действием');assert.doesNotMatch(selected(2396).russian,/20 фунтов|после смерти/);
has(2397,'44 (8d10)','не более 20 фунтов','обёрнут вокруг','прочно прикреплён','только после смерти');assert.doesNotMatch(selected(2397).russian,/иммунитет|3 раунд/);
has(2398,'Телосложения Сл 14','Ловкости Сл 12','до конца следующего хода инейного дрейка','входящее в эту область или оканчивающее в ней свой ход','Ловкости Сл 14');
has(2399,'При успехе','по существу, которое его схватило');
for(const i of [2400,2401]){has(i,'слышать и понимать','опасности 2 или ниже','кость экспертности к броскам атаки и спасброскам','только от одного');assert.doesNotMatch(selected(i).russian,/с преимуществом|проверкам/);}
has(2402,'следующий бросок атаки по этому существу','до начала своего следующего хода');
has(2403,'7 (2d6) временных хитов до начала следующего хода командира','может своей реакцией','половины своей скорости','в направлении по выбору командира','обоих существ','не провоцируют атаки');
has(2404,'три рукопашные атаки','не более чем по одному разу каждую');
has(2405,'Ловкости Сл 14','урона звуком','на 5 или больше','сбивается с ног');assert.doesNotMatch(selected(2405).russian,/испуган/);
has(2408,'60 футов','300 футов','дальности обнаружения','потратит действие','не требует действия');
has(2410,'согласного существа или себя','30 хитов');assert.doesNotMatch(selected(2410).russian,/запас|болезн/);
const {parseRulesBlocks}=await import('../src/lib/help/rules-text.ts');
for(const [index,count] of [[2390,3],[2403,2]]){
 const row=selected(index),parts=parseRulesBlocks(row.russian);assert.deepEqual(parts.map(x=>x.kind),['paragraph','list']);assert.equal(parts[1].items.length,count);
 const swapped=[...parts[1].items];[swapped[0],swapped[1]]=[swapped[1],swapped[0]];
 for(const changed of [{...row,slug:'authored-choice'},{...row,russian:row.russian.replace(/\s+/g,' ')},{...row,russian:parts[0].text+'\n\n- '+parts[1].items.slice(0,-1).join('\n- ')},{...row,russian:parts[0].text+'\n\n- '+swapped.join('\n- ')},{...row,sourceFormattingRepair:{...row.sourceFormattingRepair,rawEnglish:row.sourceFormattingRepair.rawEnglish+' Changed.'}}]){assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}
}assert.equal(formatNegatives,10);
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
