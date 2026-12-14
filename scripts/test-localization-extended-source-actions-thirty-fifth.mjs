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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-fifth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 47);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 32);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 22);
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
has(1453,'использует Колдовство');assert.equal(selected(1453).russianName,'Наложение заклинания (стоит 2 действия)');
has(1454,'Мудрости со Сл 16','11 (2d10)','до начала своего следующего хода');has(1458,'Мудрости со Сл 19','16 (3d10)','до начала своего следующего хода');
for(const i of [1454,1458])assert.doesNotMatch(selected(i).russian,/половину|до конца/);
has(1455,'Ужасающее присутствие','одну атаку Укусом и две атаки Когтем');
has(1456,'120 футов и шириной 10 футов','90 (20d8)','90-футовым конусом','72 (16d8)','в сумме получилось 16d8','не менее двух типов');
has(1459,'30 футов и шириной 5 футов','Сл 12','18 (4d8)');has(1460,'60 футов и шириной 5 футов','Сл 15','36 (8d8)');
for(const [i,dc,radius,damage] of [[1461,21,60,'27 (5d10)'],[1464,25,90,'44 (8d10)'],[1467,17,30,'22 (4d10)']]){
 has(i,`${radius}-футовым конусом`,`Ловкости со Сл ${dc}`,`Телосложения со Сл ${dc}`,damage,'При провале на 5 или больше','одну степень истощения','может действием очистить глаза');assert.doesNotMatch(selected(i).russian,/в конце каждого своего хода/);
}
has(1466,'15-футовым конусом','Ловкости со Сл 13','Телосложения со Сл 13');assert.doesNotMatch(selected(1466).russian,/истощени/);
has(1462,'Мудрости со Сл 21','14 (2d6+7)','половины своей скорости полёта');has(1465,'Мудрости со Сл 24','15 (2d6+8)','половины своей скорости полёта');
for(const i of [1462,1465])assert.doesNotMatch(selected(i).russian,/Ловкости|половину урона/);
has(1468,'одну атаку Укусом, две атаки Когтем и одну атаку Хвостом','вместо этого она может','четыре атаки Когтем');
has(1469,'Вместо причинения урона','Огромного или меньшего размера','его нельзя переместить','Если транспорт Громадный','перемещается вместе с ним','атаки автоматически попадают','в любой момент, не тратя действия');assert.doesNotMatch(selected(1469).russian,/цель опутана/);
has(1470,'Силы со Сл 19','до 15 футов');assert.doesNotMatch(selected(1470).russian,/половину урона/);
has(1471,'Нахождение под водой не даёт сопротивления этому урону');assert.doesNotMatch(selected(1471).russian,/игнорирует любое сопротивление/);
has(1472,'уничтожает атакой предмет или строение','видит в пределах 5 футов от этого предмета');
has(1473,'Силы со Сл 18','решить не отталкивать');
has(1474,'спасброске Силы со Сл 12');assert.doesNotMatch(selected(1474).russian,/Сл высвобождения 12/);
has(1475,'схваченное драконеткой','спасбросок Силы со Сл 12');assert.doesNotMatch(selected(1475).russian,/проверку Силы|к попаданию/);
has(1476,'Телосложения со Сл 12','в конце каждого своего хода');
has(1477,'какое-либо существо','действие, чтобы удалить шип','броски атаки с помехой');
has(1478,'Телосложения со Сл 13','отравлено на 1 минуту','в конце каждого своего хода');
has(1479,'4 фута перемещения за каждый 1 фут','кроме самой осоковой драконетки');assert.doesNotMatch(selected(1479).russian,/дополнительных 4|область перемещается/);
has(1480,'которое драконетка видит','попадает по ней рукопашной атакой','одну атаку Шипами');
has(1481,'Силы со Сл 12','на 10 футов в воздух','обычный урон от падения');
has(1482,'цель Маленького или меньшего размера','спасброске Силы со Сл 13','цель Среднего или большего размера','спасброске Ловкости со Сл 13','драконетка подтягивается к цели','бонусным действием','Раздирающими когтями');
has(1483,'использует Ужасающий взгляд','одну Укусом и одну Когтями');
has(1484,'которое видит его глаза','24 часа');
has(1485,'21 (6d6) урона огнём и 21 (6d6) урона другого типа','1 — кислота, 2 — холод, 3 — электричество, 4 — яд');
has(1486,'зелёное дерево выдыхает кислоту','49 (14d6)','Ловкости со Сл 15');assert.doesNotMatch(selected(1486).russian,/зелёное.*выдыхает яд/);
has(1487,'Ударом или Броском листьев');
for(const i of [1488,1489,1490])has(i,'Родство со стихией');
has(1488,'дробящего урона плюс 7 (2d6)');has(1489,'рубящего урона плюс 7 (2d6)');
assert.equal(review.verifiedSourceAmbiguities.length,1);assert.equal(review.verifiedSourceAmbiguities[0].sourceIndex,1490);assert.equal(review.verifiedSourceAmbiguities[0].status,'source-ambiguity-retained-not-silently-repaired');
has(1490,'Ловкости со Сл 15','42 (12d6)');assert.doesNotMatch(selected(1490).russian,/половину|При успехе|При провале/);
has(1491,'Укусом и Когтями');
has(1492,'начала свой ход не менее чем в 20 футах над целью');
has(1493,'Силы со Сл 12','до 15 футов','половину урона');
has(1494,'немагическая еда и напитки','вкус улучшается на 1 час','При успехе','скорость уменьшается на 10 футов до конца его следующего хода','проверке Силы со Сл 13');assert.doesNotMatch(selected(1494).russian,/повторять спасбросок/);
has(1495,'провалившего спасбросок на 5 или больше','пока оно не потратит действие','теряет особенность Колючее тело до начала своего следующего хода');
has(1496,'Большого или меньшего размера','нет другого схваченного существа');
has(1497,'переносится на Эфирный план на 1 минуту','не переносится','возвращаясь на Материальный план');
has(1498,'через 1d4 раунда','будучи схваченным дрейком');assert.doesNotMatch(selected(1498).russian,/после окончания захвата/);
has(1499,'перестаёт задерживать дыхание','не теряет задержанное дыхание','Конструкты, предметы и строения','с помехой');
has(1502,'случайном направлении','в конце каждого своего хода');assert.doesNotMatch(selected(1502).russian,/ошеломлён|оглох|сбит.*ног/);
const {parseRulesBlocks}=await import('../src/lib/help/rules-text.ts');
for(const index of [1456,1461,1464,1466,1467,1494]){
 const row=selected(index),parts=parseRulesBlocks(row.russian);assert.deepEqual(parts.map(x=>x.kind),['paragraph','list']);assert.equal(parts[1].items.length,2);
 const removed=structuredClone(row);removed.russian=parts[0].text+'\n\n- '+parts[1].items[0];assert.throws(()=>assertPublishedSourceFormatting(removed));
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
