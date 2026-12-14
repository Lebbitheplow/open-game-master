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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirtieth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 35);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 27);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 18);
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
    assert.equal(printedBlockDisplay(actual, "ru")[field[1]].filter(item => item.name === row.russianName && item.desc === row.russian).length, 1, "Every reviewed complete source field appears once");
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
const selected=index=>review.entries.find(row=>row.sourceIndex===index);
const has=(index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`);};
has(1239,'9 (2d8) дробящего','7 (2d6) урона огнём','до 15 футов','Силы со Сл 19','предотвращает отталкивание и сбивание с ног');
has(1240,'половины своей скорости полёта','по пути','одну атаку Хвостом','сбрасывается в конце перемещения','обычный урон от падения');
has(1241,'Среднего или меньшего размера','Сл высвобождения 13','в пределах 5 футов','цель опутана','против другой цели');
has(1242,'атаки Шарнирной пастью'.replace('атаки','атаку'),'цели Среднего или меньшего размера','При попадании','захват оканчивается','7 (2d6) урона кислотой','только 1','5 футов перемещения');assert.doesNotMatch(selected(1242).russian,/20 урона|спасбросок Телосложения/);
has(1244,'превращается в пепел','через 24 часа','в виде тени','пепел не окропят святой водой','Тень не находится под контролем','помогает ему, когда может');
has(1246,'20 футов','цель'.replace('цель','Цель')+' на Материальном плане','Эфирный сдвиг');
assert.ok(selected(1247).russianName.includes('при окровавленности'));has(1247,'31 (9d6) некротического','до 0','умирает','останется на Эфирном плане на 24 часа','новое существо «Пальцы мертвеца»');
has(1251,'которую видит','в пределах 10 футов от этой точки','28 (8d6) колющего','не становится ослеплённым','в конце каждого своего хода');
has(1253,'против каждой цели','пространствах');has(1254,'каждая цель','22 (6d6 + 1)','11 (3d6 + 1)','1d4 раунда','уменьшает урон ядом вдвое');
has(1255,'Среднего или меньшего размера','опутана, ослеплена и не может дышать','автоматически попадать','против другой цели');assert.doesNotMatch(selected(1255).russian,/автоматически совершать атаку/);
has(1256,'скорости этого существа','один безоружный удар','выбирает направление перемещения и цель атаки','может использовать свою реакцию','при таком перемещении и атаке не считается ослеплённым или опутанным');assert.doesNotMatch(selected(1256).russian,/должно использовать.*реакцию|тратит свою реакцию/);
has(1257,'провалившие этот спасбросок на 5 или больше','число лет, равное половине полученного урона');
has(1258,'2 (1d4) урона электричеством','4 (1d8) урона ядом','Яда сновидений');has(1259,'15/30','9 (2d8)','Яд сновидений');
has(1260,'болезнь не будет вылечена','Каждые 24 часа','максимум хитов на 5 (2d4)','продолжительный отдых после излечения болезни','до 0');
has(1261,'двух 15-футовых конусах','оглохшим до конца своего следующего хода','только один спасбросок с помехой');
has(1262,'Харизмы со Сл 15','до конца своего следующего хода','против всех существ, кроме этого рыцаря');assert.doesNotMatch(selected(1262).russian,/испуган|очарован|не может отойти/);
has(1263,'Гуманоида до 0','он может поглотить','Мудрости со Сл 15','в мече рыцаря смерти','на 1 минуту','<br>','уничтожен окончательно');
has(1264,'одно существо','21 (6d6)','10 (3d6)','Телосложения со Сл 12','до конца своего следующего хода');assert.doesNotMatch(selected(1264).russian,/1d4 раунда|6d6 \+ 1/);
has(1266,'видит в пределах 5 футов','отравлена на 3 раунда','10 (4d4)','в начале каждого своего хода','в конце каждого своего хода');
has(1267,'отравлена и без сознания на 1 минуту','Существо просыпается','другое существо действием расталкивает');assert.doesNotMatch(selected(1267).russian,/эффект оканчивается|перестаёт быть отравлен/);
has(1268,'Выброс спор','две атаки Покрытым спорами кулаком');
has(1271,'хиты которого опустились до 0','Телосложения со Сл 13','немедленно умирает','Речь смерти','с помехой');
has(1273,'9 (2d8) некротического','Если некротический урон','отравлена на 1 час','даже если восстановит хиты','она парализована');assert.doesNotMatch(selected(1273).russian,/без сознания/);
has(1274,'3 (1d6) некротического урона каждый раунд','проверку Силы со Сл 14','через 24 часа','паутинного зомби','его тело не будет уничтожено','двенадцати паутинных зомби');assert.doesNotMatch(selected(1274).russian,/в начале каждого.*хода/);
has(1275,'36 (7d8 + 5)','максимум хитов','до 0');
has(1276,'погибшего насильственной смертью менее 1 минуты назад','в виде призрака','ближайшем свободном пространстве','не более пяти призраков');assert.doesNotMatch(selected(1276).russian,/которого видит/);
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
