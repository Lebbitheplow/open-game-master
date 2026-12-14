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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-twenty-second-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 42);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 34);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 23);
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
assert.equal(review.existingDependencies.length,22);let formatNegatives=0;
const semanticClauses={"5006": ["30 футов", "d4", "прибавляет", "вычитает", "следующего броска атаки или спасброска", "до начала следующего хода"], "5007": ["видимое", "помеху на этот бросок атаки", "Если атака промахивается", "одно видимое ему дружественное", "следующий бросок атаки", "до конца следующего хода"], "5008": ["15-футовым конусом", "Силы Сл 12", "на 15 футов", "сбито с ног", "50 процентов"], "5009": ["две атаки Длинным копьём", "боевой виверне", "одну атаку Укусом, Когтем или Жалом"], "5010": ["9 (1d12 + 3)", "10 (3d6)", "в пределах 5 футов", "одной рукой вместо двух", "верхом"], "5011": ["видимое", "5 футов", "реакцией", "помеху на бросок атаки", "должен держать щит"], "5012": ["одну атаку Укусом и одну атаку Жалом", "Во время полёта", "заменить одну атаку Когтями"], "5013": ["перемещается в пространство", "15 футов", "Силы Сл 15", "сбита с ног"], "5014": ["6 (1d8 + 2) урона силовым полем", "восстанавливает хиты", "живое существо", "Ловкости Сл 12", "2 (1d4)", "в конце каждого его хода", "Интеллекта (Медицина) Сл 10", "навсегда уменьшив КД своего доспеха или щита на 1"], "5015": ["6 (1d8 + 2) дробящего", "особенности ксанки Поглощение"], "5016": ["10 футов", "Ловкости Сл 11", "7 (2d6)", "половину"], "5017": ["кроме конструкта или нежити", "20 футов", "Интеллекта Сл 15", "24 (7d6)", "ослеплённым и оглохшим до конца своего следующего хода"], "5018": ["чья судьба испорчена", "Харизмы Сл 15", "сохраняет контроль над телом", "по 1 минуте в день", "бонусным действием", "Изменение памяти со Сл 15", "раз в 24 часа", "Мудрости (Проницательность) Сл 18", "Рассеивание зла и добра", "не более четырёх нитей"], "5019": ["две атаки Когтем и одну атаку Изменяющим судьбу жалом"], "5020": ["15 (2d10 + 4)", "Харизмы Сл 16", "проверки Харизмы и спасброски Харизмы", "магии прорицания", "магические датчики наблюдения", "эмоции или читающим мысли", "Рассеивание зла и добра"], "5021": ["одну Ударом щитом и две Боевым топором", "обе атаки Боевым топором попадают по одной цели", "Ловкости Сл 16", "11 (2d10)"], "5022": ["восстанавливая 10 хитов", "10 хитов в начале каждого своего хода", "броски рукопашной атаки по нему", "бонусное действие", "недееспособен"], "5023": ["урон, который убил бы его", "видимое", "30 футов", "Телосложения Сл 16", "10 (3d6)", "стабилизирована и не погибает", "до 0", "Через 2 раунда"], "5024": ["одну атаку Укусом и три атаки Когтем или три атаки Броском камня"], "5025": ["15-футовым конусом", "Ловкости Сл 14", "до конца своего следующего хода", "скорость уменьшается на 10 футов", "все броски атаки оружием"], "5026": ["две атаки Ложноножкой", "Если Мерзкий переход доступен", "вместо одной атаки"], "5027": ["видимое ей свободное", "50 футов", "5 футов", "Телосложения Сл 16", "10 (3d6)", "до конца своего следующего хода", "впервые входит", "начинает там свой ход", "1 минуту", "до гибели"], "5028": ["выбирает её целью рукопашной атаки", "пространство этой лужи свободно", "предотвращая урон от атаки", "Телосложения Сл 16", "10 (3d6)", "до конца своего следующего хода"], "5029": ["мёртвого гуманоида или великана", "5 футов", "менее 1 минуты назад", "два вопроса", "Максимум и текущее количество хитов", "на 10 на 1 час", "основанным на Силе, а также ко всем спасброскам на 1 час"], "5030": ["15-футовым конусом", "Телосложения Сл 12", "10 (4d4) урона звуком", "на 1 минуту", "в конце каждого своего хода"], "5031": ["7 (2d4 + 2)", "Большого или меньшего", "Сл высвобождения 12", "цель опутана", "только две цели"], "5032": ["по схваченному", "Большого или меньшего", "захват оканчивается", "7 (2d6)", "в начале каждого хода", "только одно существо", "10 или больше урона за один ход", "Телосложения Сл 11 в конце этого хода", "10 футов", "10 футов перемещения"], "5033": ["120 футов", "Мудрости Сл 12", "если способно издавать звуки", "1 часа", "скрыто магией", "на другом плане"], "5034": ["Погибель богохульника", "три атаки"], "5035": ["видимого", "30 футов", "Мудрости Сл 18", "не может накладывать заклинания или поддерживать концентрацию", "до начала следующего хода"], "5036": ["Ловкости Сл 18", "22 (5d8) дробящего", "22 (5d8) урона излучением", "до 10 футов", "половину урона и не оттолкнуто"], "5037": ["две атаки", "двумя атаками Когтем", "Среднего или меньшего", "Сл высвобождения 15", "автоматически попадает", "не может совершать атаки Когтем по другим"], "5038": ["видимое", "попадает по нему рукопашной атакой", "бросок атаки с помехой", "промахивается рукопашной атакой оружием", "перебросить бросок атаки с преимуществом"], "5039": ["Каждое враждебное", "Мудрости Сл 15", "на 1 минуту", "не может дышать под водой", "рассеивает заклинания", "временно подавляет", "естественным устройством тела", "с преимуществом броски атаки", "в конце каждого своего хода"], "5040": ["2d4 гигантских крабов или 1 гигантского осьминога", "1d4 раунда", "1 час", "не погибнет", "бонусным действием"], "5041": ["десяти миль", "Строения", "55 (10d10)", "27 (5d10)", "на 1 час", "Телосложения Сл 18"], "5042": ["одну атаку Рогами и две атаки Растаптыванием"], "5043": ["25 (3d10 + 9)", "критическое попадание", "кости урона трижды вместо двух раз"], "5044": ["1 мили", "Телосложения Сл 17", "44 (8d10)", "на 1 час", "неорганического материала", "с помехой"], "5045": ["30 футов по прямой", "Большого или меньшего", "не провоцирует атаки", "Впервые войдя", "Ловкости Сл 17", "54 (12d8)", "не сбито с ног"], "5046": ["13 (3d6 + 3)", "Большого или меньшего", "прикрепляется", "только по цели", "с преимуществом", "5 футов перемещения", "действием", "проверке Силы Сл 13"], "5049": ["5 (2d4 + 2)", "20", "кисть цели", "продолжительного отдыха цели", "1", "с йоббо"]};
for(const[i,clauses]of Object.entries(semanticClauses))has(Number(i),...clauses);
assert.doesNotMatch(selected(5014).russian,/Мудрости \(Медицина\)/);
assert.doesNotMatch(selected(5008).russian,/урона|Телосложения/);
const heart=selected(5029);
for(const changed of [{...heart,slug:'custom'},{...heart,russian:heart.russian.replace('10 на 1 час','10 на 2 часа')},{...heart,russian:heart.russian.replace(/\n- Якирианец поглощает[^\n]+/,'')},{...heart,sourceFormattingRepair:{...heart.sourceFormattingRepair,rawEnglish:heart.sourceFormattingRepair.rawEnglish+' changed'}}]){assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}
for(const i of[5047,5048,5050])assert.equal(review.existingDependencies.filter(x=>x.sourceIndex===i).length,1);
assert.equal(review.newGlossaryConcepts.length,0);const glossary=read('docs/localization/rpg-glossary-ru.json');for(const[english,russian]of[['Thunder','Звук'],['Protection','Защита'],['Seize Strand','Захват нити'],['Dismantling Leg','Разбирающая лапа']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
