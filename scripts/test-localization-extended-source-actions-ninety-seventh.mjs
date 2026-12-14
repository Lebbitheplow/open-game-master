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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninety-seventh-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 41);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 24);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 18);
assert.equal(new Set(review.entries.map(row => row.document)).size, 4);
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
assert.equal(review.existingDependencies.length,17);const formatNegatives=0;
has(3881,'не является аберрацией','60 футов','Мудрости Сл 13','до конца следующего хода плащевика','Преуспев в этом спасброске','24 часа');assert.doesNotMatch(selected(3881).russian,/после окончания эффекта/);
has(3882,'Атаки по нему совершаются с помехой','1 минуту','яркого света','успешно хватает');has(3883,'попадает по плащевику или промахивается','Хвостом');has(3884,'получает урон','Стон');
has(3885,'обе атаки','Среднего или меньшего','Сл высвобождения 14');has(3886,'но больше не схвачена','Телосложения Сл 15','14 (3d6 + 4) дробящего','начале каждого хода песчаного силуэта','только одно существо');
has(3887,'радиусом 60 футов','закрыть глаза','до начала своего следующего хода','Мудрости Сл 15','испугано на 1 минуту');assert.doesNotMatch(selected(3887).russian,/концентрац|бонусным действием|3 \(1d6/);
has(3888,'две атаки Пронзающей лапой','одну атаку Укусом');has(3889,'11 (1d12 + 5)','кости урона трижды вместо двух раз','второе попадание наносит дополнительно 11 (1d12 + 5)');has(3890,'16 (2d10 + 5)','13 (3d8)','половина урона ядом','Телосложения Сл 13');
has(3891,'реакцией','две атаки Пронзающей лапой','захваченной врасплох','состязание Силы','5 футов','При ничьей','Сл высвобождения 15','30 футов','вместо этого оно становится опутанным','проверке Силы (Атлетика) Сл 15');
has(3895,'скорость уменьшается вдвое на 1 минуту','скорость цели уже уменьшена вдвое','парализована на 1 минуту','конце каждого своего хода');has(3896,'21 (6d6)','Телосложения Сл 15','на 5 или больше','одну степень истощения');
has(3897,'три атаки Когтем','две атаки Когтем попадают по одному','Телосложения Сл 14','больше двух степеней истощения');has(3898,'примерно того же размера','гуманоидного телосложения','бонусным действием или погибает');
has(3899,'30-футовом конусе','14 (4d6)','9 (2d8)','Телосложения Сл 14','до начала следующего хода песчаной карги');assert.doesNotMatch(selected(3899).russian,/15-футовом|7 \(2d6\)|до конца следующего хода песчаной карги/);
has(3900,'Когтем','Песка сновидца');has(3901,'7 (2d6) урона психической энергией','не пробуждает бессознательное','не ниже половины','критическое попадание','Проклятие сомкнутых век','Снятие проклятия');
has(3902,'не более трёх видимых бессознательных','Харизмы Сл 15','35 (10d6)','просыпается и испугана','10 (3d6)','остаться без сознания или проснуться');has(3903,'Телосложения Сл 15','на 10 минут','получает урон','другое существо действием будит');
has(3904,'Сл высвобождения 15','Поглощение');has(3905,'10 (3d6) урона некротической энергией','начале каждого хода песчаного силуэта');assert.doesNotMatch(selected(3905).russian,/больше не схвачена|дробящего/);
has(3906,'радиусом 10 футов и высотой 30 футов','1 минуты','бонусным действием','концентрация','слабо заслонена','впервые за ход','Мудрости Сл 15','3 (1d6)','Поглощённое существо автоматически преуспевает');
has(3907,'одну атаку Укусом и две атаки Пронзающей лапой');has(3908,'12 (2d6 + 5)','Силы Сл 16','Сл высвобождения 16','7 (2d6)','в начале каждого своего хода','ту же Пронзающую лапу','четыре Пронзающие лапы');assert.doesNotMatch(selected(3908).russian,/кости урона трижды/);
has(3909,'одну атаку Пронзающей лапой','обнаруживая себя','с помехой спасбросок');assert.doesNotMatch(selected(3909).russian,/состязание Силы|захваченной врасплох|две атаки/);
has(3910,'Укусом','Жалом','Рогами');has(3911,'выставленными спинными шипами','Ловкости Сл 15','только одно существо','проверке Силы Сл 15');
has(3912,'обе атаки','Сл высвобождения 12','Вселение бонусным действием');has(3913,'спящего, беспомощного или схваченного живого','Подчинение чудовища','Мудрости Сл 12','слепое зрение на 90 футов','1 урона в час','не влияет на демона','до 0','в течение одного часа');assert.doesNotMatch(selected(3913).russian,/Телосложения Сл 12|максимум.*хитов|урона кислотой/);
has(3914,'Броском сгустка сока','обе атаки Ударом','Сл высвобождения 12');has(3915,'12 (3d6 + 2)','скорость цели уменьшается на 10 футов до конца её следующего хода');
has(3917,'15-футовом конусе','Интеллекта Сл 12','22 (4d10)');has(3918,'Каждый раз','оттолкнуло на 5 футов назад или вбок','отказавшееся от этого','10 (3d6)','21 (6d6)','проверке Силы Сл 15','существо, предпринимающее попытку, получает 10 (3d6)');
has(3919,'использует Ужасающее присутствие','затем Разлагающий взгляд','две атаки Ударом');has(3920,'Если цель видит саркофаговую слизь','14 (4d6)','до 0','в течение 24 часов','Высшего восстановления');assert.doesNotMatch(selected(3920).russian,/половину/);
has(3921,'может использовать Ужасающее присутствие','заменить одну атаку Ударом');has(3922,'18 (4d8)','половину','Максимум хитов цели уменьшается','Гуманоид','через 24 часа','вернут к жизни или не уничтожат его тело');assert.doesNotMatch(selected(3922).russian,/Если цель видит|Высшего восстановления/);
has(3923,'30-футовом конусе','Ловкости Сл 15','21 (6d6)');has(3924,'Клешнёй','Жалом','Когтями');has(3925,'Сл высвобождения 14','две клешни','только одну цель');assert.equal(selected(3925).russianName,'Клешня');
assert.deepEqual(review.existingDependencies.filter(x=>[3892,3893,3894].includes(x.sourceIndex)).map(x=>x.sourceIndex),[3892,3893,3894]);assert.ok(!selected(3916),'Truncated possession must wait for whole-source recovery');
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
