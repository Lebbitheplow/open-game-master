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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninety-sixth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 44);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 29);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 21);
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
assert.equal(review.existingDependencies.length,14);let formatNegatives=0;
has(3836,'схваченного','Силы Сл 13','18 (4d8)','дышащее существо','на 5 или больше','начинает задыхаться');
has(3837,'не держит существо в захвате','утроенной своей скорости','существу, которое чувствует','5 футов','одну атаку Удушением');assert.equal(selected(3837).russianName,'Натиск перекатом (25 хитов или меньше)');
has(3838,'20 футов','начинающее свой ход','Телосложения Сл 12 от яда','на один час');
has(3839,'15-футовом конусе','Ловкости Сл 14','18 (4d8)','на 1 минуту','действием стереть','Ромовые гремлины','броски атаки');assert.doesNotMatch(selected(3839).russian,/отравлена|отравлено/);
has(3840,'1d4 Ромовых гремлинов','1d4 раунда','устным приказам','1 час','бонусным действием');
has(3841,'может использовать Руническое колдовство','Затем','две атаки Режущими рунами');has(3842,'досягаемость 0 фт.','15 (6d4)','7 (3d4)');
const runes=selected(3843);const items=runes.russian.split('\n').filter(x=>x.startsWith('- '));assert.equal(items.length,6);
has(3843,'Бросьте d6','2d4 Лосей или 1 Мегалоцероса','инициативы 20 следующего раунда','20 футов','Телосложения Сл 16','Эхваз, Райдо','Поспешное отступление и Свобода перемещения','следующую проверку характеристики, бросок атаки или спасбросок','Бросьте d4','исаз (1), каунен (2), совило (3), турисаз (4)','Мудрости Сл 16');
for(const bad of [{...runes,slug:'authored-rune-swarm'},{...runes,sourceFormattingRepair:{...runes.sourceFormattingRepair,sourceDocument:'Authored rune collection'}},{...runes,sourceFormattingRepair:{...runes.sourceFormattingRepair,rawSha256:'0'.repeat(64)}},{...runes,russian:runes.russian.replace('инициативы 20','инициативы 21')},{...runes,russian:runes.russian.replace('\n'+items[3],'')},{...runes,russian:runes.russian.replace(items[0]+'\n'+items[1],items[1]+'\n'+items[0])}]){assert.throws(()=>assertPublishedSourceFormatting(bad));formatNegatives++;}
has(3844,'Сл высвобождения 13','весь воздух','Если у русалки осталось перемещение','начинает задыхаться');assert.doesNotMatch(selected(3844).russian,/колющего урона/);
has(3845,'33 (6d10)','Телосложения Сл 15','Кроме того','пока существо не высвободится','проверки Силы');
has(3846,'Телосложения Сл 16','Столбняком дрейка ржавчины');has(3847,'55 (10d10)','Ловкости Сл 15','затронутые существа должны','Телосложения Сл 15','Столбняком дрейка ржавчины');assert.doesNotMatch(selected(3847).russian,/каждое существо, провалившее спасбросок/);
has(3848,'1d4 дня','После каждого продолжительного отдыха','1d3 Ловкости','парализована на 24 часа','двух продолжительных отдыхов подряд','Малого восстановления','восстанавливает 1d3','Высшее восстановление');assert.doesNotMatch(selected(3848).russian,/Сл 16|Сл 15/);
has(3849,'немагический','чёрного металла','5 футов','куб со стороной 1 фут','Ловкости Сл 11','<br>','постоянный накапливающийся штраф −1','до 10','до +0','Ржавление металла');
has(3851,'Телосложения Сл 15','Столбняк дрейка ржавчины');has(3852,'22 (5d8) рубящего урона и 22 (5d8) урона ядом','каждое существо, провалившее спасбросок','Телосложения Сл 15');assert.doesNotMatch(selected(3852).russian,/55 \(10d10/);
has(3853,'атакует дважды');has(3854,'7 (1d6 + 4)','8 (1d8 + 4)','двумя руками при рукопашной атаке');
has(3855,'Укусом','Когтями или Трезубцем');has(3856,'3 (1d6)','4 (1d8)','Ловкости Сл 11','выбирает сахуагин');
has(3857,'оканчивает свой ход','10 футов','двух других дружественных сахуагинов или акул','15 футов','видит или слышит','Мудрости Сл 11');
has(3858,'Сл высвобождения 18','автоматически попадает','не может совершать атаки Хвостом по другим');has(3859,'14 (2d8 + 5)','16 (2d10 + 5)','7 (2d6) урона огнём');
has(3860,'30 футов','Ловкости Сл 17','28 (8d6)','не загорается','действие на тушение','7 (2d6)','в начале каждого своего хода');
has(3861,'Раскалённое тело','Сл высвобождения 15','автоматически попадает');has(3862,'Раскалённое тело');assert.doesNotMatch(selected(3862).russian,/схваченной|захват/);
has(3863,'одну атаку Трезубцем и одну Хвостом','три атаки Огненным снарядом','заменить одну атаку Трезубцем атакой Хвостом');has(3864,'10 (2d6+3)','12 (2d8+3)','Ловкости Сл 14','выбирает саламандра');has(3865,'Сл высвобождения 14','автоматически попадает');
has(3866,'До начала следующего хода саламандры','любые проверки для высвобождения','Без разрешения саламандры','кроме как успешной проверкой');assert.doesNotMatch(selected(3866).russian,/спасброс/);
has(3867,'5 (1d10)','Телосложения Сл 15','Земноводный, Подводное дыхание или Водяная форма','с помехой','на 5 или больше');
has(3868,'27 (5d8 + 5)','Телосложения Сл 17','одну степень истощения');has(3869,'две атаки Скимитаром','Иссушающим когтем');has(3870,'6 (1d4 + 4)','14 (4d6)','Земноводный, Подводное дыхание или Водяная форма','на 5 или больше');
has(3871,'снаряжением','видимое свободное пространство','120 футов');has(3872,'1d4 Гноллов','исчадиями','сопротивлениями урону и иммунитетами','25 процентов','1d4 раунда','телепатическим приказам','1 час','бонусным действием');
has(3873,'обе атаки попадают по одному','Телосложения Сл 17');
has(3874,'11 (2d6 + 4) урона огнём','9 (2d8) урона излучением','Силы Сл 16','10 футов');assert.doesNotMatch(selected(3874).russian,/дробящего/);
has(3875,'Телосложения Сл 16','ошеломлена до конца своего следующего хода','Максимум хитов существа уменьшается','полученного урона излучением','короткого или продолжительного отдыха');
has(3876,'две атаки Когтем');has(3877,'Телосложения Сл 12','одну степень истощения');
has(3878,'30-футовой линии или 15-футовом конусе','14 (4d6)','7 (2d6)','на 1 минуту','Телосложения Сл 14','сильно заслонена до конца следующего хода песчаной карги');
has(3879,'плащевик имеет преимущество','прикрепляется к её голове','ослеплена и задыхается','автоматически попадает','с округлением вниз','другую половину','только одно существо');has(3880,'3 (1d6) урона ядом','Телосложения Сл 13','до конца следующего хода плащевика');
assert.deepEqual(review.existingDependencies.filter(x=>x.sourceIndex===3850).map(x=>x.sourceIndex),[3850]);
const glossary=read('docs/localization/rpg-glossary-ru.json');assert.equal(review.newGlossaryConcepts.length,6);assert.equal(review.existingGlossaryConcepts.length,5);
for(const c of [...review.newGlossaryConcepts,...review.existingGlossaryConcepts]){assert.ok(selected(c.sourceIndex).english.toLowerCase().includes(c.englishSurface));assert.ok(selected(c.sourceIndex).russian.toLowerCase().includes(c.russianSurface));assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian));}for(const c of review.newGlossaryConcepts)assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian&&x.definitionBinding?.sourceSha256===selected(c.sourceIndex).sourceSha256));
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
