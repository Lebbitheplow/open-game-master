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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventy-fifth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 29);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 22);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 11);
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
assert.equal(review.existingDependencies.length,11);let formatNegatives=0;
has(2954,'одну атаку Хопешем забвения','одну атаку Изнуряющей шипастой латной рукавицей');
has(2955,'Мудрости Сл 17','исчезает из вселенной','только у цели','размером со здание','не может быть живым существом','при цели или в пределах её видимости');
has(2956,'1 степень истощения','всего истощения','следующего продолжительного отдыха');
has(2957,'65 (10d12) урона звуком','навсегда становятся оглохшими','1d4 часа','лично видел эту смерть','божественное вмешательство');assert.doesNotMatch(selected(2957).russian,/Истинное воскрешение/);
has(2958,'две атаки Хопешем забвения','забывает дорогие ей воспоминания','пока снова не взаимодействует');assert.doesNotMatch(selected(2958).russian,/исчезает из вселенной/);
has(2959,'35 (10d6) урона звуком','27 (6d8) урона психической энергией','на 1 час','не становится оглохшим','божественные существа','Истинное воскрешение');
has(2960,'четыре атаки');has(2961,'Сл высвобождения 18');assert.doesNotMatch(selected(2961).russian,/размера|опутана/);
has(2962,'Интеллекта Сл 18','половину','уменьшается на величину полученного урона','продолжительного отдыха','до 0','малым изменчивцем');
has(2963,'шестнадцать малых, четыре средних или двух старших','округлением вниз','все состояния, заклинания и другие магические эффекты','той же инициативой');has(2964,'30 урона от одной атаки','поровну распределяется');
has(2968,'три атаки Наскоро приготовленной смесью');has(2969,'кислотой, холодом, огнём или ядом','Интеллекта Сл 15','движется в случайном направлении','Телосложения Сл 15','слабо заслонена','Ловкости Сл 15','не причиняет урона');assert.doesNotMatch(selected(2969).russian,/автоматически попадает|без броска атаки|спутанност|1d8/);
has(2970,'в пределах 30 футов','в пределах 10 футов','Ловкости Сл 15','31 (7d8)');has(2971,'восстанавливает 14 (4d6) хитов');
has(2974,'5 футов от мастифа','дружественному гуманоиду','которого мастиф видит','по атакующему');
has(2975,'три атаки','не более одного раза каждое');has(2976,'на 10 минут','спасброски и проверки Ловкости и Силы');assert.doesNotMatch(selected(2976).russian,/урона|Телосложения|Мудрости/);
has(2977,'Харизмы Сл 15','на 1 день','какой-либо вред','самоубийственный приказ','24 часа','только одну цель','на предыдущей цели оканчивается');
has(2978,'верхом на кошмаре','одну атаку копытами','суммарному урону некротической энергией от обеих атак');has(2979,'верхом на кошмаре','20 футов','Ловкости Сл 16','54 (12d8)');
has(2980,'существом Большого размера','автоматически высвобождается','20 (3d10 + 4)');assert.doesNotMatch(selected(2980).russian,/или меньшего/);
has(2981,'Телосложения Сл 13','отравленное Токсичной кожей этого мбиэлу','провалившее','недееспособным до конца своего следующего хода');
has(2982,'две рукопашные атаки','дважды использовать Сияющий заряд','Одну рукопашную атаку');has(2983,'на 1 час','получает урон','может повторить');assert.doesNotMatch(selected(2983).russian,/в конце каждого/);
has(2984,'1 пинтой','зелье лечения','24 часов','первоначальный вид');
has(2985,'пинту алкоголя','броски атаки и спасброски','восстанавливает 10 хитов');assert.doesNotMatch(selected(2985).russian,/временн/);
for(const i of [2986,2987]){assert.ok(selected(i).russian.startsWith('Механист'));assert.doesNotMatch(selected(i).russian,/Механик|механик/);}
has(2986,'дружественного конструкта, которого видит','восстанавливает 5 (2d4) хитов');has(2987,'Крошечного конструкта','устным командам','солодрона','не является мехадроном','не относится к Плану','не более чем двумя','1 минуту','бонусное действие','одного или обоих');
for(const index of [2969,2985])for(const mutate of [x=>{x.slug='my-homebrew'},x=>{x.russian=x.russian.split('\n').filter(line=>!line.startsWith('- ')).join('\n')},x=>{x.sourceFormattingRepair.rawEnglish+=' My own rule.';x.sourceFormattingRepair.rawSha256=hash(x.sourceFormattingRepair.rawEnglish)},x=>{x.russian=x.russian.replace('до конца своего следующего хода','до начала своего следующего хода')},x=>{x.russian=x.russian.replace('15-футовым','16-футовым').replace('60 футов','61 фут')},x=>{x.russian=x.russian+'\n\n- Лишний эффект.'}]){const changed=structuredClone(selected(index));mutate(changed);assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}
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
