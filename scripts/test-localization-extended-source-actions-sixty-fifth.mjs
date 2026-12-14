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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixty-fifth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 34);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 21);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 17);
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
has(2590,'в конце каждого продолжительного отдыха','значение Силы уменьшается на 1d4','продолжительный отдых после излечения болезни','Силу существа до 0','в двух спасбросках');assert.doesNotMatch(selected(2590).russian,/подряд|модификатор Силы/);
has(2591,'на 20 футов по прямой','дополнительно 7 (2d6)');
has(2592,'нападающий, которого кролень видит','попадает','уменьшает вдвое урон');
for(const i of [2593,2595]){has(i,'спасбросок Мудрости Сл 10','магически очарована','В начале следующего хода шакала-оборотня','теряет сознание на 10 минут','получает урон','действием встряхивает','на 24 часа','Нежить и существ с иммунитетом к очарованию');assert.doesNotMatch(selected(i).russian,/эльф|спасбросок Телосложения/);}
assert.equal(selected(2593).russian,selected(2595).russian);assert.equal(selected(2594).russian,selected(2597).russian);
has(2596,'две атаки скимитаром либо одну атаку скимитаром','Усыпляющий взгляд');
has(2598,'22 (5d8) урона ядом','хиты опущены этой атакой до 0','отравлена и парализована на 1 час');
has(2599,'18 (4d8)','Если урон ядом опускает хиты цели до 0','парализована, пока отравлена');
has(2600,'призывает 1 рой пауков','через 1d4 раунда','на 1 час','бонусным действием');assert.doesNotMatch(selected(2600).russian,/1d4 роя/);
has(2601,'Вытягивание жизни','вместо одной атаки когтем');
has(2602,'Среднего или меньшего размера','не удерживает в захвате двух других существ');
has(2603,'схваченное цзянши, недееспособное или опутанное','Телосложения Сл 14','полученного некротического урона','продолжительный отдых','через 24 часа','уксусом перед погребением','не уничтожат тело');
has(2607,'две атаки палицей','Ужасающее присутствие','либо','одну атаку метанием камня');
has(2610,'Ловкости Сл 23','36 (8d8) дробящего урона и 54 (12d8) урона холодом','не отталкивается и не сбивается с ног');
has(2611,'Ловкости Сл 10','не получить от него дробящего урона');
has(2612,'плюс 7 (2d6) урона ядом','Телосложения Сл 13','отравлена на 1 минуту');
has(2613,'видит','промахивается','одну атаку укусом');assert.doesNotMatch(selected(2613).russian,/попадает/);
has(2614,'следующий спасбросок против «Ауры честности»','1 минуты');
has(2616,'две атаки посохом из хлама');
has(2617,'существо или легковоспламеняющийся предмет','действие, чтобы потушить','в начале каждого своего хода');
has(2618,'требования предмета к классу, расе и уровню','спасбросок Интеллекта Сл 11','нельзя использовать снова до следующего рассвета','на 5 или больше','включая самого калке','спасбросок Ловкости Сл 11','половину этого урона');assert.doesNotMatch(selected(2618).russian,/проверка Интеллекта/);
has(2619,'две атаки ручной пилой или две атаки копьём');
has(2620,'дополнительную кость урона','не носит доспехов');
has(2621,'Два калликантзароса','совместить свои действия','5-футовую двуручную пилу','Ловкости Сл 13','Силы Сл 13','каждый калликантзарос','бонусным действием');assert.doesNotMatch(selected(2621).russian,/кнут|плеть|бесплатн/);
has(2622,'боевым посохом','подсечкой хвостом');has(2623,'+6 к попаданию','Попадание: цель','спасброске Ловкости Сл 14');assert.doesNotMatch(selected(2623).russian,/урона|d6/);
has(2625,'Большого или меньшего размера','ещё не удерживает в захвате другое существо');
has(2626,'три атаки когтями','Очарование','Покров тьмы');
has(2627,'Один гуманоид','Мудрости Сл 15','до рассвета','какой-либо вред или самоубийственный приказ','этой каракуры','24 часа','только одну цель');
has(2628,'Харизмы Сл 15','План Теней на 1 минуту','в конце каждого своего хода','в пределах 10 футов','бонусным действием','Каждый раунд','один эффект кратковременного безумия','когда каракура умирает');assert.doesNotMatch(selected(2628).russian,/кратковременного ужаса|спасбросок Мудрости/);
has(2629,'План Теней с Материального плана или обратно');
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
