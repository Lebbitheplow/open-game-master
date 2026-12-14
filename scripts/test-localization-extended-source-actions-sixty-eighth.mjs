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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixty-eighth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 29);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 22);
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
assert.equal(review.existingDependencies.length,17);let formatNegatives=0;
has(2708,'целью атаки, которую видит','становится её целью вместо него');assert.doesNotMatch(selected(2708).russian,/попадает|попадание/);
has(2709,'9 (1d10+4)','двумя руками','некротической энергией, излучением или звуком','Планарную настройку');assert.doesNotMatch(selected(2709).russian,/ядом/);
has(2710,'Ловкости Сл 16','18 (4d8) рубящего урона и 18 (4d8)','половину урона');
has(2711,'Уход в иной мир','только на себя','не может этим действием изгнать несогласное существо');
has(2713,'3 атаки шахтёрской киркой','заменить 1 атаку Метанием взрывчатки');
has(2714,'9 (2d8) урона силовым полем','Ловкости Сл 13','не падает ничком');
has(2715,'точку на земле, которую видит','9 (2d8) урона огнём и 9 (2d8) урона силовым полем','не отталкивается и не падает ничком','на 5 или больше','оглохнет на 1 минуту','что наступит раньше');
for(const i of [2716,2718]){has(i,'три атаки пламенным зарядом');assert.equal(selected(i).russianName,'Мультиатака (2/день)');}
has(2719,'Тип урона','дыхания его хозяина');
has(2721,'уменьшает вдвое только урон ядом');
has(2722,'Ударившись о что-либо твёрдое','труднопроходимой местностью','упавшее ничком','7 (2d6)');assert.doesNotMatch(selected(2722).russian,/входящее|впервые входит/);
has(2723,'опутана','7 (2d6) урона электричеством в начале своего хода','падает ничком','металлический доспех','во время продолжительного отдыха');assert.doesNotMatch(selected(2723).russian,/ошеломл/);
has(2724,'две атаки шипованными колёсами','три атаки «Плевок огнём»');
for(const i of [2725,2728])has(i,'не провоцируя атаки','может выбирать, срабатывает ли каждая');
has(2726,'слабо или сильно заслонённую область','действие Скрыться','**Скрытности** в качестве результата проверки');
has(2727,'Потусторонним всплеском','Одну атаку','Колдовства');
has(2729,'5 (2d4) временных хитов до начала следующего хода ведьмы');assert.doesNotMatch(selected(2729).russian,/восстанавливает|лечение/);
has(2730,'проверку характеристики, бросок атаки или спасбросок','бросить d6 и вычесть');
has(2731,'Среднего или меньшего размера','Сл высвобождения 14','перемещается вместе с ним');
has(2732,'одну атаку клювом и две атаки когтями');has(2733,'Сл высвобождения 15','два когтя','только одну цель');
has(2734,'Телосложения Сл 15','до конца своего следующего хода','не становится испуганным');assert.doesNotMatch(selected(2734).russian,/Мудрости/);
has(2735,'три атаки жалом и две атаки косой','если держит цель в захвате');
has(2736,'ИЛИ','вместо этого схватить','без урона','Сл высвобождения 13');
has(2737,'одну атаку укусом, одну атаку косой и три атаки жалом','заменить атаку косой атакой рудиментарными руками');
has(2738,'Сл высвобождения 17','существо опутано','против другой цели');
has(2739,'одно существо в пределах 5 футов','Телосложения Сл 14','21 (6d6) урона ядом');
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
