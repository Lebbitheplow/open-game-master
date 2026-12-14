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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixty-sixth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 34);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 29);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 16);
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
assert.equal(review.existingDependencies.length,15);let formatNegatives=0;
has(2630,'Большого или меньшего размера','случайном направлении','за каждые преодолённые 10 футов','Ловкости Сл 15');
has(2631,'другого существа','22 (4d8 + 2)','от всех болезней и ядов');assert.ok(review.sourceIssues.some(x=>x.sourceIndex===2631));
has(2633,'одна атака','20 или больше','он выживает','Сокрушение');
has(2634,'застигнуто врасплох, схвачено кечем или не видит кеча','на 5 футов','автоматически попадает атакой','не может дышать');assert.doesNotMatch(selected(2634).russian,/бесплатн|каждый ход получает/);
has(2635,'половины своей скорости','не провоцируя атаки','попытаться скрыться');
has(2636,'Вопль','две атаки клешнями');has(2637,'Большого или меньшего размера','две клешни','только одну цель');
has(2638,'Если обе атаки попадают по одной цели','Смертельное вращение');has(2639,'Среднего или меньшего размера','Телосложения Сл 13','ошеломлённым до конца своего следующего хода','и он, и цель погружены в воду');
has(2640,'Ловкости Сл 13','проверке Силы Сл 13','включая саму цель','КД 10; 3 хита','к дробящему урону, яду и психической энергии');
has(2641,'две атаки водорослевыми усиками','Подтягивание','две атаки ударом');
has(2642,'досягаемость 50 фт.','Сл высвобождения 16','тот же усик','в начале своего следующего хода','начинает задыхаться');assert.doesNotMatch(selected(2642).russian,/урона|каждого своего хода/);
has(2643,'Телосложения Сл 12','лишено сознания на 1 минуту','получает урон','действием будит');
has(2644,'одну ядовитым шипом и две когтями');
has(2645,'6 (1d4 + 4) колющего','Телосложения Сл 14','7 (2d6) урона ядом','3 (1d6) урона ядом в начале каждого своего хода');
has(2646,'18 (4d8) урона огнём','эту способность','неактивной на 1 минуту','был активен как минимум 1 минуту');assert.doesNotMatch(selected(2646).russian,/Обжигающий газ|18 \(4d8\) урона кислотой/);assert.ok(review.sourceClarifications.some(x=>x.sourceIndex===2646));
has(2647,'радиусом 20 футов','Интеллекта Сл 14','с особенностью мировоззрения','сбито с толку на 1 минуту','на следующие 24 часа');
has(2651,'радиусом 10 футов','Интеллекта Сл 12','сбито с толку','феромонам хаоса порождений халкоса');assert.doesNotMatch(selected(2651).russian,/особенностью мировоззрения|с помехой/);
has(2648,'Интеллекта Сл 16','28 (8d6)','ошеломлённой до конца своего следующего хода');assert.doesNotMatch(selected(2648).russian,/половину|которое видит/);
has(2649,'недееспособное существо с мозгом и Интеллектом 6 или выше','мозговыми личинками','Успешно применив эту атаку','в течение 24 часов');
has(2650,'видит или чувствует','Обнаружение мировоззрения','+4 к КД','против спровоцировавшей реакцию атаки');assert.doesNotMatch(selected(2650).russian,/до начала|до конца/);
has(2652,'Телосложения Сл 12','недееспособным на 1 минуту','не может дышать','в конце каждого своего хода');
has(2653,'металлический доспех','оружие или щит','если не преуспеет','Ловкости Сл 12');assert.doesNotMatch(selected(2653).russian,/половину/);
has(2654,'31 (9d6) урона ядом','Телосложения Сл 16');
has(2655,'кислотой, холодом, силовым полем, электричеством или звуком','До конца своего следующего хода','сопротивление','любым оружием','7 (2d6)');assert.doesNotMatch(selected(2655).russian,/огнём/);
has(2656,'три атаки языками','Подтягивание','одну атаку укусом');
has(2657,'схваченное ходумодумо','21 (6d6)','30 или больше','в конце этого хода','Телосложения Сл 20','всех проглоченных существ','15 футов перемещения');assert.doesNotMatch(selected(2657).russian,/спасброске Ловкости|только одно существо/);
has(2658,'досягаемость 50 фт.','Сл высвобождения 18','в начале каждого своего хода','8 (1d4 + 6) колющего');assert.doesNotMatch(selected(2658).russian,/задых/);
has(2659,'вместо обычного перемещения','общим весом до 50 фунтов','Уход в иной мир','проверка Интеллекта (Магия) Сл 15','обычными предметами','даже если она удалит символ','Если символ удаляет кто-то другой','Эфирный план','спасбросок Харизмы Сл 15','без какого-либо своего имущества','рядом с символом');
has(2660,'Починка','Малая иллюзия','Фокусы','по желанию','не требуя материальных компонентов','Харизму');
has(2661,'1 рой летучих мышей, насекомых или крыс','через 1d4 раунда','на 1 час','бонусным действием');
has(2662,'внутри строения','Потайной дом','15 футов от символа');assert.doesNotMatch(selected(2662).russian,/которое видит/);
has(2667,'шириной 5 футов и длиной 60 футов','Телосложения Сл 23','35 (10d6) урона огнём и 35 (10d6) урона излучением','окровавлен','60-футового конуса вместо линии');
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
