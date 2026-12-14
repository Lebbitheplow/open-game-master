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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixty-second-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
const wormReview = read("docs/localization/upgrades/v0.44.1/a5e-worm-regurgitation-integrity-review.json");
const sourceRepairs = read("src/lib/i18n/printed-source-repairs-ru.json");
const { assertA5eWormRegurgitationIntegrity } = await import("./lib/localization-a5e-worm-regurgitation-integrity.mjs");
assertA5eWormRegurgitationIntegrity(wormReview, sourceRepairs, registry);
let recoveredWormEndings = 0;

assert.equal(review.entries.length, 39);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 33);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 20);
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
    const repairs = wormReview.repairs.filter(repair => repair.sourceName === row.name && repair.sourceDocument === row.sourceTitle && repair.section === field[1] && repair.fragments.some(fragment => fragment.name === row.ability && fragment.desc === row.english));
    assert.ok(repairs.length <= 1);
    if (repairs.length) { assert.equal(row.slug, "ice-worm-a5e"); recoveredWormEndings++; }
    const expected = repairs.length ? wormReview.entries.find(full => full.registryKey === row.registryKey && full.ability === row.ability) : row;
    assert.ok(expected);
    assert.equal(printedBlockDisplay(actual, "ru")[field[1]].filter(item => item.name === expected.russianName && item.desc === expected.russian).length, 1, "Every whole source field appears once, including the independently reviewed complete swallowed-creature ending");
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
assert.equal(recoveredWormEndings, getEntryDetail ? 1 : 0);
const selected=index=>review.entries.find(row=>row.sourceIndex===index);
const has=(index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`);};
assert.equal(review.existingDependencies.length,15);let formatNegatives=0;
has(2444,'иммунитет к этому конкретному вою','24 часа','ярком свету','недееспособной','тусклом свете','ошеломлённой','роняет всё','парализуется от страха на 1 минуту','в конце каждого своего хода');assert.doesNotMatch(selected(2444).russian,/испуган/);
has(2459,'когда его атакуют','20 футов','не провоцирует атаки');
has(2460,'атака попадает','видит или слышит','угрожает причинить ему вред','Мудрости Сл 12','Смена облика');
has(2461,'может применить','Затем','четыре атаки ударом');
has(2463,'половине причинённого некротического урона','Телосложения Сл 15','полученного некротического урона','продолжительный отдых','максимум хитов до 0');
has(2464,'не более двух существ','Харизмы Сл 15','два раунда подряд','один уровень истощения','броски атаки','спасброски','Скорость цели уменьшается вдвое');assert.doesNotMatch(selected(2464).russian,/ошеломл|испуган|опутан/);
has(2465,'Четыре атаки укусом или ударом либо три атаки якорем на цепи');
has(2466,'30/60 фт.','более чем на 60 футов','проверке Силы Сл 19','атаковать и разрушить цепь','КД 18; 50 хитов','уязвимость к урону звуком','колющему урону, яду и психической энергии');assert.ok(review.sourceClarifications.some(x=>x.sourceIndex===2466));
has(2467,'45 (10d8)','Мудрости Сл 17','не очаровывается','на 5 или больше','кратковременное безумие');
has(2468,'свою свободную руку','спасброске Силы Сл 19','до 30 футов');
has(2469,'спасбросок Ловкости Сл 15','спасбросок Телосложения Сл 15','в конце каждого своего хода');
has(2470,'получает урон холодом','Туманное облако','бонусным действием');
has(2471,'пять или больше голов','перезарядку 6','с двумя головами','на 3, 4, 5 или 6');
has(2472,'недееспособным до конца своего следующего хода и отравленным на 1 минуту');
has(2473,'Следующий бросок атаки по цели','до начала хода гиены','с помехой');
has(2474,'до 0','половины своей скорости','броски атаки по ней','с преимуществом','до начала её следующего хода');
has(2475,'14 (4d6) урона огнём','Телосложения Сл 16','на 1 минуту');
has(2476,'которое видит','есть дым');
has(2477,'половину дробящего урона','случайном направлении','за каждые преодолённые 10 футов','Ловкости Сл 18');
has(2478,'три атаки укусом или пылающим когтем','четыре атаки «Заряд пылающих насекомых»');
has(2479,'Телосложения Сл 18','до конца своего следующего хода');assert.doesNotMatch(selected(2479).russian,/огнём|1 минуту/);
has(2481,'Большого или меньшего размера','Крошечных насекомоподобных Исчадий','не может восстанавливать хиты или получать временные хиты','Пожирание носителя','занимает пространство другого существа');
has(2486,'до 30 футов по прямой','своей реакцией','до своей скорости','За каждого ибексиана','после 1-го','максимум до 28 (8d6)');
has(2487,'уменьшить свои хиты на 3 (1d6)','сколько потерял');
has(2488,'в конце своего следующего хода','окаменевает во льду','1 час в тёплой среде','как минимум 10 урона огнём');
has(2490,'воздушного элементаля','холодом вместо дробящего');
has(2491,'Опутывание','Сл 17');
has(2492,'согласное существо','заклинания подчинения','законопослушно-злое','иммунитет к холоду','трёх таких слуг','Рассеивание магии','Высшее восстановление');assert.doesNotMatch(selected(2492).russian,/Подчинение личности|Подчинение чудовища/);
has(2493,'Харизмы Сл 17','на 1 час','иммунитетом к урону холодом');
has(2494,'немедленно','Падение сосулек','если эта способность доступна');
has(2495,'две разные цели');
has(2496,'Большого или меньшего размера','Ловкости Сл 19','24 (7d6)','в начале каждого хода червя');
has(2497,'совершает провоцированную атаку','укусом или жалом хвоста');
has(2498,'Осколок сосульки','три атаки');
has(2499,'своей реакцией','10-футовая секция','КД 5 и 30 хитов','некротическому урону','<br>');
has(2500,'половину урона от атаки');assert.doesNotMatch(selected(2500).russian,/КД/);
has(2501,'Телосложения Сл 11','опутано льдом до конца своего следующего хода');assert.doesNotMatch(selected(2501).russian,/ослепл/);
has(2503,'согласного Гуманоида','очарована','не требует действия','самоубийственный приказ','Мудрости Сл 16','трёх Гуманоидов');assert.doesNotMatch(selected(2503).russian,/мировоззрени|законопослушно/);
const {parseRulesBlocks}=await import('../src/lib/help/rules-text.ts');
for(const index of [2444,2464]){
 const row=selected(index),parts=parseRulesBlocks(row.russian);assert.deepEqual(parts.map(x=>x.kind),['paragraph','list']);assert.equal(parts[1].items.length,3);const swapped=[...parts[1].items];[swapped[0],swapped[1]]=[swapped[1],swapped[0]];
 for(const changed of [{...row,slug:'authored-choice'},{...row,russian:row.russian.replace(/\s+/g,' ')},{...row,russian:parts[0].text+'\n\n- '+parts[1].items.slice(0,-1).join('\n- ')},{...row,russian:parts[0].text+'\n\n- '+swapped.join('\n- ')},{...row,sourceFormattingRepair:{...row.sourceFormattingRepair,rawEnglish:row.sourceFormattingRepair.rawEnglish+' Changed.'}}]){assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}
}assert.equal(formatNegatives,10);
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
