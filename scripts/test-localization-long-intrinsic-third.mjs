import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { parseRulesBlocks } = await import("../src/lib/help/rules-text.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const review = read("docs/localization/upgrades/v0.44.1/long-intrinsic-third-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 69);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 63);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 55);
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
  assert.deepEqual(parseRulesBlocks(row.russian).map(block=>block.kind),parseRulesBlocks(row.english).map(block=>block.kind));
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
    actual.source = { name: entry.name, document: entry.document };
    assert.equal(printedBlockDisplay(actual, "ru")[field[1]][Number(field[2])].desc, row.russian);
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
const selected=index=>review.entries.find(row=>row.sourceIndex===index);
const has=(index,pattern)=>assert.match(selected(index).russian,pattern,`${index}: source mechanic`);
has(125,/Первый раз за ход.*5 \(1d10\).*предмет.*никто не носит и не несёт.*5 \(1d10\)/);
has(126,/11 \(2d10\) периодического урона огнём.*если ещё не.*действие или бонусное действие/);
has(127,/начинающее свой ход.*5 футов.*Телосложения со Сл 14.*до начала своего следующего хода/);
has(129,/начинает свой ход.*15 футов.*хотя бы от двух.*Ловкости со Сл 14.*5 \(2d4\).*помехой.*трёх или более/);
has(130,/только на себя и только увеличение.*Невидимость.*по одному разу за продолжительный отдых.*без материальных.*Интеллект/);
has(131,/Глухоту\/слепоту.*только слепота.*Маскировку и Необнаружимость.*продолжительный отдых.*Интеллект/);
has(132,/15 или больше.*одной атаки.*до конца своего следующего хода.*все броски атаки.*\+4.*всем броскам урона.*бонусным действием/);
has(133,/входит.*или начинает.*Телосложения со Сл 15.*13 \(2d12\).*до начала.*При успехе.*половину.*не становится отравленным/);
has(135,/иммунитет к психическим эффектам.*Исполнение желаний.*4 пункта Мудрости.*6 пунктов Харизмы/);
assert.doesNotMatch(selected(135).russian,/иммунитет к урону/);
has(136,/1 пункт урона Телосложению.*каждый час.*Телосложение достигает 0.*1\/день.*укрытии от солнца/);
has(138,/оба находятся на одном плане/);
has(140,/даже если.*на разных планах/);
has(143,/Бонусным действием.*Крошечный или Маленький.*не может использовать действие За один укус.*с преимуществом.*крупнее себя.*досрочно.*бонусным действием/);
has(144,/Скрытность джинна равна 21.*не может.*атаковать.*Крошечного размера или больше/);
has(172,/Скрытность ифрита равна 16.*не может.*атаковать.*Крошечного размера или больше/);
has(145,/не при протискивании или расчёте КД.*магических.*Порыв ветра или Отталкивающий заряд/);
has(146,/только если.*явно разрешил.*Невидимость.*не вернут.*теряет все магические свойства/);
has(147,/продолжительный отдых.*2,500 квадратных футов.*Стражи.*только два эффекта/);
has(148,/проверкой Мудрости \(Проницательность\) со Сл 20/);
assert.doesNotMatch(selected(148).russian,/спасброс/);
has(152,/1 минуту.*10 рубящего урона.*Среднего размера или меньше 1 кварту.*только если.*добровольно/);
has(154,/не может дышать или.*вне болотистой.*теряет скорость полёта.*пока.*не перезарядится/);
for(const i of [155,156]){has(i,/союзники.*преимуществом.*изгнания нежити.*Другие существа.*помехой/);assert.doesNotMatch(selected(i).russian.split('Другие существа')[1],/изгнания нежити/)}
has(158,/начинающее свой ход схваченным.*Харизмы со Сл 14.*временные хиты.*равном нанесённому/);
has(159,/40 футов или меньше.*7 \(2d6\).*хотя бы 20 футов.*сбивается с ног/);
has(161,/живое дерево.*живого дерева/);
for(const i of [164,165]){has(i,/мёртвое дерево.*мёртвого дерева/);assert.doesNotMatch(selected(i).russian,/живое дерево/)}
for(const i of [162,163])has(i,/Сл высвобождения 15.*Проверки характеристик.*помехой.*только на выбранных им существ/);
has(167,/входит.*а также.*выходит.*одну дополнительную реакцию.*только для провоцированных атак/);
has(168,/урон огнём.*10 футов.*следующего хода.*немедленно повторно бросить инициативу.*в последующих раундах/);
has(169,/серебра, железа.*иммунитета или сопротивления.*Поиск существа/);
has(170,/преимуществом все броски рукопашных атак оружием.*но броски атаки по нему тоже.*до начала его следующего хода/);
has(176,/через 1d12 месяцев.*все хиты.*в пределах земли.*Только.*Исполнение желаний/);
has(177,/100 квадратных миль.*теряет действие.*24 часа.*центр.*независимо от расстояния/);
has(179,/раунде внезапности.*врасплох, пока.*действие.*\+3 к проверкам инициативы/);
assert.ok(selected(179).sourceCaveats.some(text=>text.includes('not presented as the standard2014combat procedure')));
has(182,/начале.*одно дружественное существо.*30 футов.*первому броску атаки.*до начала следующего хода главы культа/);
has(183,/не получает урона при успехе.*половину урона при провале.*средний доспех.*полный бонус Ловкости/);
has(186,/Ловкости \(Скрытность\).*Мудрости \(Внимательность\).*«оглохший».*«ошеломлённый»/);
assert.doesNotMatch(selected(186).russian,/спасброс/);
has(541,/Крошечная цель.*Ловкости со Сл 15.*хиты уменьшаются до 0.*стабилизирована.*1 минуту.*умирает.*ниже Среднего.*значению до проглатывания.*5 футов/);
has(542,/30-футовым.*Телосложения со Сл 15.*27 \(5d8\).*Если дрейк летит.*Газовое парение.*урон от падения.*отравленным на 1 минуту.*конце каждого своего хода/);
has(543,/2d6 мефитов или 1 элементаля.*опасности 5 или ниже.*начале следующего хода.*100,000 квадратных футов.*не может создать водного элементаля, если/);
has(544,/Интеллектом 6 или выше.*Харизмы со Сл 13.*не замечает попытки независимо от результата/);
for(const ref of review.sourceReferences){
 const from=selected(ref.fromSourceIndex);
 assert.ok(from.russian.includes(ref.russianSurface));
 if(ref.existing){
  const record=registry[from.registryKey];
  assert.ok(Object.entries(record.abilities).some(([key,value])=>key.split('\0')[0]===ref.toTitle&&value.name===ref.russianTitle));
  if(getEntryDetail){
   const actual=getEntryDetail('monsters',ref.toSlug);
   assert.equal(record.sourceName,actual.name);
   assert.equal(record.sourceDocument,actual.document);
   const block=printedBlockOf(actual.data,actual.data.actions??[],actual.data.special_abilities??[],actual.data.bonus_actions??[]);
   const target=block.actions.find(row=>row.name===ref.toTitle);
   assert.ok(target);
   assert.equal(record.abilities[target.name+'\0'+target.desc].name,ref.russianTitle);
  }
 }
 else {const target=selected(ref.toSourceIndex);assert.equal(target.registryKey,from.registryKey);assert.ok(from.english.includes(target.ability.replace(/ \([^)]*\)$/,'')))}
}
const venom=selected(128),restoration=venom.sourceTextRestoration;
assert.equal(venom.sourceSha256,'8259f32aadfde7783f3dd71e7f6400c7fc117c4b410fdd9f5cd34ffdd8ba4104');
assert.ok(venom.english.startsWith('iIEvery 24 hrs'));
assert.equal(restoration.kind,'same-publication-missing-opening-clauses');
assert.equal(restoration.sourceUrl,'https://www.5esrd.com/database/creature/death-worm-3/');
assert.equal(restoration.publication,'Tome of Beasts 3');
assert.equal(hash(restoration.completeEnglish),restoration.completeEnglishSha256);
assert.ok(restoration.completeEnglish.startsWith(restoration.missingOpening+' Every 24 hours'));
assert.match(restoration.completeEnglish,/disadvantage on Wisdom saving throws and suffers strange dreams/);
assert.deepEqual(ruleQuantities(restoration.completeEnglish),ruleQuantities(venom.russian));
has(128,/спасброски Мудрости с помехой.*странные сны.*Каждые 24 часа.*повторять спасбросок.*максимум хитов уменьшается на 2 \(1d4\).*яд нейтрализуется.*максимум хитов до 0/);
if(getEntryDetail)for(const[field,value]of Object.entries(restoration.identity))assert.equal(getEntryDetail('monsters',venom.slug).data[field],value);
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:69,creatures:55,publications:7,liveFields,fullDependencies:4,sameOwnerReferences:6,sourceOpeningRestored:1,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
