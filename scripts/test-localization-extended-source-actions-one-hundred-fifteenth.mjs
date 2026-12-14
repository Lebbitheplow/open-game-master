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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-fifteenth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 37);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 29);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 16);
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
  const titles=[];assert.deepEqual(row.preservedPublicationTitles??[],titles);let prose=row.russian;for(const title of titles){assert.equal(row.english.split(title).length,2);assert.equal(row.russian.split(title).length,2);prose=prose.replaceAll(title,'');}assert.doesNotMatch(prose.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);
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
const semanticClauses={"4691": ["7 (1d8 + 3)", "Телосложения Сл 16", "7 (2d6)", "в начале каждого своего хода", "действием остановить кровотечение", "проверке Мудрости (Медицина) Сл 12", "магическое исцеление"], "4692": ["6 (1d6 + 3)", "7 (2d6)", "полученного урона некротической энергией", "восстанавливает столько же хитов", "продолжительный отдых", "до 0", "погребённый в земле", "следующей ночью", "Отродьем вампира"], "4693": ["видимого ей гуманоида", "30 футов", "Если цель видит её", "Мудрости Сл 16", "очарована жрицей на 1 минуту", "недееспособно", "скорость 0", "союзники причиняют", "повторить спасбросок", "другое существо действием растормошит"], "4694": ["себе 20 урона ядом", "На 1 минуту", "класс доспеха увеличивается до 20", "7 (2d6)"], "4695": ["видимого ему гуманоида", "60 футов", "должна быть ранена", "25 (6d6 + 4)", "максимум её хитов", "продолжительного отдыха", "Телосложения Сл 17 предотвращает оба эффекта", "половины нанесённого урона", "до 0"], "4696": ["30 футов", "Мудрости Сл 17", "Подчинение личности", "каждый раз", "какой-либо вред", "24 часа", "не уничтожен", "на другом плане", "бонусным действием", "не требуется концентрация"], "4697": ["2d4 Бесов или 1 Тень", "1d4 раунда", "устным приказам", "1 час", "не погибнет", "бонусным действием"], "4700": ["досягаемость 10 фт.", "до 3 целей", "12 (2d6 + 5)", "4 (1d8)", "Силы Сл 17", "при провале сбита с ног"], "4702": ["Очарование", "три атаки Укусом или Когтем", "заменить одну", "Истощающим укусом", "две атаки Когтем попадают по одному", "Большого или меньшего", "Сл высвобождения 17"], "4703": ["9 (2d4+4)", "14 (4d6)", "полученного урона некротической энергией", "восстанавливает столько же", "продолжительный отдых", "до 0", "хотя бы одну каплю крови", "следующей ночью", "Отродьем вампира"], "4704": ["видимый вампиру гуманоид", "30 футов", "Мудрости Сл 17", "на 1 день", "бонусным действием", "устным приказам", "согласной целью", "какой-либо вред или приказ к самоубийству", "<br>", "не более двух существ", "третье", "на первой цели оканчивается"], "4705": ["2d4 **Роя летучих мышей** или **Крыс**", "солнце ещё не взошло", "На открытом воздухе", "3d6 **Волков**", "1d4 раунда", "1 час", "устным приказам", "не превышает 4"], "4706": ["Среднего размера", "истинный облик нежити", "не может совершать действия, говорить или манипулировать", "невесом", "полёта 20 футов", "парить", "враждебного существа", "без протискивания", "не может проходить сквозь воду", "спасброски Силы, Ловкости и Телосложения", "немагическому урону", "кроме урона от солнечного света"], "4709": ["две атаки Когтем", "заменить одну", "Истощающим укусом", "обе атаки Когтем попадают по одному", "Большого или меньшего", "Сл высвобождения 14"], "4710": ["8 (2d4+3)", "10 (3d6)", "Максимум хитов", "полученного урона некротической энергией", "восстанавливает столько же", "продолжительный отдых", "до 0"], "4711": ["видимого ему раненого существа", "10 футов", "не все хиты", "Телосложения Сл 14", "теряет 7 (2d6) хитов", "половину этого количества", "До конца своего следующего хода", "следующий бросок атаки", "провалившему спасбросок"], "4712": ["дружественному вампиру", "видимому невольнику", "5 футов", "уменьшила бы хиты вампира до 0", "теряет 10 (3d6) хитов", "восстанавливает столько же"], "4713": ["две атаки Пронзающим длинным мечом"], "4714": ["9 (1d8 + 5)", "10 (1d10 + 5)", "двумя руками", "9 (2d8)", "Среднего или меньшего", "Сл высвобождения 17", "цель опутана", "в начале каждого своего хода", "по другим целям"], "4715": ["живое существо", "20 футов", "Телосложения Сл 17", "42 (12d6)", "половину этого урона"], "4716": ["атакует союзного вампира", "бонус +3 к КД", "5 футов"], "4717": ["Одна атака Укусом и две Когтем", "обе атаки Когтем", "по одной цели", "Телосложения Сл 15", "при провале", "7 (2d6)", "восстанавливает столько же"], "4718": ["13 (2d8+4)", "7 (2d6)", "полученного урона некротической энергией", "восстанавливает столько же", "продолжительный отдых", "до 0"], "4720": ["12 (2d8 + 3)", "Ловкости Сл 13", "роняет своё оружие", "10 футов"], "4721": ["15-футовым конусом", "Телосложения Сл 13", "18 (4d8) урона звуком", "оглохло на 1 минуту", "половину урона и не оглохло"], "4722": ["30 футов", "Телосложения Сл 13", "10 (3d6) урона звуком", "ошеломлено на 1 минуту", "половину урона и не ошеломлено", "в конце каждого своего хода"], "4723": ["радиусом 40 футов", "сильно заслоняющий", "дышащее существо", "заканчивающее свой ход", "Телосложения Сл 14", "на 1d4 + 1 раунда"], "4724": ["радиусе 20 футов", "огибает углы", "сильно заслонена", "Телосложения Сл 14", "28 (8d6)", "до конца своего следующего хода", "половину урона и не отравлено", "Туман сохраняется 1 минуту", "начинающее свой ход", "впервые за ход входящее"], "4725": ["надетым и несомым снаряжением", "до 30 футов", "видимое ей свободное пространство", "И исходное пространство, и место назначения", "в тумане"], "4726": ["13 (2d8 + 4)", "Телосложения Сл 15", "13 (3d8)", "Мертвенной порчей", "см. врезку"], "4728": ["5 (1d6+2)", "Среднего или меньшего", "Сл высвобождения 12", "цель опутана", "другую цель"], "4729": ["схваченное им существо", "Силы Сл 12", "10 (4d4)", "половину этого урона"], "4730": ["17 (4d6 + 3)", "Если цель испугана", "1d4 × 10 лет", "Высшее восстановление"], "4731": ["от атаки или заклинания", "Ужасающий облик"], "4732": ["столько атак Укусом или Плевком, сколько у неё голов"], "4733": ["30-футовым конусом", "Ловкости Сл 16", "22 (5d8) урона кислотой", "половину этого урона"], "4734": ["попадает рукопашная атака оружием", "10 футов", "Силы Сл 16", "7 (2d6)", "сбит с ног", "половину урона и не сбита с ног"]};for(const[index,clauses]of Object.entries(semanticClauses))has(Number(index),...clauses);assert.equal(Object.keys(semanticClauses).length,37);
assert.doesNotMatch(selected(4693).russian,/в конце каждого|24 часа/);assert.doesNotMatch(selected(4694).russian,/КД на 20|КД \+20/);assert.doesNotMatch(selected(4703).russian,/погребён/);for(const i of[4711,4712])assert.doesNotMatch(selected(i).russian,/урона некротической энергией/);assert.doesNotMatch(selected(4721).russian,/в конце каждого/);assert.doesNotMatch(selected(4723).russian,/1 минуту|28|8d6/);assert.doesNotMatch(selected(4730).russian,/24 часа|спасброс/);assert.ok(!selected(4727),'The corrupted full disease must be recovered independently, not silently discarded');for(const i of[4698,4699,4701,4707,4708,4719,4735])assert.equal(review.existingDependencies.filter(x=>x.sourceIndex===i).length,1);const inherited=review.existingDependencies.find(x=>x.sourceIndex===4708);assert.ok(inherited.russian.includes('теряет 14 (4d6) хитов'));
const glossary=read('docs/localization/rpg-glossary-ru.json');assert.equal(review.newGlossaryConcepts.length,1);for(const c of review.newGlossaryConcepts){assert.ok(selected(c.sourceIndex).english.toLowerCase().includes(c.englishSurface));assert.ok(selected(c.sourceIndex).russian.toLowerCase().includes(c.russianSurface));assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian&&x.definitionBinding?.sourceSha256===selected(c.sourceIndex).sourceSha256));}for(const[english,russian]of[['Thunder','Звук'],['Withering Touch','Иссушающее прикосновение'],['Call the Blood','Зов крови'],['Call Blood','Зов крови'],['Dominate Person','Подчинение личности']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
