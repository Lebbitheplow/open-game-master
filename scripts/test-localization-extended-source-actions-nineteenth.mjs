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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-nineteenth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 29);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 19);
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
has(784,'числу Костей Хитов','1 час','преимущественно целый труп');assert.doesNotMatch(selected(784).russian,/показател.*опасности|7 дней/);
has(785,'5 футов','менее 7 дней','удвоенному показателю опасности','или другая буда');assert.doesNotMatch(selected(785).russian,/Костей Хитов|вернуть к жизни/);
has(786,'Несогласное существо','Ловкости со Сл 15','кроме буды или гиены','начинающее свой ход','Телосложения со Сл 15','на 1 минуту','или эффект на нём оканчивается','24 часа','7 дней','Высшее восстановление');
has(787,'обе атаки попадают','Среднего или меньшего размера','Сл высвобождения 13','цель опутана');
has(788,'канализационной чумой','через 1d4 дней','половину обычного количества хитов','не восстанавливает хиты по окончании продолжительного отдыха','При провале','уменьшается на 1','ниже 1');
has(789,'одну атаку Ложноножкой из центрального ствола','по одной атаке Ложноножкой за каждое своё скопление','ствола или любого скопления','досягаемости от места');
has(790,'Интеллекта со Сл 15','21 (6d6) урона ядом','до конца своего следующего хода','уменьшает урон вдвое');assert.doesNotMatch(selected(790).russian,/Телосложения/);
has(791,'под водой','2d4 гигантских крабов','2 существа','1 рой пираний','1d4 раундов','телепатическим приказам','бонусным действием');
has(792,'цель — зверь','Слияние со зверем');has(793,'Среднего или меньшего размера','только одно существо');
has(794,'удерживает в захвате','Если атака попадает','захват оканчивается','полное укрытие','в начале каждого своего хода','проверке Силы (Атлетика) со Сл 13','5 футов','только одно существо');assert.doesNotMatch(selected(794).russian,/спасбросок/);
has(795,'Сл высвобождения 9','автоматически попадает атакой Укусом');has(796,'не может атаковать','в начале каждого его хода','9 (2d6 + 2)');assert.doesNotMatch(selected(796).russian,/Сл высвобождения|автоматически попадает/);
has(797,'дистанция 60 футов','отравлена и ослеплена до конца');has(799,'которое матка видит','паука Ленга в пределах 5 футов','Вместо неё');
has(800,'две атаки Копьём из ветви','его скакун','рукопашную атаку оружием');
has(801,'три атаки Мистическим посохом или Мистическим выбросом','одну из атак','Колдовства');
has(802,'30-футовым конусом','300 футов','Ловкости со Сл 13','урона звуком','оглохшим на 1 минуту');assert.doesNotMatch(selected(802).russian,/Телосложения/);
has(803,'Телосложения со Сл 13 от яда','1d2 урона Силе','ещё 1d2 Силы','автоматически через 4 раунда','Вся потерянная Сила');assert.doesNotMatch(selected(803).russian,/дистанция 20|станет отравленной/);
has(804,'дистанция 20/60 футов','отравленной на 1 минуту');assert.doesNotMatch(selected(804).russian,/урона Силе|4 раунда/);
for(const i of[805,806])has(i,'застигнутое врасплох или не видящее багбира');
has(807,'12 (2d8+3) колющего','4 (1d8) колющего','Телосложения со Сл 13','ошеломлённой до конца');
has(808,'11 (2d6+4)','7 (1d6+4)');has(809,'две атаки Шипованной дубинкой','одну атаку Ударом щитом','три атаки Метательным копьём');
has(810,'10 (2d6+3)','5 (1d6+2)');has(811,'превратить этот промах в попадание');assert.doesNotMatch(selected(811).russian,/переброс|новый бросок/);
has(812,'четыре атаки Когтем','две атаки Когтем и одну атаку Укусом','две атаки Когтем и одну атаку Рогами','одну атаку Укусом и одну атаку Рогами');has(813,'Сл высвобождения 15','до 2 противников Среднего размера');assert.ok(!selected(798));
for(const dependency of review.existingDependencies)assert.deepEqual(registry[dependency.registryKey].abilities[dependency.sourceTitle+'\0'+dependency.english],{name:dependency.russianName,desc:dependency.russian});
for(const ref of review.sourceReferences){assert.equal(selected(ref.fromSourceIndex).registryKey,selected(ref.toSourceIndex).registryKey);assert.ok(selected(ref.fromSourceIndex).russian.includes(ref.russianSurface));}
let negativeSources=0,formatNegativeCases=0;
for(const row of review.entries){
 const section=/^printed\.(\w+)\[/.exec(row.field)[1];
 for(const source of[undefined,{name:'Captain_Willow',document:row.sourceTitle},{name:row.name,document:'My authored notebook'}]){
  const block={source,traits:[],actions:[],bonus:[],reactions:[],legendary:[]};block[section].push({name:row.ability,desc:row.english,engine:row.sourceEngine});assert.strictEqual(printedBlockDisplay(block,'ru'),block);negativeSources++;
 }
 if(row.sourceFormattingRepair)for(const change of[
  r=>{r.document='my-source';},r=>{r.slug='my-creature';},r=>{r.sourceFormattingRepair.rawSha256='0'.repeat(64);},r=>{r.russian=r.russian.replaceAll('\n',' ');},r=>{r.russian=r.russian.replace(/\d/,digit=>String((+digit+1)%10));},
 ]){const changed=structuredClone(row);change(changed);assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegativeCases++;}
}
assert.equal(formatNegativeCases,0);
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,formatNegativeCases,restoredChoiceLists:0,restoredChoiceItems:0,existingDependencies:review.existingDependencies.length,sourceSpecificRulesPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
