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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-forty-third-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 20);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 14);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 10);
assert.equal(new Set(review.entries.map(row => row.document)).size, 5);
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
assert.equal(review.existingDependencies.length,3);for(const index of [1761,1762,1763])assert.ok(!selected(index));
has(1750,'Каждое существо в пределах 10 футов','Мудрости Сл 13','18 (4d8)','в пространстве тумана','с помехой');
has(1751,'Среднего или меньшего размера','Сл высвобождения 13','если ворг ещё не удерживает','цель опутана','не может кусать другую цель');
has(1752,'Увеличение/уменьшение','только увеличиться','1 минуту','Пока он увеличен','Проглатывание','захват оканчивается','ослеплена и опутана','полное укрытие','в начале каждого хода ворга','только одно существо','за один ход','от проглоченного существа','Телосложения Сл 11 в конце этого хода','автоматически отрыгивается','перестаёт быть увеличенным','больше не опутано','10 футов перемещения','сбитым с ног при выходе');assert.doesNotMatch(selected(1752).russian,/двух существ|действием выбраться|в конце хода ворга/);
has(1753,'четыре атаки');has(1758,'две атаки');
has(1754,'досягаемость 5 фт. или 10 фт.','Силы Сл 13','либо обезоружена, либо сбивается с ног','атакующий фар-дарриг выбирает');assert.doesNotMatch(selected(1754).russian,/роняет оружие|урона силовым полем/);
has(1755,'бонусным действием','глефу из оленьего рога','досягаемость в 10 футов или 5 футов');
has(1756,'Один гуманоид','слышит','Харизмы Сл 15','на 1 день','не находится под его контролем','его спутники','какой-либо вред','на другом плане','бонусным действием','преуспевает в спасброске против эффекта или эффект на ней оканчивается','24 часа','только одну цель','эффект на предыдущей оканчивается');assert.doesNotMatch(selected(1756).russian,/в конце каждого своего хода/);
has(1757,'Йорамы','Мудрости Сл 13','7 (2d6)','до конца своего хода','Вместо этого','14 (4d6) хитов','одному согласному существу','видит в пределах 60 футов');assert.doesNotMatch(selected(1757).russian,/следующего хода|другому согласному/);
has(1759,'досягаемость 10 фт.','колющего или рубящего','по выбору фар-даррига','3 (1d6) урона силовым полем','сбивается с ног');assert.doesNotMatch(selected(1759).russian,/обезоружена/);
has(1760,'1d4 лосей или гигантских ласок','через 1d4 раунда','устным приказам','на 1 час','пока фар-дарриг не умрёт','бонусным действием');
has(1764,'Ужасающий взгляд','затем','две атаки когтями');
has(1765,'видит','60 футов','испуганной на 1 минуту','Мудрости Сл 15','в конце каждого своего хода','преуспевает в спасброске или эффект на нём оканчивается','этого лже-гару','24 часа');
has(1766,'6 (1d6 + 3) дробящего','Телосложения Сл 13','ослеплённой на 1 минуту','в конце каждого своего хода');
has(1767,'три атаки когтями');has(1770,'три атаки когтями','Одну атаку он может заменить','Останавливающий сердце взгляд');
has(1768,'16 (2d12 + 3) рубящего','Если цель дезориентирована','Искажающим взглядом','дополнительно 13 (3d8)','восстанавливает кузнецу страха столько же хитов');
has(1769,'Мудрости Сл 16','ошеломлённой на 1 раунд','13 (3d8)','столько же хитов');assert.doesNotMatch(selected(1769).russian,/испуганной|следующего хода/);
has(1771,'12 (2d8 + 3) рубящего урона плюс 9 (2d8)','Если цель дезориентирована','Искажающим взглядом','равном нанесённому психическому урону');
has(1772,'Мудрости Сл 16','13 (3d8)','ошеломлённой до конца своего следующего хода','равном нанесённому психическому урону');assert.doesNotMatch(selected(1772).russian,/на 1 раунд|испуганной/);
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
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,existingDependencies:review.existingDependencies.length,sourceSpecificRulesPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
