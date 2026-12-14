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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-fourth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 40);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 33);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 21);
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
has(1408,'не являющееся Элементалем','Телосложения со Сл 18','урона звуком','труднопроходимой местностью');
has(1409,'постоянная каменная стена','6 дюймов','по какую её сторону','КД 18 и 30 хитами');assert.doesNotMatch(selected(1409).russian,/концентрация|КД 15/);
has(1413,'Большого или меньшего размера, способное дышать воздухом','Если существо не способно дышать воздухом','проверке Силы со Сл 12');assert.doesNotMatch(selected(1413).russian,/Попадание:.*урона/);
has(1414,'каждого выбранного им существа','своей досягаемости');
has(1418,'Скимитаром или Грозовым зарядом');
has(1419,'электричеством или звуком по выбору');
has(1420,'одного Элементаля, связанного с воздухом','ПО 5 или ниже','устным командам','бонусным действием');assert.doesNotMatch(selected(1420).russian,/через 1d4/);
has(1421,'Уход в иной мир','только самого джинна','не может','изгнать сопротивляющееся существо');
has(1422,'проверке Силы со Сл 17','<br>','хотя бы одно существо','до 30 футов','перемещается вместе с ним');assert.doesNotMatch(selected(1422).russian,/спасбросок/);
has(1423,'вместилища Среднего или меньшего размера','не может использовать это бонусное действие','предметы превращаются вместе с ним');
for(const i of [1424,1425]){has(i,'Маленького или большего размера','на 3 раунда','броски атаки и проверки Силы с преимуществом','Класс Доспеха уменьшается на 2','не может добровольно окончить');assert.doesNotMatch(selected(i).russian,/спасброски Силы с преимуществом/);}
has(1424,'2 (1d4)');has(1425,'5 (2d4)');
has(1426,'три атаки своей Дубинкой');
has(1428,'120 футов','внутри строения','Хранитель дома','30 футов снаружи','в исходной точке и в месте назначения');assert.doesNotMatch(selected(1428).russian,/которое видит/);
has(1429,'Интеллекта со Сл 15','Харизмы со Сл 15','Мудрости со Сл 15','Телосложения со Сл 15','эти повторные спасброски совершаются с помехой','штраф -2 к КД и спасброскам Ловкости','половину хитов при получении магического лечения');assert.doesNotMatch(selected(1429).russian,/действие или бонусное действие/);
has(1430,'15 футов вокруг себя или 30-футовым конусом','38 (11d6)');
has(1431,'видит','попадает','дальнобойного броска атаки','тот же бросок атаки и эффекты','некротический урон');
has(1432,'3 фута дерева или земли, 2 фута камня, 2 дюйма металла','тонкий лист свинца','концентрация','другой цели');assert.doesNotMatch(selected(1432).russian,/которое видит|спасбросок/);
has(1433,'в начале каждого хода доппеликсира цель теряет','20 хитов от его высасывания крови','проверке Силы со Сл 13');assert.doesNotMatch(selected(1433).russian,/временных хитов|восстанавливает хиты/);
has(1434,'попытаться выпить','самому безопасному','Если доппеликсир атакует цель','Если цель пытается выпить','реакцией','с преимуществом','на следующие 24 часа');
has(1435,'обычному или необычному','в раунд, в котором доппеликсир погибает','не получал урона кислотой, огнём или ядом','на момент смерти');
has(1436,'вчетверо','никогда не превышает 20','1 крыса превращается в 4','4 превращаются в 16','16 превращаются в 20','между 1-м и 2-м','3 превратятся в 12','либо переместиться, либо совершить действие','после создания первых двойников','уже существующие остаются','Интеллекта (Природа) или Мудрости (Внимательность)');
has(1437,'второго успешного спасброска','мертворождённого клона','недееспособным на 1 час','не может двигаться','накладывать заклинания в этом состоянии невозможно','Гуманоидных клонов');assert.doesNotMatch(selected(1437).russian,/подряд/);
has(1438,'Телосложения со Сл 13','Ужасное двойничество');
has(1439,'две атаки Щупальцем и одну атаку Укусом','Сл высвобождения 14');
has(1440,'до начала своего следующего хода','В свой ход доррек','свободно отпустить');
has(1441,'Среднего или меньшего размера','до 5 футов','не более двух существ');
has(1442,'урона звуком','некротического урона','половину обоих видов урона');
has(1443,'И исходное пространство, и место назначения','каменную или скальную поверхность');
has(1444,'радиусом 20 футов','28 (8d6) урона электричеством');
has(1445,'4 (1d8) урона излучением','игнорирует укрытие');
has(1446,'не являющееся Нежитью','слышать и понимать','в свой следующий ход','после чего её ход оканчивается');
has(1447,'ослеплённым или оглохшим по выбору','в конце каждого своего хода');
has(1448,'Один Гуманоид','парализована на 1 минуту','в конце каждого своего хода');
has(1449,'парализована на 1d4 раунда');assert.doesNotMatch(selected(1449).russian,/повторяет спасбросок/);
has(1450,'отталкивается на расстояние до 10 футов');
has(1451,'Ужасающее присутствие','одну атаку Укусом и две атаки Когтем');
has(1452,'45 (10d8) урона излучением','36 (8d8)','кислотой, холодом, огнём, электричеством и ядом','в сумме получилось 8d8','не менее двух типов');assert.doesNotMatch(selected(1452).russian,/урона силовым полем/);
const {parseRulesBlocks}=await import('../src/lib/help/rules-text.ts');
for(const [index,count] of [[1429,4],[1452,2]]){
 const row=selected(index),parts=parseRulesBlocks(row.russian);assert.deepEqual(parts.map(x=>x.kind),['paragraph','list']);assert.equal(parts[1].items.length,count);
 const removed=structuredClone(row);removed.russian=parts[0].text+'\n\n'+parts[1].items.slice(1).map(x=>'- '+x).join('\n');assert.throws(()=>assertPublishedSourceFormatting(removed));
 const altered=structuredClone(row);altered.sourceFormattingRepair.rawEnglish+=' My custom choice.';assert.throws(()=>assertPublishedSourceFormatting(altered));
}
for(const[first,second]of review.exactDuplicateOwners){const a=selected(first),b=selected(second);assert.equal(a.english,b.english);assert.equal(a.russian,b.russian);assert.equal(a.russianName,b.russianName);assert.notEqual(a.registryKey,b.registryKey);}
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
