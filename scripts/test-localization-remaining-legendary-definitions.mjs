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
const review = read("docs/localization/upgrades/v0.44.1/remaining-legendary-definitions-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
const titanicReview = read("docs/localization/upgrades/v0.44.1/titanic-integrity-review.json");
const { assertTitanicIntegrity } = await import("./lib/localization-titanic-integrity.mjs");
assertTitanicIntegrity(titanicReview, read("src/lib/i18n/printed-source-repairs-ru.json"), registry);
let recoveredTitles = 0;
assert.equal(review.entries.length, 153);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 135);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 74);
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
    const legacy = titanicReview.legacyBindings.filter(old => old.registryKey === row.registryKey && old.sourceTitle === row.ability && old.english === row.english);
    assert.ok(legacy.length <= 1);
    const recovered = legacy.length ? titanicReview.entries.find(full => full.registryKey === row.registryKey && full.canonicalFragment.name === row.ability && full.canonicalFragment.desc === row.english) : undefined;
    if (recovered) { assert.equal(recovered.russian, row.russian); recoveredTitles++; }
    const expected = recovered ?? row;
    assert.equal(printedBlockDisplay(actual, "ru")[field[1]].filter(item => item.name === expected.russianName && item.desc === expected.russian).length, 1, "Every reviewed complete source field appears once, including the exact independently recovered title condition");
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
const selected=index=>review.entries.find(row=>row.sourceIndex===index);
const has=(index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`);};
assert.equal(review.existingDependencies.length,28);assert.ok(review.entries.every(row=>row.field.startsWith('printed.legendary[')));assert.ok(!selected(2860),'Composite Lord Zombie requires a separate complete recovery');
for(const index of [2149,2154,2168,2175,2179]){has(index,'отталкивается на 10 футов','половины своей скорости полёта');assert.doesNotMatch(selected(index).russian,/урона|не провоцируя/);assert.equal(selected(index).russianName,'Атака крыльями','Do not invent the SRD cost2');}
has(2188,'Оба эффекта длятся до начала','невидимость оканчивается раньше','атаку или накладывает заклинание');
has(2249,'75 урона за один ход','10 футов перемещения');assert.doesNotMatch(selected(2249).russian,/75.*от проглоченного/);
has(2250,'2d4 × 10','Существа Маленького размера летят вдвое дальше');assert.doesNotMatch(selected(2250).russian,/Маленького или меньшего/);
has(2256,'отталкивается на 20 футов');assert.doesNotMatch(selected(2256).russian,/сбивается с ног|ничком/);
has(2269,'Интеллекта 8 или выше','Интеллекта Сл 17','недееспособным');assert.doesNotMatch(selected(2269).russian,/ошеломлён/);
has(2329,'32 (5d12)','2 уровня истощения','только 1 уровень');assert.doesNotMatch(selected(2329).russian,/половину урона/);
has(2337,'Существо остаётся видимым и способным говорить','выпускает всё, что держит');assert.doesNotMatch(selected(2337).russian,/невидимым|парализованным/);
has(2338,'Каждое существо, кроме глашатая','Речь Пустоты','10 временных хитов');assert.doesNotMatch(selected(2338).russian,/союзное|восстанавливает/);
has(2448,'формулировка источника; конкретная механика этой защиты не указана','14 (4d6)','Телосложения Сл 20','30 футов перемещения');assert.doesNotMatch(selected(2448).russian,/полное укрытие|17 \(5d6\)/);
has(2484,'1d4 роя насекомых','сразу после Иа-аффрата','1 минуту','бонусным действием','не более пяти');
has(2606,'спасбросок только один раз','Интеллекта 4 или ниже');has(2609,'полукруглую область шириной 30 футов','не получают урона');assert.doesNotMatch(selected(2609).russian,/радиусом 30|половину урона/);
has(2816,'не являющееся Нежитью','наибольшему количеству','одной цели');assert.doesNotMatch(selected(2816).russian,/сумм|не являющееся Конструктом/);
has(2864,'8 часов','самоубийственный приказ','может повторить спасбросок','одновременно очаровывать только одну цель');
assert.equal(selected(2995).russianName,'Скрыться');assert.doesNotMatch(selected(2995).russian,/Засада|Свернуть карты/);
has(2998,'отводящее взгляд или закрывшее глаза','если оно и медуза видят друг друга','Это эффект очарования');assert.doesNotMatch(selected(2998).russian,/становится очарованным/);
has(3123,'кратковременному безумию','только при лунном свете');assert.doesNotMatch(selected(3123).russian,/кратковременному ужасу/);
has(3160,'том же значении инициативы','до уничтожения','не более пяти');assert.doesNotMatch(selected(3160).russian,/на 1 минуту/);
has(3180,'некротического урона или урона излучением','по выбору повелителя мумий','ошеломлённым');
has(3501,'Атаки по цели совершаются с помехой');has(3502,'Атаки по цели совершаются с преимуществом');
has(3520,'магического или серебряного оружия','пока не выберет другой');
has(3522,'применения заклинаний');assert.doesNotMatch(selected(3522).russian,/ячейки/);
has(3629,'временные хиты','10 × ПО');
has(3657,'При успехе гидра не может войти','её перемещение оканчивается','ближайшее свободное пространство');
has(3658,'по одному существу на каждую свою голову','убившее голову существо может выбрать');
has(3682,'может получать помеху из других источников');
has(4191,'вместо этого теряет иммунитет','не становится уязвимым');
has(4203,'подавленной','скорость уменьшена вдвое','не может смотреть на солара');assert.doesNotMatch(selected(4203).russian,/становится испуганной/);
has(4304,'зрячее существо','Персонажи, отводящие взгляд','радиус и интенсивность');
has(4340,'проверку Силы Сл 18');assert.doesNotMatch(selected(4340).russian,/спасбросок/);
has(4341,'под открытым небом','земле или воде','уходящем в небо','огнём или излучением');
has(4504,'магические эффекты','проёмы шириной всего 10 футов','без необходимости протискиваться');
has(4527,'не являющееся тоскули');
has(4621,'Каждое враждебное существо');
has(4631,'не являющееся аберрацией','до конца следующего хода праотиджа');
has(4645,'Это перемещение не вызывает реакций','как минимум одно свободное щупальце','Схваченные существа перемещаются вместе');
has(4663,'в том числе вверх','до начала следующего хода ушебти');
has(4672,'С каждым предметом','только одна душа','Желание','сопоставимой магии','4 уровня персонажа','максимума +3','заменяет любую другую магию предмета');assert.doesNotMatch(selected(4672).russian,/уровня заклинания|ПО/);
has(4708,'иначе теряет 14 (4d6) хитов','До конца своего следующего хода вампир','следующий бросок атаки');assert.doesNotMatch(selected(4708).russian,/некротического урона/);
has(4789,'10 футов','Сл 16','18 (4d8)');has(4795,'15 футов','Сл 17','9 (2d8)');
has(5112,'не может закончить там перемещение','скорости ходьбы');assert.doesNotMatch(selected(5112).russian,/не провоцируя|половину урона/);
has(5116,'при одной голове — глухота; при двух — глухота и испуг; при трёх — ошеломление');
for(const index of [4681,4685,4701]){const row=selected(index);assert.equal(row.exactReuse.registryKey,'pack:menagerie:elder-vampire-a5e');assert.deepEqual(registry[row.exactReuse.registryKey].abilities['Grab\0'+row.english],{name:row.russianName,desc:row.russian});}
for(const dependency of review.existingDependencies)assert.deepEqual(registry[dependency.registryKey].abilities[dependency.sourceTitle+'\0'+dependency.english],{name:dependency.russianName,desc:dependency.russian});
for(const ref of review.sourceReferences){assert.equal(selected(ref.fromSourceIndex).registryKey,selected(ref.toSourceIndex).registryKey);assert.ok(selected(ref.fromSourceIndex).russian.includes(ref.russianSurface));}
let negativeSources=0;
for(const row of review.entries){
 const section=/^printed\.(\w+)\[/.exec(row.field)[1];
 for(const source of[undefined,{name:'Captain_Willow',document:row.sourceTitle},{name:row.name,document:'My authored notebook'}]){
  const block={source,traits:[],actions:[],bonus:[],reactions:[],legendary:[]};block[section].push({name:row.ability,desc:row.english,engine:row.sourceEngine});assert.strictEqual(printedBlockDisplay(block,'ru'),block);negativeSources++;
 }
}
assert.equal(recoveredTitles, getEntryDetail ? 1 : 0);
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,existingDependencies:review.existingDependencies.length,sourceSpecificRulesPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
