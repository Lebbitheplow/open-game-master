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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fortieth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 32);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 27);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 18);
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
assert.equal(review.existingDependencies.length,11);
for(const i of [1679,1680,1681,1682,1683,1684])assert.ok(!selected(i),'Previously approved complete definitions are retained');
has(1672,'Харизмы Сл 13','очарованной','на 1 минуту','В начале каждого хода очарованной цели','горизонтальной плоскости','действие до перемещения','явно смертельную опасность','вызывать провоцированные атаки','в конце каждого своего хода');assert.doesNotMatch(selected(1672).russian,/атак[а-яё]* по возможности|обязан.*Рывок/);
has(1673,'видит в пределах 30','попадает по нему атакой','7 (2d6) урона психической энергией');assert.doesNotMatch(selected(1673).russian,/ячейк|рукопашной атакой|некротической энергией/);
has(1674,'Императорская гиена','не являющееся Нежитью или Конструктом','ниже Сл на 5 или больше','одну степень истощения','короткий или продолжительный отдых');
has(1675,'Большого или меньшего размера','опутанной','находящийся рядом союзник','проверку Силы Сл 14','15 хитов и КД 12');assert.doesNotMatch(selected(1675).russian,/схвачена|10 хитов|иммунитет/);
has(1676,'схвачена','цель опутана','10 хитов','уязвимость к урону излучением','некротической энергией, ядом и психической энергией');
has(1677,'существо в пространстве плаща','половину урона от атаки','вторую половину');assert.doesNotMatch(selected(1677).russian,/сопротивление/);
has(1678,'Силы Сл 15','до 10 футов и сбивается с ног');
has(1685,'может видеть или слышать','каждый раунд смотреть','не находящихся между ней','одного из союзников','следующий спасбросок','ни видеть, ни слышать','преуспевает в спасброске или эффект на нём оканчивается','24 часа');assert.doesNotMatch(selected(1685).russian,/ошеломлённой/);
has(1686,'Харизмы Сл 15','немедленно прекращает атаку','До начала своего следующего хода атакующий не может вновь атаковать');
has(1687,'которое её слышит','Харизмы Сл 15','Мудрости и Харизмы против заклинаний чародейки');assert.doesNotMatch(selected(1687).russian,/в конце каждого|получает урон/);
has(1690,'две атаки посохом искажения времени','если оно присутствует','только «Сдвиг в будущее»');
has(1691,'полное количество его хитов','сразу после','исходного скитальца','из настоящего видит','При успехе ничего не происходит','1 — испуган','2 — недееспособен','3 — парализован','4 — без сознания','5 или 6','проверки характеристик','1d4 раунда');assert.doesNotMatch(selected(1691).russian,/КД 13; 30 хитов/);
has(1692,'вместо нанесения дробящего урона','через 1d4 раунда','в конце хода воплощения из настоящего','в направлении по своему выбору','но не воплощение из будущего','После второго использования','только цель сдвига','не вызывает спасбросок у воплощения из настоящего');
has(1693,'от своего воплощения из будущего','При успехе цель получает половину урона и не переносится','В конце следующего хода скитальца','ближайших незанятых пространствах','до конца своего следующего хода');assert.doesNotMatch(selected(1693).russian,/1d4|вторая попытка|после второго/);
has(1694,'в ход скитальца','одну атаку','действие «Помощь»','КД 13; 30 хитов','бонусным действием','продолжительный отдых','ошеломлённым до конца своего следующего хода');assert.doesNotMatch(selected(1694).russian,/полное количество.*хитов|сразу после/);
has(1695,'обе попадают по одному существу','Телосложения Сл 18','овражной лёгочной лихорадкой');
has(1696,'не являющееся Конструктом или Нежитью','22 (5d8) урона огнём и 22 (5d8) урона некротической энергией','никто не носит и не несёт');
has(1697,'которое может его видеть','ошеломлённой','до конца своего следующего хода');has(1698,'одну атаку «Бодание»');
has(1700,'обе атаки «Удар шипами»','по одному существу','Сл высвобождения 13','одну цель одновременно');
has(1701,'эрина-защитник','дружественное существо','защитник должен видеть атакующего','держать рукопашное оружие');
has(1702,'одну атаку «Укус» и одну атаку «Когти» либо две атаки «Плевок ядом»');
has(1703,'спасброске Ловкости Сл 13','проверку Силы Сл 13','КД 10; 5 хитов','уязвимость к урону огнём','дробящему урону, урону ядом и психической энергией');
has(1704,'урона звуком','недееспособным до конца своего следующего хода','половину урона и не становится недееспособным');assert.doesNotMatch(selected(1704).russian,/ошеломлённым/);
has(1706,'Силы Сл 15','недееспособной','правая голова');has(1707,'Телосложения Сл 15','отравленной на 1 минуту','в конце каждого своего хода','левая голова');
has(1708,'свою следующую атаку','преимущество','с помехой','какая голова управляет');
has(1709,'радиусом 10 футов','1 минуту','перемещается вместе с кустом','сильно заслонённой');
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
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,existingDependencies:review.existingDependencies.length,sourceSpecificRulesPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
