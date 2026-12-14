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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-twenty-first-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 42);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 35);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 21);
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
const semanticClauses={"4961": ["Среднего или меньшего", "30 футов", "5 футов в любом измерении", "покоробленное", "непригодны для использования", "с помехой", "Ловкости Сл 15"], "4962": ["схваченное", "18 (4d6+4)", "не может дышать, говорить", "вербальным компонентом", "Силы Сл 15", "половину урона и остаётся схваченным", "не подвергается другим эффектам"], "4963": ["15 футов", "Телосложения Сл 15", "22 (5d8)", "недееспособно на 1 минуту", "в конце каждого своего хода"], "4964": ["всех зрячих существ", "30 футов", "1d4 раунда", "Телосложения Сл 10"], "4966": ["свободном пространстве", "тусклый свет", "10 футов", "1 минуту", "начинает свой ход", "знает о нём", "Мудрости Сл 14", "24 часа", "иммунитет к типу урона", "бонусным действием в свои последующие ходы"], "4967": ["Дальнобойная атака заклинанием", "120 фт.", "7 (2d6)", "выбранного дракона"], "4968": ["7 (1d6 + 4)", "5 (2d4)", "Харизмы Сл 13", "максимум её хитов", "урона психической энергией", "восстанавливает столько же", "продолжительный отдых", "до 0"], "4969": ["видимое", "60 футов", "Харизмы Сл 13", "на 1 минуту", "проверки характеристик и броски атаки", "в конце каждого своего хода", "24 часа"], "4970": ["две рукопашные или дальнобойные атаки"], "4971": ["если она доступна", "3 атаки Укусом"], "4972": ["8 (2d4 + 3)", "3 (1d6)", "критическим попаданием", "сбита с ног"], "4973": ["5 футов", "22 (4d10)", "Телосложения Сл 14", "одну степень истощения", "до начала следующего хода роя"], "4974": ["Бонусным действием в свой первый ход боя", "300 футов", "слышат", "Харизмы Сл 12", "до начала следующего хода роя"], "4975": ["видимое ему существо", "Мудрости Сл 13", "до конца своего следующего хода", "следующий бросок атаки"], "4976": ["одну атаку Боевым топором и две атаки Копьём или три атаки Ручным топором"], "4977": ["слышит", "Телосложения Сл 13", "на 1 минуту", "Зверь с Интеллектом 4 или ниже", "Мудрости Сл 13", "до начала своего следующего хода"], "4979": ["150/600 фт.", "10 (1d8+4) колющего урона и 7 (2d6) урона", "укрытие наполовину и на три четверти", "большая дистанция не накладывает помеху"], "4981": ["30-футовым конусом", "Харизмы Сл 10", "на 1 минуту", "24 часа"], "4982": ["видимое", "попадает", "рукопашной атакой", "5 футов", "2 (1d4)"], "4983": ["5 (1d4 + 3)", "7 (1d8 + 3)", "с заклинанием Дубинка"], "4984": ["300 футов", "выбранное воргом", "30 футов", "Харизмы Сл 13", "на 1 минуту", "продолжительный отдых", "направление, но не точное местоположение"], "4985": ["две атаки Гельминтозом", "одно заклинание и совершить одну атаку"], "4986": ["7 (2d6)", "10 (3d6)", "Телосложения Сл 14", "не может восстанавливать хиты", "за каждые истекшие 24 часа", "до 0", "магия, исцеляющая болезни"], "4987": ["две атаки Покрытым червями кулаком или Парализующим снарядом"], "4988": ["10 (2d6 + 3)", "7 (2d6)", "Телосложения Сл 14", "каждые 24 часа", "продолжительный отдых после исцеления болезни", "до 0"], "4989": ["тела погибшего гуманоида", "скелетом или зомби", "под его контролем"], "4990": ["10 (2d6+3)", "4 (1d8)", "Большого или меньшего", "Сл высвобождения 13", "цель опутана", "не может использовать Удар или атаковать другую цель", "не может дышать или говорить"], "4991": ["5 футов", "защитный покров"], "4992": ["дышащим воздухом или водой", "Телосложения Сл 13", "14 (4d6)", "половину урона и не задыхается", "в конце каждого своего хода"], "4993": ["60 футов", "Оживление наносов"], "4994": ["слышит", "Мудрости Сл 15", "При провале существо недееспособно на 1 минуту", "При успехе существо испугано до конца своего следующего хода"], "4995": ["может использовать Парализующий ужас", "дважды использует Вытягивание жизни", "Если он в материальном облике", "Двуручным мечом"], "4996": ["5 футов", "Телосложения Сл 18", "При провале", "17 (5d6)", "24 (7d6)", "испугано или застигнуто врасплох", "максимум его хитов", "продолжительный отдых", "до 0"], "4997": ["12 (2d6 + 5)", "17 (5d6)", "Телосложения Сл 18", "отравлена на 24 часа", "не может восстанавливать хиты", "погибает, пока отравлено таким образом", "1 минуту"], "4998": ["испуганное существо", "60 футов", "Мудрости Сл 18", "парализована на 1 минуту", "в конце каждого своего хода"], "4999": ["трупа гуманоида, которого он убил", "1 дня", "под контролем"], "5000": ["Бестелесность", "скорость полёта", "схваченный, сбитый с ног и опутанный", "мгновенно", "если он окровавлен", "в любой момент действием"], "5001": ["20 (4d8+2)", "Телосложения Сл 13", "максимум её хитов", "продолжительный отдых", "до 0"], "5002": ["18 (4d6+4)", "Телосложения Сл 15", "максимум её хитов", "продолжительный отдых", "до 0"], "5003": ["видимого ему гуманоида", "10 футов", "1 минуты", "насильственной смертью", "ближайшем свободном пространстве", "семи спектров"], "5004": ["30 футов по прямой", "не уменьшает это расстояние", "не провоцирует атаки", "Впервые войдя", "Ловкости Сл 15", "гибельным угасанием", "3 (1d6)", "в начале каждого своего хода", "на солнечном свету или восстанавливает хиты"], "5005": ["видимое", "30 футов", "не являющееся конструктом или нежитью", "восстанавливает хиты", "уменьшая количество", "восстанавливаемых этим существом хитов наполовину"]};
for(const[i,clauses]of Object.entries(semanticClauses))has(Number(i),...clauses);
assert.doesNotMatch(selected(4979).russian,/урона ядом|огнём|излучением/);
assert.doesNotMatch(selected(4986).russian,/отдых/);
assert.doesNotMatch(selected(4996).russian,/половину/);
assert.doesNotMatch(selected(5004).russian,/степен.{0,3} истощения|истощён/);
const visage=selected(4966);
for(const changed of [{...visage,slug:'custom'},{...visage,russian:visage.russian.replace('24 часа','12 часов')},{...visage,russian:visage.russian.replace(/\n- Враждебное[^\n]+/,'')},{...visage,sourceFormattingRepair:{...visage.sourceFormattingRepair,rawEnglish:visage.sourceFormattingRepair.rawEnglish+' changed'}}]){assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}
for(const i of[4965,4978,4980])assert.equal(review.existingDependencies.filter(x=>x.sourceIndex===i).length,1);
const glossary=read('docs/localization/rpg-glossary-ru.json');assert.equal(review.newGlossaryConcepts.length,1);
for(const c of review.newGlossaryConcepts)assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian&&x.definitionBinding?.sourceSha256===selected(c.sourceIndex).sourceSha256));
for(const[english,russian]of[['Shillelagh','Дубинка'],['Exhaustion','Истощение'],['Create Wraith','Создание призрака'],['Create Specter','Создание спектра']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
