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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighty-third-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 42);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 24);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 19);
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
assert.equal(review.existingDependencies.length,21);const formatNegatives=0;
has(3270,'27 (4d10 + 5)','Силы Сл 15','21 (6d6)','в начале каждого хода найтгарма','25 урона за один ход','Телосложения Сл 14','10 футов перемещения');has(3271,'16 (2d10 + 5)','10 (3d6)','только одно существо');assert.doesNotMatch(selected(3271).russian,/25 урона|срыгивает|10 футов перемещения/);
has(3272,'2d4 волков или 2 лютых волков','через 1d4 раунда','телепатическим','на 1 час','бонусным действием');
has(3273,'Зловещее присутствие','Затем','две Цепкими когтями и одну Зазубренным хвостом','ещё один раз');has(3274,'Среднего или меньшего','Сл высвобождения 16','два когтя','не может атаковать когтем, которым держит');
has(3275,'знает о её присутствии','Мудрости Сл 16','все броски атаки и спасброски с помехой','в конце каждого своего хода','24 часа');assert.doesNotMatch(selected(3275).russian,/испуган/);
has(3276,'впервые за ход','начинающее там свой ход','Ловкости Сл 13','3 (1d6)','в начале следующего хода кошмара');has(3277,'две атаки клешнёй и одну атаку жалом');has(3278,'Сл высвобождения 12','две клешни');
has(3279,'две атаки щупальцем и одну атаку хвостом либо три атаки Иссушающим прикосновением');has(3280,'Телосложения Сл 15','Гниль нихилета');has(3281,'скорости, сопротивлений и иммунитетов','снаряжение','Умерев');has(3282,'уменьшить этот урон до 0','Урон излучением можно уменьшить только вдвое');
has(3285,'Телосложения Сл 13','В течение 1 минуты','Благословением, Малым восстановлением','Через 1 минуту','хотя бы частично под водой','Полным исцелением','6 (1d12)','каждые 10 минут','через 2d6 раунда','навсегда подчинён нихилету, который командует атаковавшим зомби');
has(3286,'Бонусным действием','материального облика в эфирный');has(3287,'Все оставшиеся хиты','в виде лечения','до 0','не совершает спасбросок Стойкости нежити','сверх его максимума');
has(3288,'из одного источника','на 1d12','нельзя применить к урону излучением');
has(3289,'три атаки когтем либо две атаки Щупальцем Пустоты');for(const i of [3290,3292]){has(i,'кроме скорости и сопротивлений','снаряжение','Умерев');assert.doesNotMatch(selected(i).russian,/иммунитет/);}for(const i of [3291,3294])has(i,'не являющийся уроном излучением','на 1d12');
has(3293,'получает урон','30 футов','предотвращая столько же урона','до 0','немедленно уничтожается','каждого источника','только одного зомби');assert.doesNotMatch(selected(3293).russian,/восстанавливает хиты/);
has(3295,'Телосложения Сл 14','отравленной на 1 минуту');has(3296,'половину урона','Телосложения Сл 15','до конца своего следующего хода','В оригинале не уточняется, на какие броски распространяется эта помеха');assert.doesNotMatch(selected(3296).russian,/все броски|проверки характеристик и спасброски/);
has(3297,'Боевой рёв','три атаки Тальваром либо четыре атаки дротиком');has(3298,'враждебное','Харизмы Сл 15','в конце каждого своего хода','24 часа');has(3299,'Большой размер','в 2 раза больше костей','уже учтено выше','проверки и спасброски Силы','не может использовать Увёртливость и Сопротивление магии','недостаточно места');
has(3300,'4 (1d6+1)','4 (1d8) урона холодом в обычном облике или 8 (2d6+1) дробящего урона в увеличенном');has(3301,'Ловкости Сл 14','11 (2d10)','7 (2d6)','не становится опутанным','не может использовать это действие в увеличенном');has(3302,'удваивает число костей','не может использовать Призыв айсберга');has(3303,'две атаки булавой или Длинным луком');has(3304,'5 (1d6+2)','9 (2d6+2)');has(3305,'Прыжок с места','действие не удаётся');
has(3306,'две атаки скимитаром или метательным ножом мамбеле');has(3307,'может немедленно реакцией','бонусным действием','одну атаку укусом');has(3308,'две атаки когтями ног');has(3309,'три атаки укусом или Мамбеле','Одну атаку','Рёва владыки прайда');has(3310,'свой следующий бросок атаки до начала следующего хода владыки прайда');assert.doesNotMatch(selected(3310).russian,/реакцией|бонусным действием|спасброс/);
has(3311,'+3 к попаданию','7 (1d6 + 4)','8 (1d8 + 4)','двумя руками');has(3312,'Боевым посохом или Потусторонней яростью');has(3313,'6 (1d6 + 3)','7 (1d8 + 3)','двумя руками, плюс 3 (1d6) урона силовым полем');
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
