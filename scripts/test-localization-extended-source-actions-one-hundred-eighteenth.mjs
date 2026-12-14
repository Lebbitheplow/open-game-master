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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-eighteenth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 36);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 30);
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
assert.equal(review.existingDependencies.length,16);const formatNegatives=0;
const semanticClauses={"4826": ["9 (2d6 + 2)", "Сл высвобождения 12", "грик", "другую цель"], "4827": ["Разумные существа", "60 футов", "слышать её голос", "Харизмы Сл 13", "1 минуты", "преимущество к проверкам Харизмы", "не могут атаковать кошку-вампуса", "не будут ранены"], "4828": ["60 футов", "слышащее песню", "Харизмы Сл 13", "очаровано на 1 минуту", "в конце каждого своего хода", "или эффект на нём оканчивается", "этой кошки-вампуса", "24 часа"], "4829": ["15 футов", "слышащее вопль", "Мудрости Сл 13", "10 (3d6) урона звуком", "испугано до конца своего следующего хода", "половину урона и не испугано"], "4830": ["в пространстве блуждающей дымки", "Мудрости Сл 17", "27 (6d8)", "дезориентировано до конца своего следующего хода", "половину урона и не дезориентировано", "движется в случайном направлении"], "4831": ["10 футов", "Ловкости Сл 17", "35 (10d6)", "скорость уменьшена вдвое на 1 минуту", "половину урона и его скорость не уменьшается", "спасбросок Телосложения Сл 17", "в конце каждого своего хода"], "4832": ["20-футовым конусом", "Ловкости Сл 15", "24 (7d6)", "половину этого урона"], "4833": ["две атаки Ударом и одну атаку Катапультой"], "4834": ["видимую ему точку", "120 футов", "10 футов от этой точки", "Ловкости Сл 19", "16 (3d10)", "сбита с ног", "половину урона и не сбита с ног"], "4835": ["18 (3d8 + 5)", "Сл высвобождения 16", "существо опутано", "по другой цели"], "4836": ["60 футов", "Телосложения Сл 16", "42 (12d6)", "половину этого урона"], "4838": ["Взгляд сегментированного глаза", "Затем", "две атаки Хоботком"], "4839": ["11 (2d6 + 4)", "половины нанесённого урона", "Если цель — заклинатель", "с помехой спасброски Телосложения для поддержания концентрации", "до конца своего следующего хода"], "4840": ["видимое варду существо", "30 футов", "Телосложения Сл 15", "случайное состояние", "до конца своего следующего хода", "d4", "ослеплена (1), испугана (2), оглохла (3) или недееспособна (4)"], "4841": ["4 (1d6 + 1)", "потратить ячейку заклинания", "7 (2d6)", "3 (1d6)", "каждый уровень потраченной ячейки выше 1-го"], "4842": ["видимое жрецу", "60 футов", "Ловкости Сл 13", "9 (2d8)", "игнорирует укрытие"], "4843": ["14 (4d6)", "следующий бросок атаки по цели", "до конца следующего хода жреца", "с преимуществом"], "4844": ["видимом ему существе, предмете или магическом эффекте", "120 футов", "ячейка 3-го уровня или ниже", "ячейку 4-го уровня или выше", "проверку характеристики Мудрость", "Сл 10 + уровень заклинания", "при успехе"], "4845": ["радиусе 10 футов на 10 минут", "выбрать видимых ему существ", "не действует", "труднопроходимой местностью", "впервые за ход входит", "начинает там свой ход", "Мудрости Сл 13", "10 (3d6)", "излучением или некротической энергией", "по выбору жреца", "половину урона"], "4851": ["10 (2d6 + 3)", "Сл высвобождения 14", "Среднего или меньшего", "два щупальца", "только одну цель"], "4854": ["две атаки Леденящим когтем"], "4855": ["7 (1d6 + 4)", "14 (4d6)", "половины нанесённого урона холодом", "Телосложения Сл 16", "ознобом на 1 минуту", "7 (2d6) урона холодом в начале каждого своего хода", "в конце каждого своего хода", "погибший во время действия озноба", "через 24 часа", "Леденящим духом", "не вернут к жизни или его тело не уничтожат"], "4856": ["видимое ему существо", "30 футов", "Мудрости Сл 13", "с помехой броски атаки", "до конца своего следующего хода"], "4857": ["22 (5d6 + 5)", "половина урона, пока отряд окровавлен"], "4858": ["длиной 20 футов и шириной 5 футов", "Ловкости Сл 11", "22 (5d8) урона силовым полем", "половину этого урона"], "4859": ["может использовать Очаровывающий взгляд", "В облике коня", "две атаки Укусом", "В гуманоидном облике", "две атаки Длинным мечом", "В гибридном облике", "одну Укусом и одну Длинным мечом"], "4860": ["видимое ему существо", "30 футов", "Харизмы Сл 12", "очарована на 1 минуту", "недееспособна", "перемещаться только к водяному коню", "в конце каждого своего хода", "преимущество к этому спасброску", "если получала урон после конца своего предыдущего хода", "или эффект на ней оканчивается", "этого водяного коня", "24 часа"], "4861": ["Визг", "одну атаку Укусом и одну атаку Жалом"], "4862": ["10 (2d6 + 3)", "Сл высвобождения 13", "цель опутана", "не может Кусать другую цель"], "4863": ["40 футов", "слышащее водного прыгуна", "Телосложения Сл 12", "испугано до начала следующего хода водного прыгуна", "преуспевшее в спасброске", "24 часа"], "4864": ["атаку Укусом", "схваченному им существу Среднего или меньшего", "При попадании", "захват оканчивается", "ослеплена и опутана", "полное укрытие", "10 (3d6)", "в начале хода водного прыгуна", "одно существо", "Если водный прыгун погибает", "5 футов перемещения", "ничком"], "4865": ["две атаки Водяным щупальцем или Водяным зарядом", "обе атаки Водяным щупальцем попадают по одному существу", "Захлёстывание, если оно доступно"], "4866": ["17 (3d8+4)", "Сл высвобождения 15", "Большого или меньшего", "не более трёх целей"], "4867": ["одно схваченное им существо", "захват оканчивается", "цель обволочена, она опутана", "не может дышать, если не умеет дышать под водой", "атаки Водяным щупальцем элементаля не могут попасть по ней", "9 (2d8)", "в начале каждого хода элементаля", "<br>", "перемещается вместе с ним", "только одно существо", "5 футов", "в том числе сама цель", "действием", "проверке Силы Сл 15"], "4869": ["Одна атака Укусом и две Когтями", "обе атаки Когтями попадают", "Среднего или меньшего", "Клювом", "Сл высвобождения 15", "цель опутана", "автоматически попадает по ней Клювом", "по другим целям"], "4870": ["Клудде! Кледде! Клеуре!", "30-футовым конусом", "Мудрости Сл 15", "22 (5d8)", "испугано на 1 минуту", "половину урона и не испугано", "в конце каждого своего хода"]};for(const[index,clauses]of Object.entries(semanticClauses))has(Number(index),...clauses);assert.equal(Object.keys(semanticClauses).length,36);
assert.doesNotMatch(selected(4826).russian,/опутана/);assert.doesNotMatch(selected(4827).russian,/очарован|Интеллект.*[0-9]/);assert.doesNotMatch(selected(4836).russian,/отравлена|отравлено/);assert.doesNotMatch(selected(4844).russian,/проверку.*Магия/);assert.doesNotMatch(selected(4845).russian,/15 футов|3d8/);assert.doesNotMatch(selected(4851).russian,/опутана/);assert.doesNotMatch(selected(4856).russian,/испугана|состояние/);assert.doesNotMatch(selected(4864).russian,/Телосложения|изрыгает|10 футов перемещения/);assert.doesNotMatch(selected(4866).russian,/опутана/);assert.doesNotMatch(selected(4867).russian,/ослеплена|полное укрытие/);assert.ok(selected(4870).english.includes('Kludde! Kledde! Kleure!'));assert.doesNotMatch(selected(4870).russian,/Kludde|Kledde|Kleure/);for(const i of[4837,4846,4847,4848,4849,4850,4852,4853,4868])assert.equal(review.existingDependencies.filter(x=>x.sourceIndex===i).length,1);assert.equal(selected(4843).russianName,'Направляющий снаряд (1-й уровень; В, С)');
const glossary=read('docs/localization/rpg-glossary-ru.json');assert.equal(review.newGlossaryConcepts.length,1);for(const c of review.newGlossaryConcepts){assert.ok(selected(c.sourceIndex).english.toLowerCase().includes(c.englishSurface));assert.ok(selected(c.sourceIndex).russian.toLowerCase().includes(c.russianSurface));assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian&&x.definitionBinding?.sourceSha256===selected(c.sourceIndex).sourceSha256));}for(const[english,russian]of[['Thunder','Звук'],['Guiding Bolt','Направляющий снаряд'],['Whelm','Захлёстывание'],['Spirit Guardians','Духовные стражи'],['Chill Haunt','Леденящий дух'],['Baleful Wail','Зловещий вой']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
