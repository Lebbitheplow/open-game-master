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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixty-first-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 41);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 26);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 20);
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
assert.equal(review.existingDependencies.length,13);let formatNegatives=0;
has(2411,'кость экспертности (1d4)','к броскам атаки и спасброскам','не может выбрать целью себя');assert.doesNotMatch(selected(2411).russian,/Вдохновение барда|с преимуществом/);
has(2412,'Телосложения Сл 12','на 5 или больше','5 (1d10) минут','лишена сознания, пока отравлена');assert.doesNotMatch(selected(2412).russian,/повторять/);
has(2414,'18 (4d8) урона ядом','Телосложения Сл 14','в конце каждого своего хода');
has(2416,'9 (1d10 + 4) некротического','Мудрости Сл 13','14 (4d6) урона психической энергией','виновник преступления','с помехой');
has(2417,'Харизмы Сл 15','дальше 5 футов','самому прямому пути','перед входом','в конце каждого своего хода','урон от худенского коня','только одну цель');assert.doesNotMatch(selected(2417).russian,/любого урона/);
has(2419,'22 (4d8 + 4) рубящего','по цели, схваченной хораком','Ловкости Сл 16','дальнобойных атак','Регенерация','Внедрение яйца');assert.doesNotMatch(selected(2419).russian,/критическом/);
has(2420,'обе атаки','Среднего или меньшего размера','за один ход','Сл высвобождения 14');
has(2421,'у которой уже 0 хитов','2 недели','1d2 Телосложения каждые 24 часа','первой недели','недееспособна и ослеплена','1d10 дробящего, 1d10 колющего и 1d10 рубящего','Малое восстановление');assert.doesNotMatch(selected(2421).russian,/максимум хитов/);
has(2422,'22 (4d8 + 4) колющего','При критическом попадании','один глаз','половины глаз или меньшего','более половины глаз');assert.doesNotMatch(selected(2422).russian,/Сл 16|схвачен/);
has(2424,'50 (10d6 + 15)','половина этого урона','окровавлен');
has(2425,'до трёх атак','не более одной по каждой цели');
has(2426,'короткий или продолжительный отдых','броски атаки, проверки Силы и спасброски Силы','1d4 часа','нельзя вернуть к жизни','пока новая тень не уничтожена');
has(2428,'пикой и копытами');assert.ok(review.sourceIssues.some(x=>x.sourceIndex===2428));
has(2429,'10 (2d6 + 3)','30 футов к цели');assert.doesNotMatch(selected(2429).russian,/прямой/);
has(2430,'Если эта атака причиняет урон','не провоцирует атаки цели','до конца текущего хода');
has(2431,'с преимуществом','коротким луком');
has(2433,'не являющееся Конструктом или Нежитью','в начале каждого своего хода','10 (3d6)','увеличивается на 10 (3d6)','проверке Мудрости (Медицина) Сл 12','магическое исцеление');
has(2434,'20 (5d6 + 3)','никто не носит и не несёт');
has(2435,'Силы Сл 17','половину урона и не сбивается с ног');
has(2436,'с ног или с седла','с преимуществом проверку или спасбросок');
has(2437,'Силы Сл 13','падает ничком');
has(2438,'попадает рукопашной атакой','5 футов');assert.doesNotMatch(selected(2438).russian,/пытается|дальнобойной/);
has(2439,'44 (8d10)','Ловкости Сл 13');has(2442,'27 (6d8)','Ловкости Сл 14');
has(2440,'одну атаку языком вместо двух атак когтями');
for(const i of [2441,2445]){has(i,'Уход в иной мир','только на себя','несогласное существо');}
has(2443,'До или после телепортации','одну атаку укусом','60 футов');
has(2446,'35 (10d6)','Силы Сл 19');has(2451,'63 (18d6)','Силы Сл 19','до 15 футов');
has(2449,'три атаки «Шквальный выброс»','две атаки кулаками попадают по одному существу','Телосложения Сл 19');
has(2454,'не являющийся уроном ядом или психической энергией','Этот урон не вызывает дальнейших взрывов','Снятие проклятия');
has(2455,'24 (7d6) урона звуком','ошеломлённым до конца своего следующего хода','проклятое укусом уэкамбры','с помехой');
has(2456,'«Проклятие удачи», затем','две атаки укусом','три атаки нефритовым кинжалом');assert.doesNotMatch(selected(2456).russian,/меч/);
has(2457,'знающее о её присутствии','Мудрости Сл 16','броски атаки и спасброски','следующие 24 часа','до трёх согласных существ','с преимуществом');
has(2458,'не являющееся Конструктом или Нежитью','28 (8d6)','наибольшему урону','одному существу');assert.doesNotMatch(selected(2458).russian,/сумм/);
for(const row of review.entries)assert.doesNotMatch(row.russian,/[А-Яа-яЁё][A-Za-z]|[A-Za-z][А-Яа-яЁё]/);
for(const index of [2419,2422]){has(index,'Мудрости (Внимательность)');assert.doesNotMatch(selected(index).russian,/Восприятие/);}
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
