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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-sixth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 37);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 29);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 16);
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
assert.equal(review.existingDependencies.length,7);
has(1503,'Находясь под водой','плывёт в этой области','прямо от дрейка','вдоль этой линии','действие Рывок','до начала его следующего хода');
has(1504,'любое количество Зверей','Интеллектом 3 или ниже','видит в пределах 30','Мудрости со Сл 15','устным командам','24 часа');
has(1505,'Харизмы со Сл 15','в пределах 100','на 1 час','видит, как причиняют вред любому из его союзников','Испуганные существа','Телосложения со Сл 15','5 (1d10)','11 (2d10)','очарован дрейком');
has(1506,'атака должна попасть','добавляет 3 к своему КД','видеть и атакующего, и Зверя');
has(1507,'отравленной на 1 минуту','в конце каждого своего хода');
has(1508,'одну атаку Укусом и две атаки Когтем или три атаки Плевком ядом','по одному существу двумя атаками');
has(1509,'13 (2d8+4)','13 (3d8)','Телосложения со Сл 16');
has(1510,'длиной 60 футов и шириной 5','При успехе','не поддаётся действию яда');
has(1511,'три атаки','заменить одну атаку','Колдовства');
has(1512,'Рукопашная атака заклинанием','в направлении по выбору испытателя');
has(1513,'Харизма','22','без компонентов','Изготовление','накладывается действием','Истинное превращение');
has(1514,'восстанавливает 36 (8d8) хитов');assert.doesNotMatch(selected(1514).russian,/временные/);
has(1515,'Мудрости со Сл 20','реакции','броски атаки и проверки характеристик с помехой','до конца своего следующего хода');
for(const i of [1517,1525])has(i,'120 футов','радиусом 20','63 (18d6)','игнорирует сопротивление','иммунитет','сопротивлением');
for(const i of [1520,1528])has(i,'Телосложения со Сл 16','70 (20d6)','падая ничком при провале','половину урона при успехе');
for(const i of [1521,1529])has(i,'зловещий кошмар или виверна','в его ход','может атаковать в тот ход','отпустит его действием');
has(1532,'две атаки Укусом и три атаки Когтем');
has(1533,'оканчивающее свой ход схваченным','до конца своего следующего хода','столько же временных хитов');
has(1534,'Все живые существа','30 футов','2d4 раунда','оно ошеломлено','24 часа');assert.doesNotMatch(selected(1534).russian,/очарован|повторять спасбросок/);
has(1535,'Харизмы со Сл 16','на 6 раундов','Смятения','9 или 10','может действовать как обычно','в конце своего хода');
has(1536,'на одном плане существования','вместо этого выбирает целью оруженосца','половину урона');
has(1537,'Харизмы со Сл 14','теряет сознание');assert.doesNotMatch(selected(1537).russian,/на 1 минуту|хитов/);
has(1538,'Телосложения со Сл 14','до 0','на 1 час временные хиты');
has(1539,'кто умер последним','начинает свой ход','Если существо видит','до конца своего хода');
has(1540,'использует Аромат лотоса. Затем','одну атаку Укусом и одну атаку Когтем');
has(1541,'Большого или меньшего размера','Сл высвобождения 14','два когтя','только одну цель');
has(1542,'15 футов','не являющееся Конструктом или Нежитью','на 1 минуту','оно очаровано','в конце каждого своего хода','24 часа');assert.doesNotMatch(selected(1542).russian,/ошеломлено|2d4/);
has(1543,'недееспособным на 1 минуту','движется в случайном направлении','половину урона и не становится недееспособным');assert.doesNotMatch(selected(1543).russian,/не может перемещаться|ошеломлённым/);
has(1544,'радиусом 10 футов','до начала своего следующего хода','либо действие, либо бонусное действие, но не оба','не может совершать реакции');
has(1545,'одну атаку Длинным мечом и две атаки Пронзанием','три атаки Выстрелом паутины');
has(1546,'спасброске Силы со Сл 15','саму опутанную цель','действием','проверке Силы со Сл 15');
has(1548,'меньше половины','оставшиеся хиты','превышать обычный максимум','одно такое слияние каждые 24 часа');assert.doesNotMatch(selected(1548).russian,/временные/);
has(1549,'45 (10d8)','сбивается с ног','половину урона и не сбивается с ног');
has(1550,'Каждый раз','Телосложения со Сл 11','в конце каждого своего хода','до начала следующего хода дроу','скорость уменьшена вдвое','она ослеплена','испугана дроу','потратит действие, чтобы разбудить');
for(const index of [1503,1505,1550]){const row=selected(index);assertPublishedSourceFormatting(row);const removed=structuredClone(row);removed.russian=removed.russian.slice(0,removed.russian.lastIndexOf('\n- '));assert.throws(()=>assertPublishedSourceFormatting(removed));}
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
