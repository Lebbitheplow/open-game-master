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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-twenty-fourth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 30);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 19);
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
assert.equal(review.existingDependencies.length,17);let formatNegatives=0;
const semanticClauses={"5097": ["В стремительном облике", "три атаки Стремительным растерзанием", "В неповоротливом облике", "две атаки Неповоротливым ударом"], "5098": ["12 (2d8 + 3)", "7 (2d6) урона силовым полем", "критическое попадание", "сбита с ног"], "5099": ["30-футовым конусом", "Интеллекта Сл 15", "21 (6d6)"], "5100": ["получает урон", "начинает свой ход", "предотвращая урон или отменяя состояние", "реакцию, даже будучи парализованным или ошеломлённым"], "5101": ["60 футов", "слышит", "Телосложения Сл 13", "21 (6d6) урона звуком"], "5102": ["60 футов", "слышит", "Мудрости Сл 13", "очаровано на 1 минуту", "тоже очаровано зилаком", "d100 в начале каждого своего хода", "51-100", "не может совершать действия до начала своего следующего хода"], "5103": ["на 1 час", "зверя, чудовище или растение", "показателем опасности 1 или ниже", "по мысленным указаниям", "ходит сразу после него", "не может использовать особенности, действия или заклинания, вынуждающие цель совершать спасбросок"], "5104": ["13 (2d8 + 4)", "Среднего или меньшего", "схваченное зимви", "14 (4d6)", "в начале каждого хода", "20 или больше урона за один ход", "Телосложения Сл 14 в конце этого хода", "всех проглоченных существ", "5 футов", "Урон желудку зимви не причиняет урона самому зимви", "двух существ Среднего размера или четырёх существ Маленького", "5 футов перемещения"], "5105": ["11 (2d6 + 4)", "ещё не держит другое существо", "Сл высвобождения 11"], "5106": ["одну атаку Укусом и одну атаку Когтями", "заменить атаку Укусом использованием Проглатывания"], "5107": ["11 (2d6 + 4)", "Сл высвобождения 12", "Среднего или меньшего", "два когтя", "только одну цель"], "5109": ["13 (2d8 + 4)", "Большого или меньшего", "Силы Сл 15", "14 (4d6)", "только одну цель", "20 или больше урона за один ход", "Телосложения Сл 13 в конце этого хода", "10 футов", "20 футов перемещения"], "5110": ["по одной атаке Укусом на каждую голову", "одну атаку Когтями"], "5113": ["Змей-головастик", "одну атаку Укусом и одну атаку Когтями"], "5114": ["две атаки Когтем", "столько атак Укусом, сколько у него голов"], "5117": ["22 (5d6 + 5)", "Среднего или меньшего", "Сл высвобождения 11"], "5118": ["одна схваченная цель", "32 (5d10 + 5)", "орда восстанавливает столько же хитов"], "5119": ["6 (1d6 + 3)", "Среднего или меньшего", "Сл высвобождения 13", "не может захватить другую цель"], "5120": ["схваченное зомби", "8 (1d10 + 3)", "в количестве, равном нанесённому урону"], "5121": ["15-футовым конусом", "Телосложения Сл 15", "9 (2d8) урона огнём", "7 (2d6) урона ядом", "до начала следующего хода зомби", "сильно заслонена"], "5122": ["Три атаки Когтем Пустоты или Зарядом Пустоты"], "5123": ["8 (1d8+4)", "7 (2d6)", "кроме конструкта или нежити", "Телосложения Сл 15", "3 (1d6)", "в начале каждого своего хода", "действием", "Интеллекта (Магия) Сл 12", "магическое лечение"], "5125": ["5 (1d6+2)", "Сл высвобождения 12", "Среднего или меньшего", "ещё не держит в захвате другое существо"], "5126": ["схваченное им существо", "Телосложения Сл 12", "2 (1d4)", "Гуманоид, убитый этим бонусным действием", "24 часа", "не вернут к жизни", "тело не уничтожат"], "5127": ["две атаки Моргенштерном"], "5128": ["7 (1d8 + 3)", "13 (3d8) урона излучением или огнём"], "5129": ["30 футов", "Мудрости Сл 16", "ослеплено на 1d4 раунда", "Нежить, провалившая", "13 (3d8) урона огнём", "до трёх заклинаний", "3-го уровня или ниже"], "5130": ["естественные и магические источники света", "Телосложения Сл 16", "18 (4d8)", "Тьма", "до конца следующего хода зори"], "5131": ["Изменение удачи", "одну Укусом и две Когтями"], "5132": ["видимого", "30 футов", "не может выбрать себя", "до конца своего следующего хода", "Мудрости Сл 15", "Если цель проваливает спасбросок", "одному броску атаки или спасброску до начала своего следующего хода"]};
for(const[i,clauses]of Object.entries(semanticClauses))has(Number(i),...clauses);
assert.doesNotMatch(selected(5102).russian,/повторять спасбросок|24 часа/);assert.doesNotMatch(selected(5107).russian,/цель опутана/);assert.doesNotMatch(selected(5121).russian,/отравлен/);assert.doesNotMatch(selected(5123).russian,/Медицина|теряет.*хит/);
for(const i of[5102,5132]){const row=selected(i);for(const changed of [{...row,slug:'custom'},{...row,russian:row.russian.replace(/\n- [^\n]+/,'')},{...row,sourceFormattingRepair:{...row.sourceFormattingRepair,rawEnglish:row.sourceFormattingRepair.rawEnglish+' changed'}}]){assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}}
for(const i of[5096,5111,5112,5115,5116,5124])assert.equal(review.existingDependencies.filter(x=>x.sourceIndex===i).length,1);
assert.equal(review.newGlossaryConcepts.length,2);const glossary=read('docs/localization/rpg-glossary-ru.json');for(const c of review.newGlossaryConcepts)assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian&&x.definitionBinding?.sourceSha256===selected(c.sourceIndex).sourceSha256));for(const[english,russian]of[['Thunder','Звук'],['Sluggish Form','Неповоротливый облик'],['Darting Form','Стремительный облик'],['Void Claw','Коготь Пустоты']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
