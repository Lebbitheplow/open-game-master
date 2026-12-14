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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventy-ninth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 31);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 26);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 12);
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
assert.equal(review.existingDependencies.length,15);const formatNegatives=0;
has(3112,'Солёные объятия, если держит существо в захвате','две атаки когтями или одну атаку укусом и одну атаку когтем');has(3113,'два когтя','только одну цель','Сл высвобождения 14');
has(3114,'Телосложения Сл 14','начинает задыхаться','остающееся в сознании','в конце каждого своего хода','высвобождается из захвата');assert.doesNotMatch(selected(3114).russian,/1 минут/);
has(3115,'не более 3 существ','до конца своего следующего хода','Мудрости Сл 14','на 5 или больше','кратковременное безумие');
has(3116,'27 (4d10 + 5)','тусклый свет в радиусе 10 футов','ещё 11 (2d10)','Харизмы Сл 19','иначе возвращается в истинный облик');
has(3117,'Ловкости Сл 19','49 (14d6)','значение его Силы уменьшается на 1d4','Сила не уменьшается','продолжительного отдыха','умирает','Силу до 0');assert.doesNotMatch(selected(3117).russian,/максимум хитов/);
has(3118,'лунного дьявола','через 1d4 раунда','на 1 час','не умрёт','бонусным действием');has(3119,'до 60 футов','видимое свободное пространство','И исходное, и конечное пространство','лунным светом');
has(3120,'атакует его','Бросок атаки совершается с помехой','если атака попадает','от неё только половину урона');assert.doesNotMatch(selected(3120).russian,/сопротивление|до конца хода/);
has(3124,'одну атаку Растворяющим укусом и одну атаку щупальцами');has(3125,'восстанавливает хиты','причинённому урону кислотой');assert.doesNotMatch(selected(3125).russian,/временные хиты/);
has(3126,'11 (2d6+4) колющего','Телосложения Сл 14','парализованной на 1 минуту','в конце каждого своего хода');assert.doesNotMatch(selected(3126).russian,/половину/);
has(3127,'Телосложения Сл 14','даже если они немагические','все остальные существа имеют сопротивление','немагическому урону частично эфирного существа','точно определяет местоположение','с преимуществом','в конце каждого своего хода');
has(3128,'При критическом попадании','одну единицу психической энергии');
has(3129,'Интеллекта не ниже 3','Интеллекта Сл 13','без сознания, но не роняет предметы','не падает ничком','параметры бурого медведя','психической энергией вместо колющего или рубящего','общие страхи','в разумах','до 0','одну единицу психической энергии','все находящиеся в фуге пробуждаются','Ячейки заклинаний и классовые умения','расходуются, но заряды и применения магических предметов не расходуются','не от существа из кошмара','немедленно повторить спасбросок с преимуществом','24 часа');
has(3131,'четыре рукопашные атаки','щупальцами, шипами и нитями','более одной атаки нитями за ход');has(3132,'Сл высвобождения 16','и опутана');has(3133,'одну атаку укусом и четыре атаки щупальцами','четыре атаки Кислотным шипом');
has(3134,'под землёй','под самой поверхностью','неподвижен','входит в пространство','реакцией','одну атаку щупальцем','сбрасывая');
has(3135,'обе атаки жалом','Большого или меньшего размера','даже если цель не является недееспособной');has(3136,'вокруг недееспособного существа','спасбросок Силы Сл 13','5 (2d4) колющего','9 (2d8) урона кислотой','половину урона и не становится схваченной','18 (4d8)','в начале каждого своего хода','не может использовать Поглощение');
has(3137,'Мудрости Сл 13','очарованной до конца своего следующего хода','недееспособно','скорость равна 0');
has(3138,'+3 к попаданию','4 (1d6 + 1)','5 (1d8 + 1)','двумя руками');has(3141,'на 1 минуту','Крошечного размера','кости урона атак оружием, основанных на Силе','проверки и спасброски Силы','наибольший размер');assert.doesNotMatch(selected(3141).russian,/уменьшает вдвое весь урон/);
has(3142,'+2 к попаданию','+5 к попаданию','4 (1d8)','6 (1d6 + 3)');
has(3143,'две атаки ударом либо три атаки ударом','Две атаки ударом','Клацанья');has(3144,'Сл высвобождения 15','цель опутана','против другой цели');has(3145,'до 5 футов','10 (3d6)','13 (3d8)','Силы Сл 15');has(3146,'Ловкости Сл 15','27 (6d8)');
has(3147,'5 (1d6 + 2) колющего','6 (1d12) урона ядом','до начала следующего хода мохового скрытня','Телосложения Сл 11','вдвое только урон ядом');has(3148,'7 (2d4 + 2)','10 футов ниже','Силы Сл 12','1d4','за каждые 10 футов','максимум 10d4');assert.doesNotMatch(selected(3148).russian,/1d6|половину/);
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
