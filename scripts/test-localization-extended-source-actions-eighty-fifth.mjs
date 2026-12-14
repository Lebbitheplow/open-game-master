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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighty-fifth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 43);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 34);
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
assert.equal(review.existingDependencies.length,11);const formatNegatives=0;
has(3358,'две атаки копытами и одну атаку Рогом Пустоты');for(const i of [3359,3360])has(i,'Телосложения Сл 13','подавляющей порчей');has(3359,'8 (1d8+4)');has(3360,'18 (4d8)','не заражается');has(3361,'один магический или немагический','3-го уровня или выше');has(3363,'Как у никтли','6-го уровня или выше');
has(3362,'21 (6d6)','10 (3d6)','Телосложения Сл 16','42 (12d6)','ослеплённым на 1 минуту','в конце каждого своего хода');
has(3364,'три атаки Хватающей ветвью или Камнем','Одну атаку','Швырка');has(3365,'50 фт.','Сл высвобождения 16','опутана','4 (1d8)','в начале каждого своего хода','ту же Хватающую ветвь против другой цели');
has(3366,'Среднего или меньшего','60 футов в случайном направлении','3 (1d6)','за каждые 10 футов','Ловкости Сл 16','такой же урон');
has(3367,'Ударом щупальцами или Плевком кислотой');has(3368,'9 (2d6+2)','ещё 3 (1d6)','в начале своего следующего хода');has(3369,'сопротивление дробящему, колющему и рубящему урону от немагических атак','не может совершать атаки','не может использовать Кислотную отрыжку');has(3370,'получает дробящий урон','Ловкости Сл 13','3 (1d6)');
has(3371,'две атаки укусом либо одну атаку укусом и одну атаку Сдавливанием');has(3372,'Телосложения Сл 15','5 (2d4) колющего','в начале каждого своего хода','Любое существо может действием','проверке Мудрости (Медицина) Сл 12','магическое лечение');has(3373,'21 (6d6)','Ловкости Сл 15','с лавой или находиться в пределах 5 футов');
has(3374,'Среднего или большего','электричеством или рубящего','не менее 10 хитов','половине хитов исходного с округлением вниз','на одну категорию размера меньше');
has(3375,'Среднего или меньшего','Сл высвобождения 11','против другой цели');assert.doesNotMatch(selected(3375).russian,/опутана/);has(3377,'Огромного или меньшего','Сл высвобождения 13','опутана','не более двух существ');has(3378,'Среднего или меньшего','Силы Сл 13','7 (2d6)');
for(const i of [3376,3379])has(i,'видимое осьминогу','причиняет ему урон','если находится под водой','до конца следующего хода осьминога','сильное течение','до своей скорости плавания','Если он делает это','немедленно отпускает');has(3376,'радиусом 5 футов');has(3379,'радиусом 20 футов');
has(3380,'Телосложения Сл 13','временно','за его пределами она оканчивается в конце хода','заклинание лечения','заклинания восстановления её не оканчивают','снова становится целью','навсегда слепнет','1d8 колющего урона','24 часа','с 50 хитами или меньше не может');
has(3381,'Смятение или Удержание личности','Харизмы Сл 14','отводящие глаза или слепые','1d4 раунда');
has(3382,'обе атаки попадают по одному','Силы Сл 13','один её глаз','не более половины','броски атаки и проверки Мудрости (Внимательность)','более половины','побеждённого роя','Мудрости (Медицина) Сл 12','1 часа после потери глаза');has(3383,'18 (4d8)','9 (2d8)','0 фт.');
has(3384,'Харизмы Сл 13','21 (6d6)','до конца своего следующего хода','недееспособно','когда перемещается, движется в случайном направлении');assert.doesNotMatch(selected(3384).russian,/должно переместиться|обязано двигаться/);
has(3385,'за каждый имеющийся у них кишечный аркан','затем используют Подтягивание');has(3386,'Сл высвобождения 13','тот же кишечный аркан против другой цели');has(3387,'две атаки Кулаком либо три атаки Метанием кирпича','обе атаки','Среднего или меньшего','Силы Сл 13');has(3388,'15-футовым','14 (4d6)','Ловкости Сл 13','не становится ослеплённым');
has(3389,'проверку Силы (Запугивание)','равен броску атаки или выше','перебросить атаку и использовать меньший из двух результатов');assert.doesNotMatch(selected(3389).russian,/с помехой|Харизмы/);has(3390,'не более двух','Телосложения Сл 16','22 (5d8)');assert.doesNotMatch(selected(3390).russian,/половину/);has(3391,'промахивается','рукопашной атакой','Ловкости Сл 16');
has(3392,'13 (2d8+4)','15 (2d10+4)','двумя руками, плюс 4 (1d8)');has(3393,'магический предмет','60 футов','Харизмы Сл 15','1 минуты','в зависимости от его типа');has(3393,'в разделе «Проклятия ремесленника»');
has(3395,'Сл высвобождения 14','не может захватить другую цель');has(3396,'15 (2d10 + 4)','восстанавливает хиты','причинённому урону');has(3397,'попадает атакой оружием видимое ему существо','КД на 2 против этой атаки','Если из-за этого атака промахивается','по схваченному существу');has(3398,'Ловкости Сл 14','14 (4d6)','После этого сама груда плоти получает 10 (3d6)');
has(3399,'не более трёх','дружественных','реакцией','половины своей скорости','одну рукопашную атаку оружием','5 (2d4) временных хитов на 1 минуту','Интеллекта 10 или выше');has(3400,'17 (2d12 + 4)','10 (1d12 + 4)','Маленьком или Среднем','попадает дубиной по цели или касается','с использованием ячейки 3-го уровня или ниже');has(3401,'не расходуя магию свитка');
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
