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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventy-seventh-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
const wormReview = read("docs/localization/upgrades/v0.44.1/a5e-worm-regurgitation-integrity-review.json");
const sourceRepairs = read("src/lib/i18n/printed-source-repairs-ru.json");
const { assertA5eWormRegurgitationIntegrity } = await import("./lib/localization-a5e-worm-regurgitation-integrity.mjs");
assertA5eWormRegurgitationIntegrity(wormReview, sourceRepairs, registry);
let recoveredWormEndings = 0;
assert.equal(review.entries.length, 52);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 40);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 24);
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
    if (repairs.length) { assert.equal(row.slug, "sand-worm-a5e"); recoveredWormEndings++; }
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
assert.equal(review.existingDependencies.length,19);let formatNegatives=0;
has(3025,'Когда ми-го умирает','Все живые существа','Телосложения Сл 16','предотвращает отравление','в конце своего хода');has(3026,'Ловкости Сл 15','21 (6d6) урона ядом','недееспособным до конца своего следующего хода');assert.doesNotMatch(selected(3026).russian,/становится отравленным/);
has(3027,'три атаки Энергетическим зарядом');has(3028,'досягаемость 5 фт.','дистанция 120 фт.','текущим обликом');has(3029,'Телосложения Сл 15','текущим обликом');
has(3030,'Ловкости Сл 13','на 1 минуту','Телосложения Сл 13','в конце каждого своего хода');has(3031,'согласному существу','7 (2d6) хитов','любых болезней и ядов');
has(3032,'держит существо в захвате','одну атаку атакой укусом');has(3033,'одно схваченное существо');has(3034,'получить урон вместо себя');assert.doesNotMatch(selected(3034).russian,/атака попадает|перекинуть бросок/);
has(3035,'Ловкости Сл 13','урона кислотой','см. особенность Гниение разума');assert.doesNotMatch(selected(3035).russian,/урона ядом/);
has(3036,'14 (4d6)','очарованным и недееспособным на 1 минуту','Мудрости Сл 14','в конце каждого своего хода');assert.doesNotMatch(selected(3036).russian,/при получении урона|Гипнотический узор/);
has(3037,'гуманоида с 0 хитами','Гуманоид умирает','2d4 культиста','внешностью и воспоминаниями','телепатическим приказам','Интеллекта','не ниже 5');has(3038,'Харизмы Сл 14','до конца своего следующего хода');
has(3039,'обе атаки','Сл высвобождения 12','использует на ней Заключение в оболочку','В исходнике Мультиатаки','Ложноножка');
has(3040,'ослеплена, опутана и не может дышать','в начале каждого хода слизи','Телосложения Сл 14','только одно существо','проверку Силы Сл 12','проверка Силы Сл 12','минерализована','с помехой');assert.doesNotMatch(selected(3040).russian,/спасброске Силы/);
has(3041,'Среднего или меньшего размера','Сл высвобождения 12');has(3042,'Интеллекта Сл 12','уменьшается на величину полученного урона','до 0','становится малым изменчивцем');
has(3043,'трёх других малых изменчивцев','одновременно использовать этот вариант действия','сумме хитов','любого из них','Шестнадцать малых изменчивцев','одного громадного');
has(3044,'одну атаку Боданием и две атаки секирой');has(3045,'Силы Сл 19','до 5 футов','10 футов по прямой','13 (3d8)');
has(3047,'временные хиты','Телосложения Сл 13','ненасытностью');assert.doesNotMatch(selected(3047).russian,/восстанавливает хиты/);
has(3048,'каждое попадание минотавра','при первом попадании по минотавру','до начала своего следующего хода','3 (1d6)');has(3049,'попадает по нему рукопашной атакой','одну атаку Боданием');
has(3050,'способное слышать','Мудрости Сл 14','первый бросок атаки');has(3051,'существо, которого он касается','на 1 час','атакует или накладывает заклинание');assert.ok(selected(3051).russianName.includes('концентрация'));
has(3052,'Телосложения Сл 14','неорганического материала','которые никто не носит и не держит');has(3053,'120 футов','10 футов','скорость равна 0','другое существо действием');
has(3057,'прилипшее к мимику','цель опутана','не может кусать другое');has(3058,'опутано им','При попадании, если','ещё не проглотил другое','больше не прилипает','полное укрытие','5 (2d4)','в начале каждого хода мимика');
has(3061,'две атаки ударом');has(3062,'автоматически попадает','21 (6d6)','Героизм на 1 минуту','проверке Мудрости (Внимательность) Сл 16');assert.doesNotMatch(selected(3062).russian,/бросок атаки|временные хиты/);
has(3063,'ошеломлёнными на 1d4 раунда','очарованными миражником на 1 минуту','любых рас и полов','с помехой','24 часа');assert.ok(selected(3063).russianName.includes('короткого или продолжительного отдыха'));
has(3064,'Сл высвобождения 13','только одно существо');has(3065,'одно согласное существо либо','схваченное миражником, недееспособное или опутанное','временные хиты','половине этой величины');
has(3066,'очарованному им существу','Харизмы Сл 14','17 (5d6)','ошеломлённым до конца своего следующего хода','очарованности на нём немедленно оканчивается');
has(3067,'всё, что носит или несёт','примерно такого же размера','гуманоидным телосложением','бонусным действием','или умирает');
has(3069,'5 (1d6+2)','6 (1d8+2)','двумя руками');has(3070,'не держит в захвате существо','30-футовым','Телосложения Сл 14');has(3071,'урон, уменьшающий его хиты до 0','15 футов','5 футов','Ловкости Сл 14');
has(3072,'одна из которых должна быть атакой когтем');has(3073,'Если атака','до 0','до 1','сквозь пространства других существ','В начале своего следующего хода','бонусным действием','1 хит');
has(3074,'Телосложения Сл 11','не становится ослеплённой');has(3075,'3-го уровня','трёх существ','60 футов','14');
has(3076,'Преобразующее проклятие','одну рукопашную атаку');has(3077,'39 (8d8 + 3)','по ошеломлённой цели');has(3078,'живое существо','Телосложения Сл 15','значение её Харизмы уменьшается на 1d6','этой карги на 24 часа');assert.doesNotMatch(selected(3078).russian,/хиты|психической энергией/);
const join=selected(3043);for(const mutate of [x=>{x.slug='my-homebrew'},x=>{x.russian=x.russian.replace('Восемь малых','Четыре малых')},x=>{x.russian=x.russian.replace('одного старшего','одного среднего')},x=>{x.russian=x.russian.split('\n').slice(0,-1).join('\n')},x=>{x.russian=x.russian.replace('одновременно использовать','по очереди использовать')},x=>{x.sourceFormattingRepair.rawEnglish+=' My own rule.';x.sourceFormattingRepair.rawSha256=hash(x.sourceFormattingRepair.rawEnglish)},x=>{x.russian=x.russian+'\n- Лишний вариант.'}]){const changed=structuredClone(join);mutate(changed);assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}
assert.equal(review.exactDuplicateOwners.length,4);for(const reuse of review.exactDuplicateOwners){const row=selected(reuse.sourceIndex),prior=registry[reuse.sourceRegistryKey].abilities[row.ability+'\0'+row.english];assert.equal(reuse.targetRegistryKey,row.registryKey);assert.equal(reuse.sourceSha256,row.sourceSha256);assert.equal(reuse.russianSha256,row.russianSha256);assert.deepEqual(prior,{name:row.russianName,desc:row.russian});}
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
