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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighty-sixth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 41);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 33);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 18);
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
assert.equal(review.existingDependencies.length,19);const formatNegatives=0;
has(3402,'30 футов','радиусом 15 футов','1 минуту','тёмным зрением','немагический свет');has(3403,'Гуманоид','Мудрости Сл 14','парализована на 1 минуту','в конце каждого своего хода');has(3404,'1 час','атакует или накладывает');
has(3405,'1 час','скорость равна 0','скорость полёта — 30','единица скорости полёта в оригинале не указана','использовать или ронять предметы','не может проходить сквозь жидкость','сопротивление немагическому урону','спасброски Силы, Ловкости и Телосложения','не может падать');assert.doesNotMatch(selected(3405).russian,/10 футов|проверки характеристик/);has(3406,'Телосложения Сл 14','36 (8d8)');assert.equal(selected(3406).russianName,'Конус холода (5-й уровень; В, С)');
has(3407,'две атаки копьём или клыком и одну атаку укусом');has(3408,'21 (3d10+5)','Силы Сл 15');has(3410,'Ловкости Сл 15','21 (6d6)','Разжёвывание камня в течение последней минуты');has(3412,'Ловкости Сл 10','не получить от него дробящего урона');
has(3413,'Ударом щупальцем','Укусом Пустоты','три атаки Плевком Пустоты');has(3414,'12 (2d6+5)','7 (2d6)','до конца своего следующего хода','Интеллекта Сл 15');
has(3415,'дробящий, колющий или рубящий','4 (1d8)','отравленным до конца своего следующего хода','Телосложения Сл 15','до начала следующего хода огра','впервые за ход','начинающее там свой ход');
has(3416,'Силы Сл 14','Маленького и меньшего','с помехой','14 (4d6)','10 футов','не отталкивается и не падает ничком');has(3417,'Рывок','Силы Сл 14','не провоцирует атаки цели, провалившей');has(3418,'20 футов по прямой','Среднего или меньшего','во время этого перемещения он впервые','Силы Сл 14','14 (4d6)');
has(3419,'12 (2d6 + 5)','8 (1d6 + 5)','не больше половины хитов','кости урона трижды вместо двух раз');has(3420,'две атаки Иссушающим ударом');has(3421,'12 (2d8+3)','7 (2d6)','Телосложения Сл 15','предотвращающем только уменьшение максимума хитов','продолжительный отдых','максимум хитов до 0');
has(3422,'21 (6d6)','Ловкости Сл 15','не задыхается','способное дышать под водой','Телосложения Сл 15 в конце каждого своего хода');has(3423,'Хобот','Бивнями или Растаптыванием');assert.equal(review.existingDependencies.find(x=>x.sourceIndex===3423&&x.sourceTitle==='Gore').russianName,'Бивни');
has(3424,'Сл высвобождения 17','Большого или меньшего','опутана','против другой цели');assert.doesNotMatch(selected(3424).russian,/урона/);has(3425,'кубе с ребром 20 футов','Ловкости Сл 17','35 (10d6)');
has(3426,'Распыление масла','одну укусом и две Кулаком');has(3427,'Ловкости Сл 16','уязвимость к урону огнём до конца следующего хода дракона');has(3428,'Ловкости Сл 17','15 (2d8 + 6)');has(3429,'Всплеск силы рога исчадия','Двуручным мечом');
has(3430,'две атаки когтем или глефой либо три атаки Магическим зарядом','Одну атаку','Колдовства');has(3431,'15 (2d10+4)','9 (1d10+4)','Среднего или меньшего','плюс 10 (3d6)');has(3432,'Силы Сл 14','31 (9d6) урона холодом','15 футов','не отталкивается');assert.doesNotMatch(selected(3432).russian,/ничком/);
has(3433,'три атаки Скипетром','дважды использовать Некротический луч');has(3434,'знает о его присутствии','Мудрости Сл 16','не может восстанавливать хиты магическими','отдыхом и другими немагическими','бросок атаки или спасбросок','бросить d4 и вычесть','Снятие проклятия');assert.doesNotMatch(selected(3434).russian,/проверки характеристик|продолжительный отдых/);has(3435,'КД на 3 против одной атаки','преуспеть в проваленном спасброске');assert.doesNotMatch(selected(3435).russian,/переброс/);
has(3436,'не может дышать','опутано, больше не схвачено','21 (6d6)','Воды непостижимого принуждения','решает не причинять','перемещается вместе с ним','проверке Силы Сл 16','действием','5 футов');
has(3437,'диск','радиусом 60 футов и толщиной 10 футов','Умиротворение','Смятение','Сл спасброска 16','одинаковым для всех');
has(3438,'Телосложения Сл 16','45 (10d8)','на минуту','Умиротворённое существо очаровано и не может атаковать','ближайшему существу, кроме оазиса-слизи','и атаковать его','в случайном направлении','в конце каждого своего хода');assert.doesNotMatch(selected(3438).russian,/Мудрости Сл|d10/);
has(3439,'14 (4d6) урона ядом','Телосложения Сл 13','не задыхается','в конце каждого своего хода');assert.doesNotMatch(selected(3439).russian,/отравлен/);
has(3440,'меньше 1 недели','1d6 хитов за каждую категорию размера','Крошечное','4d6','труп уничтожен','нельзя использовать на нём снова');has(3441,'Среднего или большего','рубящего урона','2 новые слизи','не менее 10 хитов','с округлением вниз','на одну категорию размера меньше');assert.doesNotMatch(selected(3441).russian,/электричеством/);
has(3442,'Ложноножкой и три атаки Взмахом оружия');has(3443,'10 (2d4+5)','дробящего, колющего или рубящего','по выбору слизи');has(3444,'больше 10 хитов','кислотой, холодом, электричеством или рубящего','потерять 10 хитов','Крошечного размера','имеет 10 хитов','не может совершать атаки Взмахом оружия','эту реакцию или легендарные действия');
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
