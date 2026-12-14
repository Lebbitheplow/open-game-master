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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifty-third-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 31);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 22);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 14);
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
assert.equal(review.existingDependencies.length,19);let formatNegatives=0;
has(2137,'Телосложения Сл 13','Водная форма','не уничтожаются');assert.doesNotMatch(selected(2137).russian,/5 галлонов/);
has(2138,'на 2 (1d4)','на 3 (1d6)','начала своего прошлого хода','урон холодом');
has(2140,'Телосложения Сл 12','с помехой','Ауры жажды','продолжительный отдых, не имея уровней истощения','до 0');assert.doesNotMatch(selected(2140).russian,/временные хиты/);
has(2141,'никто не носит и не несёт','до 5 галлонов','Телосложения Сл 12','преимущественно состоящие из воды');
has(2143,'на 5 или больше','ошеломлённым до конца своего следующего хода','на 10 или больше','теряет сознание','в конце каждого своего хода');
has(2145,'Вместо нанесения колющего урона','плюс 9 (2d8) урона кислотой','Огромного или меньшего размера','Сл высвобождения 23','другую цель');
has(2151,'Ловкости Сл 24','ещё не попадала в этом ходу','30 футов');
has(2152,'естественного грунта','Силы Сл 24','Большого или меньшего размера','стоит на песке','половину своего перемещения');assert.doesNotMatch(selected(2152).russian,/половину урона|Ловкости/);
has(2157,'Ловкости Сл 25','скорость до 0','действием разбить оболочку');assert.doesNotMatch(selected(2157).russian,/опутан/);
has(2158,'броски атаки оружием','Телосложения Сл 25','1 минуты');
has(2159,'по другому существу','20 футов','превращая попадание в промах');
has(2163,'Ловкости Сл 22','отравлено на 1 минуту','в конце каждого своего хода','11 (2d10)');assert.doesNotMatch(selected(2163).russian,/Телосложения/);
has(2164,'Телосложения Сл 22','с иммунитетом к урону ядом, провалившее спасбросок, не получает урона','следующий час','до сопротивления');
has(2165,'слышит и понимает','свою реакцию, если она доступна','не обязано','Скрытая атака','Божественная кара','как можно ближе к цели','иммунитетом к очарованию');
has(2170,'свою реакцию','атаку оружием с преимуществом','окровавлен','трёх приспешниках');
has(2171,'11 (2d10) продолжающегося урона огнём','действием прекратить');assert.doesNotMatch(selected(2171).russian,/в конце каждого своего хода/);
has(2172,'проверку характеристики или спасбросок','может бросить d10','добавить');assert.doesNotMatch(selected(2172).russian,/с преимуществом/);
has(2177,'Ловкости Сл 23','скорость уменьшается до 0 до конца её следующего хода');
has(2181,'каждая цель','24 (6d6 + 3)','13 (3d6 + 3)','17 (5d6)','на 1d4 раунда','уменьшает урон ядом вдвое');
has(2182,'Сл высвобождения 15','автоматически попадать','по другим целям');assert.doesNotMatch(selected(2182).russian,/бесплатн|дополнительн/);
has(2183,'в одном ходу','Среднего или меньшего размера','Обматывание');
has(2184,'проверку Силы Сл 13','КД 10; хиты 5');assert.doesNotMatch(selected(2184).russian,/спасбросок Силы/);
has(2185,'ослеплена, опутана и не может дышать','В начале каждого хода лунархидны','Телосложения Сл 13','КД 10; хиты 15','только одно существо');
has(2186,'не являющееся ракшасом','Мудрости Сл 18','66 (12d10)','испуганным на 1 минуту');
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
