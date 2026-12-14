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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-third-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 36);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 26);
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
assert.equal(review.existingDependencies.length,21);const formatNegatives=0;
has(4151,'две атаки Посохом небесного паруса');has(4152,'7 (1d6 + 4)','в полёте','Ловкости Сл 14','21 (6d6) урона электричеством');has(4153,'урон от падения','уменьшить этот урон вдвое');
has(4154,'30-футовом конусе','Ловкости Сл 16','13 (3d8) дробящего урона и 13 (3d8) урона холодом','на 15 футов','сбито с ног','половину');has(4155,'в пределы 5 футов','до своей скорости','не провоцируя атак');
has(4156,'две атаки Когтем или одну атаку Когтем и одно Облизывание');has(4157,'15 фт.','9 (1d8+5)','Силы Сл 13','до 10 футов');has(4158,'30-футовым конусом','Телосложения Сл 13','10 (3d6)','отравлено на 1 минуту','5 футов или больше','Ловкости Сл 13','сбито с ног','союзника','в конце каждого своего хода');assert.doesNotMatch(selected(4158).russian,/за каждые 5/);
has(4160,'30-футовым конусом','54 (12d8) урона электричеством','теряют 1d4 Ловкости','Костной ломоты','Телосложения Сл 18','уменьшает потерю Ловкости вдвое','предотвращает Костную ломоту');assert.doesNotMatch(selected(4160).russian,/половину[^.!?]*урона|урон[^.!?]*вдвое|ошеломлен|ошеломлён/);
has(4161,'три атаки Ударом или четыре атаки Молнией','две атаки Ударом','по одному существу','Телосложения Сл 18','на 1 минуту','4 (1d8)','за каждые 5 футов','в конце каждого своего хода');has(4162,'60-футовым конусом','Телосложения Сл 18','54 (12d8)','половину этого урона','на 5 или больше','ошеломлено на 1 минуту','в конце каждого своего хода');assert.doesNotMatch(selected(4162).russian,/теряют|потерю Ловкости|Костн/);
has(4163,'досягаемость 0 фт.','28 (8d6)','14 (4d6)','Телосложения Сл 13','не может восстанавливать хиты','в конце своих ходов','Высшее восстановление');assert.doesNotMatch(selected(4163).russian,/1 минут|24 час/);
has(4164,'с центром на големе','10 футов за каждый уровень','кроме голема','7 (2d6) урона электричеством за каждый уровень','Ловкости Сл 18','ослеплены до конца следующего хода голема');assert.doesNotMatch(selected(4164).russian,/силовым полем|недееспособ/);
has(4165,'две атаки Ударом','заменить одну','Высвобождения заклинания');has(4166,'в точке, видимой голему','60 футов','кроме самого смарагдового голема','5 футов от этой точки за каждый уровень','Ловкости Сл 18','10 (3d6) урона силовым полем за каждый уровень','недееспособно до конца своего следующего хода','только в заряженном состоянии','Магический сосуд');assert.doesNotMatch(selected(4166).russian,/ослеплен|ослеплён|урона электричеством/);
has(4171,'30-футовым конусом','Ловкости Сл 14','10 (3d6)','сбито с ног');
for(const[i,dc,damage]of [[4172,12,'4 (1d8)'],[4175,14,'9 (2d8)']]){has(i,'схваченное змеёй',`в броске Силы Сл ${dc}`,'в источнике не уточнено, проверка это или спасбросок',damage,'начинает задыхаться','пока захват не окончится');assert.doesNotMatch(selected(i).russian,/преуспеть в спасброске|преуспеть в проверке/);}
has(4173,'видимое змее существо атакует','до 5 футов','за пределы досягаемости атаки, атака промахивается');assert.doesNotMatch(selected(4173).russian,/провоцир|попадает/);has(4174,'одну атаку Укусом и одну атаку Сдавливанием или две атаки Укусом');
for(const[i,dc]of [[4176,11],[4177,10]]){has(i,'видимое змее существо','5 футов','попадает по ней рукопашной атакой',`Телосложения Сл ${dc}`,'до конца своего следующего хода');assert.doesNotMatch(selected(i).russian,/урона|к попаданию/);}
has(4178,'досягаемость 0 фт.','10 (4d4)','5 (2d4)','Телосложения Сл 14','18 (4d8)','половину этого урона');
has(4179,'одну атаку Слизистыми щупальцами и три атаки Когтями','две атаки Когтями','по одному существу','Силы Сл 18','11 (2d10)','сбита с ног');has(4180,'20 (3d8+7)','Сл высвобождения 18','опутана','18 (4d8)','в начале каждого своего хода','другой цели');has(4181,'60-футовым конусом','Телосложения Сл 18','49 (14d6) урона звуком','ошеломлено на 1 минуту','половину урона','в конце каждого своего хода');
has(4183,'5-го уровня или ниже','нацеленного только на него','на 5 или больше','отражается обратно','уровень ячейки','Сл спасброска','бонус атаки','базовую характеристику');assert.doesNotMatch(selected(4183).russian,/4-го уровня/);
has(4184,'три атаки Когтем или две атаки Когтем и одну атаку Воровским укусом');has(4185,'10 (2d4+5)','Вместо нанесения урона','не более 10 фунтов','не является оружием','не обёрнут вокруг цели','не прикреплён к ней прочно','шляпу или поясной кошель','но не рубашку или доспех','длинной шее-руке','должна отрыгнуть его','действие не требуется','ещё один Воровской укус');
has(4186,'радиусом 15 футов','Телосложения Сл 13','21 (6d6)','опутана льдом на 1 минуту','проверку Силы Сл 13','КД 10; хиты 5','уязвимость к урону огнём и дробящему урону','иммунитет к рубящему урону, урону холодом, ядом и психическому урону');assert.doesNotMatch(selected(4186).russian,/действием.*проверку/);
has(4187,'носимое и переносимое снаряжение','примерно того же размера','гуманоидной формы','бонусным действием или погибает','физической проверки','действием зрительно изучить','проверке Интеллекта (Расследование) Сл 20');
has(4188,'14 (3d6 + 4)','14 (4d6)','Среднего или меньшего','Ловкости Сл 15','ослеплено и опутано','полное укрытие','в начале каждого хода снежного ужаса','только одно существо','15 или больше урона','за один ход','Телосложения Сл 16 в конце этого хода','10 футов','потратив 10 футов перемещения','ничком');
has(4189,'В оригинале область действия обозначена как «вне 30 футов','формулировка неоднозначна','Телосложения Сл 18','42 (12d6)','одну степень истощения','иммунитетом к урону холодом не получает истощения','на 5 или больше','окаменевает во льду на 1 минуту','в конце каждого своего хода','получившее урон огнём','с преимуществом');assert.ok(selected(4189).english.includes('without 30 feet'));assert.doesNotMatch(selected(4189).russian,/Сл 17|лёд тает|автоматически оканчивается/);
has(4192,'три атаки Травяным кнутом');has(4193,'12 (2d6+5)','Силы Сл 15','до 10 футов');has(4194,'20 футов','на земле','60 футов','1 минуты','впервые за ход','начинающее там свой ход','спасброске Силы Сл 15','в том числе опутанное','действием','проверке Силы Сл 15');assert.doesNotMatch(selected(4194).russian,/концентраци|труднопроходим/);
assert.deepEqual(review.existingDependencies.filter(x=>[4159,4167,4168,4169,4170,4182,4190,4191,4195].includes(x.sourceIndex)).map(x=>x.sourceIndex),[4159,4167,4168,4169,4170,4182,4190,4191,4195]);assert.ok(review.existingDependencies.find(x=>x.sourceIndex===4159).russian.includes('Скрыться'));
const glossary=read('docs/localization/rpg-glossary-ru.json');for(const[english,russian]of[['Bone Wrack','Костная ломота'],['Magic Vessel','Магический сосуд'],['Hypnotic Pattern','Гипнотический узор']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
