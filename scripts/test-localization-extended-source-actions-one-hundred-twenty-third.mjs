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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-twenty-third-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 29);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 22);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 22);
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
assert.equal(review.existingDependencies.length,23);let formatNegatives=0;
const semanticClauses={"5051": ["60-футовой линией шириной 5 футов", "Ловкости Сл 16", "55 (10d10)", "до 0", "погибает и восстаёт зомби", "сразу после дракона-зомби", "существа, управляющего драконом-зомби"], "5053": ["три атаки: одну Укусом и две Когтем"], "5054": ["Телосложения Сл 16", "45 (13d6)", "продолжительный или короткий отдых", "Малым восстановлением", "половину урона и не отравлена"], "5056": ["Ловкости Сл 16", "38 (11d6) рубящего урона"], "5057": ["Телосложения Сл 15", "44 (8d10) урона звуком"], "5058": ["Дыхание излучением", "Ловкости Сл 15", "44 (8d10)", "Слепящее дыхание", "Телосложения Сл 15", "Мудрости Сл 15", "изгнана на 1 минуту", "показателем опасности 1 или ниже", "немедленно уничтожена"], "5059": ["14 (2d10 + 3)", "теряет 3 хита", "в начале каждого своего хода", "шести раундов", "магическое лечение", "за каждую кровоточащую рану"], "5060": ["50-футовой линией шириной 5 футов", "21 (6d6)", "теряют ещё 5 хитов", "6 раундов", "Ловкости Сл 12", "не влияет на кровотечение", "Только магическое лечение", "1 раунд"], "5061": ["30 футов", "5 футов", "Ловкости Сл 14", "42 (12d6)"], "5062": ["Интеллекта Сл 15", "49 (9d10)"], "5064": ["Мудрости Сл 16", "40 (9d8)"], "5065": ["25 (3d12 + 6)", "Среднего или меньшего", "Сл высвобождения 16", "цель опутана", "не может кусать другую цель"], "5070": ["попадает дальнобойная атака", "КД на 4", "Если атака промахивается", "30 футов", "исходный бросок атаки"], "5071": ["40-футовой линией шириной 5 футов", "Ловкости Сл 15", "49 (11d8) урона силовым полем"], "5072": ["Силы Сл 16", "11 (2d10)", "25 футов", "75 процентов"], "5073": ["Телосложения Сл 17", "42 (12d6)", "отравлено на 1 минуту", "в конце каждого своего хода"], "5075": ["Вместо нанесения урона", "один выбранный им магический эффект", "3-го уровня или ниже"], "5076": ["11 (2d6 + 4)", "не конструкт и не нежить", "Телосложения Сл 14", "теряет 3 (1d6) хита", "в начале каждого своего хода", "действием", "Мудрости (Медицина) Сл 12", "магическое лечение"], "5077": ["Ловкости Сл 14", "28 (8d6)", "труднопроходимой местностью на 1 минуту"], "5079": ["24 (3d12 + 5)", "Среднего или меньшего", "Сл высвобождения 15", "цель опутана", "по другой цели"], "5081": ["30-футовым кубом", "1d10 дробящего урона за каждые 10 футов", "максимум 20d10", "впервые за ход", "Ловкости Сл 17", "в конце каждого своего хода", "пока оружие дыхания дракона не перезарядится"], "5083": ["добавляет 4", "одной атаки", "должен видеть атакующего"], "5084": ["Силы Сл 15", "27 (6d8)", "до 15 футов", "50 процентов"], "5085": ["одну Укусом и одну Когтями", "Завывание вместо атаки Укусом"], "5086": ["враждебное", "слышит", "Мудрости Сл 12", "на 1 минуту", "24 часа"], "5087": ["видимое ему спящее", "30 футов", "простые приказы", "получает урон", "самоубийственный приказ", "лаву или яму", "схвачено", "Мудрости Сл 13", "пробуждаясь", "только одно спящее существо", "предыдущей цели оканчивается"], "5088": ["13 (2d8 + 4)", "3 (1d6) урона огнём", "3 (1d6) урона некротической энергией", "убито этой атакой", "удерживает его душу", "уничтожен и не может возродиться", "Возрождение"], "5089": ["Ловкости Сл 16", "14 (4d6) урона огнём", "14 (4d6) урона некротической энергией", "на 5 или больше", "одну степень истощения"], "5093": ["19 (2d8 + 10)", "Силы Сл 26", "на 10 футов"]};
for(const[i,clauses]of Object.entries(semanticClauses))has(Number(i),...clauses);
assert.doesNotMatch(selected(5054).russian,/1 минуту|в конце каждого/);
assert.doesNotMatch(selected(5059).russian,/спасбросок|Сл 14|действием/);
assert.doesNotMatch(selected(5076).russian,/6 раунд|шести раунд/);
assert.doesNotMatch(selected(5081).russian,/до начала следующего хода|два раза подряд|дважды подряд/);
assert.doesNotMatch(selected(5083).russian,/новой целью|исходный бросок/);
const breath=selected(5058);
for(const changed of [{...breath,slug:'custom'},{...breath,russian:breath.russian.replace('44 (8d10)','45 (8d10)')},{...breath,russian:breath.russian.replace('\n\nСлепящее дыхание',' Слепящее дыхание')},{...breath,sourceFormattingRepair:{...breath.sourceFormattingRepair,rawEnglish:breath.sourceFormattingRepair.rawEnglish+' changed'}}]){assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}
for(const i of[5052,5055,5063,5066,5069,5074,5078,5080,5082,5090,5091,5092,5094,5095])assert.equal(review.existingDependencies.filter(x=>x.sourceIndex===i).length,1);
assert.equal(review.newGlossaryConcepts.length,0);const glossary=read('docs/localization/rpg-glossary-ru.json');for(const[english,russian]of[['Thunder','Звук'],['Rejuvenation','Возрождение'],['Yowl','Завывание'],['Ruff Spikes','Шипы воротника']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
