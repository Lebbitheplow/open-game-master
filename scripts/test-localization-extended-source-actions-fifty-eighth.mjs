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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifty-eighth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 29);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 21);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 13);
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
has(2302,'включая саму пронзённую цель','проверке Силы Сл 20','в начале каждого хода предвестника','10 футов перемещения');assert.doesNotMatch(selected(2302).russian,/спасбросок Силы/);
has(2303,'Телосложения Сл 20','55 (10d10)','только заклинанием «Исполнение желаний»','равное нанесённому некротическому урону');assert.doesNotMatch(selected(2303).russian,/половину/);
has(2304,'42 (12d6)','Ловкости Сл 20');
has(2305,'Погребальную песнь','1 атаку укусом и 2 атаки когтями либо 3 атаки','Среднего или меньшего размера','Сл высвобождения 15','автоматически попадать','по другим целям');
has(2306,'Если цель удручена и заражается гарпийной чумой','полученного некротического урона','только магией','каждые 24 часа уменьшается на 10 (3d6)','до 0');
has(2307,'телепатически','видит в пределах 90 футов','удручена на 1 минуту','спасброски против отравления или заражения болезнью','в конце каждого своего хода');assert.doesNotMatch(selected(2307).russian,/слышать|испуган/);
has(2308,'обе атаки визгом','Великану или Гуманоиду','следующий спасбросок','до начала следующего хода гарпии');
has(2309,'Каждый Гуманоид и Великан','300 футов','Мудрости Сл 11','бонусное действие в последующие ходы','недееспособна','<br>','игнорирует песни других гарпий','по самому прямому пути','не избегает провоцированных атак','перед входом в опасную местность','отличного от гарпии','следующие 24 часа');assert.doesNotMatch(selected(2309).russian,/скорость.*до 0|самому безопасному/);
has(2310,'по прямой','Большого или меньшего размера','впервые входит','7 (2d6) рубящего','не провоцирует атаки');assert.doesNotMatch(selected(2310).russian,/дробящего/);
has(2312,'Дальнобойная магическая атака','32 (6d8 + 5)');assert.doesNotMatch(selected(2312).russian,/атака заклинанием/);
has(2313,'три атаки «Психический выброс»','заменить одну атаку','Колдовства');
has(2314,'1 мили от своего погребального кургана','на 1 минуту','5 миль от кургана','бонусным действием','накладывать заклинания','ослеплённым и оглохшим','рассеять (Сл 14)');assert.doesNotMatch(selected(2314).russian,/оглушён/);
has(2318,'Телосложения Сл 16','не может использовать бонусные действия и реакции','до конца своего следующего хода');assert.doesNotMatch(selected(2318).russian,/недееспособ|парализ|скорость.*0/);
has(2319,'10 (3d6) урона ядом','При провале цель парализована на 1 минуту','При успехе цель отравлена на 1 минуту','в конце каждого своего хода');assert.doesNotMatch(selected(2319).russian,/половину/);
has(2320,'Мудрости Сл 14','недееспособной','скорость уменьшается до 0','до конца её следующего хода');assert.doesNotMatch(selected(2320).russian,/очарован/);
has(2321,'Мудрости Сл 13','недееспособным до конца своего следующего хода');assert.doesNotMatch(selected(2321).russian,/ошеломлён/);
has(2322,'Крошечной кошки','атакует или получает урон','не оканчивается при использовании «Пожирания снов»','скользкую плоть','проверке Интеллекта (Анализ) Сл 15');assert.doesNotMatch(selected(2322).russian,/Маленькой кошки/);
has(2324,'который последним был нанесён','1 минуты','урон силовым полем');
has(2325,'может его видеть','в начале каждого хода хелашруу','только одно существо','за один ход','30 или больше дробящего урона или урона звуком','Телосложения Сл 15','падает ничком');
has(2326,'Уход в иной мир','только на себя','не может','несогласное существо');
has(2327,'Ловкости Сл 17','Сл высвобождения 16','39 (6d12)','любое количество существ');assert.doesNotMatch(selected(2327).russian,/опутан/);
has(2331,'все существа в пределах досягаемости','до начала следующего хода глашатая','Телосложения Сл 17 предотвращает паралич');
has(2332,'получают 19 (3d12) некротического урона и должны','Телосложения Сл 17','Провалившие спасбросок ослеплены на 2 раунда','преуспевшие испуганы на 2 раунда');assert.doesNotMatch(selected(2332).russian,/половину|половина/);
has(2333,'при использовании этого действия','дважды','по одной цели','Харизмы Сл 16','свою реакцию','половины своей скорости','случайной цели');assert.doesNotMatch(selected(2333).russian,/ближайшей цели/);
has(2334,'когтем Пустоты','Луч Пустоты');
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
