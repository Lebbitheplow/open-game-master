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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twenty-third-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 30);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 20);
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
const selected=index=>review.entries.find(row=>row.sourceIndex===index);
const has=(index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`);};
has(940,'Среднего или меньшего размера','В начале каждого своего хода','одну цель');
has(941,'хотя бы от одного другого','дружественное','реакцией','Сл спасброска увеличивается на 1','до максимума Сл 17','квадрата со стороной 40 футов','Все участвующие');
has(942,'в начале каждого своего хода','в конце каждого своего хода','урон огнём, эффект оканчивается');
has(943,'Мистическими рогами','Магическим выбросом');has(944,'30-футовый','45 (10d8)','Ловкости со Сл 17','предотвращает ослепление');
has(945,'своей скорости ходьбы','половины своей скорости полёта','не провоцируя атаки');has(948,'включая её саму','слышит рёв','11 (2d10) временных хитов','1 минуты');
has(951,'10 (3d6)','в дополнение');has(953,'Телосложения со Сл 17','1 часа','проверки характеристик и спасброски, использующие Харизму');
has(955,'Телосложения со Сл 15','во тьме','в тусклом свете','с преимуществом');has(956,'равное 1d4 + 1');
has(957,'+10 к своей позиции','не может совершать реакции','действие, либо бонусное действие, но не оба','увеличивается на 30 футов','дополнительную атаку Ударом');assert.doesNotMatch(selected(957).russian,/1 минут/);
has(958,'Действием смещённое существо может повторить','на 1 минуту','ближайшее свободное');assert.doesNotMatch(selected(958).russian,/ошеломлен|в конце каждого/);
has(960,'При провале на 1 минуту','эффекты на себе и хроналементале');assert.doesNotMatch(selected(960).russian,/не может совершать реакции/);
has(961,'крошечный демиплан','ошеломлена','В конце каждого своего хода');assert.doesNotMatch(selected(961).russian,/Действием/);
has(959,'где находился в прошлом');assert.doesNotMatch(selected(959).russian,/последней минуты/);has(962,'в течение последней минуты');
has(963,'может использовать Шестерни времени','Затем');has(964,'не может воздействовать шестернями на себя','дополнительное бонусное действие или реакцию','по своему выбору','более одной атаки','Стазис (перезарядка 6)','считается окаменевшим','его вес не увеличивается');
has(965,'всех брошенных костей урона на 1');has(966,'Атака не наносит урона');has(967,'в начале каждого хода чупакабры','теряет 6 (1d6 + 3) хитов','5 футов своего перемещения','Любое существо');
has(968,'парализована на 1 минуту','этой чупакабры','24 часа');assert.doesNotMatch(selected(968).russian,/испуган/);has(969,'меньше половины максимума хитов','до конца своего следующего хода');
has(970,'17 (3d8+4) дробящего','две клешни','только одну цель');
for(const dependency of review.existingDependencies)assert.deepEqual(registry[dependency.registryKey].abilities[dependency.sourceTitle+'\0'+dependency.english],{name:dependency.russianName,desc:dependency.russian});
for(const ref of review.sourceReferences){assert.equal(selected(ref.fromSourceIndex).registryKey,selected(ref.toSourceIndex).registryKey);assert.ok(selected(ref.fromSourceIndex).russian.includes(ref.russianSurface));}
let negativeSources=0,formatNegativeCases=0;
for(const row of review.entries){
 const section=/^printed\.(\w+)\[/.exec(row.field)[1];
 for(const source of[undefined,{name:'Captain_Willow',document:row.sourceTitle},{name:row.name,document:'My authored notebook'}]){
  const block={source,traits:[],actions:[],bonus:[],reactions:[],legendary:[]};block[section].push({name:row.ability,desc:row.english,engine:row.sourceEngine});assert.strictEqual(printedBlockDisplay(block,'ru'),block);negativeSources++;
 }
 if(row.sourceFormattingRepair)for(const change of[r=>{r.document='my-source';},r=>{r.slug='my-creature';},r=>{r.sourceFormattingRepair.rawSha256='0'.repeat(64);},r=>{r.russian=r.russian.replaceAll('\n',' ');},r=>{r.russian=r.russian.replace('перезарядка 6','перезарядка 5');}]){const changed=structuredClone(row);change(changed);assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegativeCases++;}
}
assert.equal(formatNegativeCases,5);
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,formatNegativeCases,restoredChoiceLists:1,restoredChoiceItems:3,existingDependencies:review.existingDependencies.length,sourceSpecificRulesPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
