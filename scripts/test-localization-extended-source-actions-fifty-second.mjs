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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifty-second-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 41);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 33);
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
assert.equal(review.existingDependencies.length,21);assert.ok(!selected(2118),'Retain the existing exact Draw Flames definition');
for(const index of [2104,2105,2127,2128])assert.ok(!selected(index),'Separate legendary/reaction-boundary work is not marked complete here');
has(2091,'своё действие, чтобы помочь');assert.match(selected(2091).russianName,/Два гоблина-мушкетёра/);
has(2092,'укрытие на три четверти');
has(2095,'неподвижного предмета Среднего или меньшего размера','проверку Анализа Сл 12','для этого существа прозрачной');assert.doesNotMatch(selected(2095).russian,/спасбросок|невидимым/);
has(2096,'меняясь местами','попадает по союзному гоблину','все свои эффекты');
has(2097,'свою реакцию','Это перемещение не провоцирует атаки','начавший нападение, находится в пределах 5 футов','в пределах 10 футов от цели','урон увеличивается на 1','каждый участвовавший в нападении гоблин, кроме первого','короткий или продолжительный отдых');
has(2098,'обе атаки попадают по одной цели','одну дополнительную атаку');
has(2099,'свою реакцию','половины своей скорости','одну рукопашную атаку');
has(2100,'свободное пространство в пределах 5 футов от союзника','целью атаки вместо капитана');
has(2102,'в пределах 15 футов','Божественным чувством','Эфирный или Теневой план','с преимуществом следующий бросок атаки');
has(2103,'не выше 8-го уровня','нацеленного только на него','заклинание не оказывает эффекта','с превышением Сл на 5 или больше','уровень ячейки');assert.doesNotMatch(selected(2103).russian,/половину урона/);
has(2107,'Адский столбняк','Телосложения Сл 16','Сл высвобождения 14');has(2108,'проверка Силы Сл 16','пытающееся освободить существо получает 7 (2d6)');
has(2111,'в конце своего следующего хода','становится окаменевшим','автоматически стабилизируется','извлечённое из полости','через 1d4 раунда','немедленно после получения урона огнём','получает половину урона','пока «Ледяная полость» заморожена');assert.doesNotMatch(selected(2111).russian,/в конце каждого|становится парализованным/);
has(2114,'расстояния 10','единица расстояния в источнике не указана');assert.doesNotMatch(selected(2114).russian,/10 футов|10 метров/);
has(2117,'игровые параметры, кроме размера','При смерти он разворачивается');
has(2119,'столько атак ногами, сколько у него ног','вместо двух атак ногами');
has(2120,'половину этого урона','даже после восстановления хитов','парализована, пока отравлена');
has(2121,'проверку Силы Сл 15','оканчивая на себе паралич','уязвимость к урону огнём','иммунитет к дробящему урону, урону ядом и психической энергией');
has(2122,'по прямой к себе','бонусным действием');
has(2124,'не являющееся Исчадием','энергиями Пустоты','помехой следующий бросок атаки до начала следующего хода');assert.doesNotMatch(selected(2124).russian,/Бездны/);
has(2125,'восстанавливает столько же хитов, сколько урона нанесла');
has(2126,'не враждебное горао-ка','следующего 1 часа','бросить d6','следующих 8 часов','бросить 2d6 и добавить больший результат');assert.doesNotMatch(selected(2126).russian,/сумм|с преимуществом/);
has(2129,'Телосложения Сл 13','должно повторить спасбросок в конце своего следующего хода','Высшее восстановление');assert.doesNotMatch(selected(2129).russian,/в конце каждого/);
has(2132,'длиной 120 футов и шириной 10 футов','как минимум 10 урона огнём');
const {parseRulesBlocks}=await import('../src/lib/help/rules-text.ts');const breath=selected(2134),parts=parseRulesBlocks(breath.russian);assert.deepEqual(parts.map(x=>x.kind),['paragraph','list']);assert.equal(parts[1].items.length,5);
assert.deepEqual(parts[1].items.map(x=>x.split('.')[0]),['Чёрный','Синий','Зелёный','Красный','Белый']);has(2134,'Ловкости Сл 14');assert.doesNotMatch(selected(2134).russian,/Телосложения/);
let formatNegatives=0;
for(const bad of [{...breath,slug:'authored-dragon'},{...breath,russian:breath.russian.replace(/\s+/g,' ')},{...breath,russian:breath.russian.replace(/\n- Белый\.[^]*$/,'')},{...breath,sourceFormattingRepair:{...breath.sourceFormattingRepair,rawEnglish:breath.sourceFormattingRepair.rawEnglish+' Changed.'}}]){assert.throws(()=>assertPublishedSourceFormatting(bad));formatNegatives++;}assert.equal(formatNegatives,4);
has(2136,'этого столкновения','Жажда','максимум хитов уменьшается','ни одного уровня истощения');assert.doesNotMatch(selected(2136).russian,/временные хиты|продолжительный отдых/);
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
