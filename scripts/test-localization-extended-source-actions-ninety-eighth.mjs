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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninety-eighth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 41);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 27);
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
has(3926,'Ловкости Сл 14','14 (4d6) урона звуком','до половины своей скорости','не вызывая провоцированных атак','бонусным действием','действие Скрыться');assert.doesNotMatch(selected(3926).russian,/Засада|действие Скрыть(?![А-Яа-яЁё])/);
has(3927,'Ловкости Сл 18','7 (2d6) дробящего','7 (2d6) рубящего','7 (2d6) урона кислотой','только одно проглоченное','не менее 20 урона','Телосложения Сл 15 в конце этого хода','5 футов','10 футов перемещения');
has(3928,'одну атаку Укусом и две атаки Ударом','три атаки Ударом','Проглатывания');has(3929,'Сл высвобождения 17','не может использовать Укус на другой цели');assert.doesNotMatch(selected(3929).russian,/спасброс|проглатывает/);
has(3931,'7 (1d8+3)','Телосложения Сл 13','недееспособна','до конца своего следующего хода');
has(3932,'одно видимое существо','30 футов','Харизмы Сл 13','Согласное существо может решить провалить','спасброски Ловкости и свой следующий бросок атаки','скорость уменьшена на 10 футов','до конца своего следующего хода');
has(3933,'обе атаки Когтем','Силы Сл 15','9 (2d8)');has(3934,'досягаемость 0 фт.','1 цель','10 (4d4) дробящего','10 (4d4) колющего','10 (4d4) рубящего','5 (2d4) дробящего','5 (2d4) колющего','4 (2d4) рубящего');
has(3935,'куба со стороной 5 футов','немагические','никто не носит и не несёт');has(3936,'три атаки Плетью ледяного ветра');has(3937,'Рукопашная или дальнобойная атака заклинанием','критическое попадание','до конца своего следующего хода');
has(3938,'Силы Сл 15','28 (8d6)','до 15 футов','на 5 или больше','проверке Силы Сл 15','урон огнём');assert.doesNotMatch(selected(3938).russian,/действием освободить/);
has(3939,'Вспарывания живота');has(3940,'Силы Сл 14','по выбору скарабея','оттолкнута на 5 футов');has(3941,'лежащего ничком','Телосложения Сл 15','11 (2d10)','5 (2d4)','недееспособна на 1 минуту','половину урона и не становится недееспособной');has(3942,'10 футов','удаляется','до половины своей скорости');
has(3943,'7 (2d6) урона ядом','Телосложения Сл 16','отравлена до конца своего следующего хода');assert.doesNotMatch(selected(3943).russian,/половину/);
has(3944,'не менее 20 футов','занятом','Ловкости Сл 16','27 (6d8)','При успехе','до 10 футов','Если в пределах этой дистанции нет свободного пространства','падает ничком','труднопроходимой');
has(3945,'60-футовом конусе','Закрытые надкрылья','35 (10d6) урона звуком','Открытые надкрылья','35 (10d6) урона излучением','до конца своего следующего хода');
for(const index of [3932,3945]){const row=selected(index),items=row.russian.split('\n').filter(x=>x.startsWith('- '));assert.equal(items.length,index===3932?3:2);for(const bad of [{...row,slug:'authored-choice'},{...row,sourceFormattingRepair:{...row.sourceFormattingRepair,rawSha256:'0'.repeat(64)}},{...row,russian:row.russian.replace('\n'+items[0],'')},{...row,russian:row.russian.replace(items[0]+'\n'+items[1],items[1]+'\n'+items[0])}]){assert.throws(()=>assertPublishedSourceFormatting(bad));formatNegatives++;}}
has(3946,'Испуг','две атаки Ударом');has(3947,'Мудрости Сл 12','1 минуту','24 часа');has(3948,'последнего живого гуманоида','проверка Проницательности или Внимательности Сл 12','касаются','Испуг','бонусным действием');assert.doesNotMatch(selected(3948).russian,/спасброс/);
has(3949,'Испуг','две атаки Когтем');has(3950,'Мудрости Сл 13','24 часа');has(3951,'60 футов','20 футов','Ловкости Сл 13','21 (6d6)','больше нет головы','пользоваться чувствами','больше не может использовать Огненное дыхание','продолжительного отдыха');has(3952,'со скакуном','1 час','Испуг, Огненное дыхание или Тыквенную голову');
has(3954,'четыре атаки Тяжёлой киркой','две атаки Ручным арбалетом');has(3955,'видит скиталиса','Мудрости Сл 14','ошеломлено на 1 минуту','этого скиталиса','24 часа');assert.equal(selected(3955).russianName,'Ошеломляющая чешуя');assert.doesNotMatch(selected(3955).russian,/глух|оглушён/);
has(3956,'горящего существа','15 футов','Телосложения Сл 15','ослеплена до конца своего следующего хода');has(3957,'Укусом или Огненным лучом');has(3958,'укрытие наполовину','всех атак','более 30 футов','до начала своего следующего хода');
for(const i of [3959,3960]){has(i,'Сл высвобождения 12','не может атаковать Клешнями другую');assert.equal(selected(i).russianName,'Клешня');}
has(3961,'Ловкости Сл 14','9 (2d8)','игнорирует укрытие');assert.equal(selected(3961).russianName,'Священное пламя (заговор; В, С)');has(3962,'согласного живого','8 (1d8 + 4)');assert.equal(selected(3962).russianName,'Лечение ран (1-й уровень; В, С)');
has(3963,'одну атаку Укусом и две атаки Когтем');has(3964,'Телосложения Сл 14','Высшим восстановлением','комплектом целителя','проверке Мудрости (Медицина) Сл 14','на 5 или больше','лишается глаз','21 (6d6)');
has(3965,'Сл высвобождения 13','только одну цель','критическое попадание','Телосложения Сл 13','до конца своего следующего хода');
has(3966,'борцовского поединка','до половины максимума','броски рукопашных атак','очаровывают, пугают или лишают сознания','сопротивлением дробящему урону','1 минуту','не потеряет сознание','бонусным действием');assert.doesNotMatch(selected(3966).russian,/временные хиты|режущему урону/);
has(3969,'Большого или большего размера','51 (4d20 + 9)','Сл высвобождения 22','предмет','скорость цели уменьшается до 0','автоматически попадает','критическое попадание');assert.equal(selected(3969).russianName,'Обвивание');assert.doesNotMatch(selected(3969).russian,/Большого или меньшего|опутана/);has(3970,'Силы Сл 22','до 15 футов','сбита с ног');
assert.deepEqual(review.existingDependencies.filter(x=>[3953,3967,3968].includes(x.sourceIndex)).map(x=>x.sourceIndex),[3953,3967,3968]);assert.ok(!selected(3930));
const glossary=read('docs/localization/rpg-glossary-ru.json');for(const c of [...review.newGlossaryConcepts,...review.existingGlossaryConcepts]){assert.ok(selected(c.sourceIndex).english.toLowerCase().includes(c.englishSurface));assert.ok(selected(c.sourceIndex).russian.toLowerCase().includes(c.russianSurface));assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian));}for(const c of review.newGlossaryConcepts)assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian&&x.definitionBinding?.sourceSha256===selected(c.sourceIndex).sourceSha256));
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
