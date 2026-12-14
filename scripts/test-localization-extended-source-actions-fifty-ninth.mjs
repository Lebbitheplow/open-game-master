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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifty-ninth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 32);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 29);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 12);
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
assert.equal(review.existingDependencies.length,7);let formatNegatives=0;
has(2335,'Речь Пустоты','Мудрости Сл 17','27 (6d8)');
has(2340,'Большого или меньшего размера','Сл высвобождения 17','в начале каждого своего хода','против другой цели');
has(2341,'Каждое существо с кровью','45 (10d8)','временные хиты','наибольшему значению','одному существу','на 5 или больше','один уровень истощения');assert.doesNotMatch(selected(2341).russian,/сумм/);
has(2342,'не является Конструктом или Нежитью','равное её модификатору Телосложения','13 (3d8)','один уровень истощения','автоматически преуспевает');assert.doesNotMatch(selected(2342).russian,/минимум|не менее|сопротивление/);
has(2344,'Рукопашная атака заклинанием','досягаемость 0 фт.','одно существо в пространстве глашатая','Телосложения Сл 15','до конца своего следующего хода');assert.doesNotMatch(selected(2344).russian,/все существа|до начала/);
has(2345,'в пределах 15 футов','может его видеть','Телосложения Сл 15','27 (6d8)','ослеплённым на 1 минуту','половину урона','на 5 или больше','также парализовано','до конца своего следующего хода');assert.doesNotMatch(selected(2345).russian,/испуган/);
has(2346,'Большую тень','истинный облик Исчадия','игровые параметры одинаковы','снаряжение','При смерти');assert.doesNotMatch(selected(2346).russian,/Нежить/);
has(2351,'Мудрости Сл 17','очарована на 1 минуту','должна защищать иерофанта','Цель-Нежить','на 24 часа','только раз в 24 часа');
has(2355,'4 (1d8)','на 10 футов до начала следующего хода вельможи');
has(2356,'потратить ячейку заклинания','7 (2d6) урона излучением','3 (1d6)','уровень потраченной ячейки выше 1-го');assert.doesNotMatch(selected(2356).russian,/КД|d8/);
has(2357,'13 (3d8)','Ловкости Сл 15','при провале','игнорирует укрытие');assert.doesNotMatch(selected(2357).russian,/половину/);
has(2358,'Один Гуманоид','Мудрости Сл 15','парализована на 1 минуту','в конце каждого своего хода');assert.ok(selected(2358).russianName.includes('концентрация'));
has(2359,'Большой','на 8 часов','впервые за ход','20 урона излучением или некротического урона','по выбору верховного жреца','в сумме 60 урона');
has(2360,'радиусом 10 футов и высотой 40 футов','14 (4d6) урона огнём и 14 (4d6) урона излучением');
has(2363,'13 (3d6 + 3)','Сл высвобождения 13','не может схватить другую цель');has(2364,'одно схваченное существо','опутана до окончания захвата');assert.doesNotMatch(selected(2364).russian,/ничком|сбивается с ног/);
has(2367,'пытается схватить','атакует это существо кулаками');
has(2368,'до 30 футов','Среднего или меньшего размера','цель и брошенное существо получают по 15 (3d6 + 5)','При промахе урон получает только брошенное существо');
has(2369,'18 (3d8 + 5)','отталкивается на 10 футов','падает ничком');assert.ok(selected(2369).russianName.includes('пока окровавлен'));assert.doesNotMatch(selected(2369).russian,/половину/);
has(2370,'спасбросок Ловкости Сл 10','Сл высвобождения 16','с преимуществом атаки палицей');
has(2371,'прыгает по горизонтали','до 15 футов','не провоцируя атаки','по своему выбору','Если это пространство занято');assert.ok(review.sourceIssues.some(x=>x.sourceIndex===2371));
has(2372,'при появлении грязи или падающие в ней ничком','спасбросок Силы Сл 15','скорость существа падает до 0','действием совершить проверку Силы Сл 15');assert.doesNotMatch(selected(2372).russian,/опутан/);
has(2374,'Силы Сл 16','до 10 футов','сбивается с ног');
has(2375,'до удвоенной своей скорости','Среднего или большего размера','Ловкости Сл 13','не провоцирует атаки');assert.doesNotMatch(selected(2375).russian,/меньшего размера/);
has(2376,'атаки оружием','другое существо в пределах 5 футов','до половины своей скорости','не провоцируя атаки');assert.doesNotMatch(selected(2376).russian,/дружественное|заклинанием/);
has(2377,'Телосложения Сл 16','ошеломлённой до конца своего следующего хода');
has(2378,'одного Элементаля, связанного с землёй','опасности 5 или ниже','видит в пределах 30 футов','на 1 час','бонусным действием');
has(2379,'Уход в иной мир','только на самого хинна','не может','несогласного существа');
has(2380,'Ловкости Сл 16','10 (3d6)','сбивается с ног');assert.doesNotMatch(selected(2380).russian,/половину/);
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
