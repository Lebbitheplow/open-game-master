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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighty-eighth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 41);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 32);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 19);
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
assert.equal(review.existingDependencies.length,19);const formatNegatives=0;
has(3491,'проверки характеристик и спасброски','до конца его следующего хода','бонусным действием высвободиться');
has(3492,'заменить обе атаки Щупальцем');has(3493,'Телосложения Сл 15','По прошествии каждых 24 часов','максимум хитов уменьшается на 5 (1d10)','При успехе болезнь излечивается','продолжительный отдых после излечения');
has(3494,'Силы Сл 15','14 (4d6)','ошеломлено до конца своего следующего хода','половину урона');
has(3495,'Ловкости Сл 17','18 (4d8)','отравленной на 1 минуту','броски атаки и проверки характеристик');
has(3497,'120 футов','осознающее его присутствие','Мудрости Сл 15','недееспособным на 1 минуту','на следующие 24 часа');has(3499,'включая урон атаки, вызвавшей эту реакцию');
has(3505,'Телосложения Сл 15','теряет сознание','10 минут','пробуждение не оканчивает отравление');has(3506,'300 футов','очарована','Рывок','провоцированных атак','каждый раз, когда получает урон от чего-либо, кроме гарпии','перед входом в опасную местность','в конце каждого своего хода');
has(3507,'с помехой');assert.doesNotMatch(selected(3507).russian,/состояни[ея] Испуганный/);
has(3509,'обе атаки','Среднего или меньшего','Сл высвобождения 15');has(3510,'20 футов','впервые входит','Силы Сл 15','18 (4d8)','половину урона');
has(3512,'теряет сознание до окончания песни','просыпается, если получает урон','Цель, преуспевшая в спасброске','24 часа');assert.doesNotMatch(selected(3512).russian,/очарован|провоцированных атак/);
has(3513,'15 футов','поддерживает концентрацию','10 минут','2-го уровня или ниже');
has(3516,'Харизмы Сл 18','Ослеплённый, Ошеломлённый и Оглохший','в конце каждого своего хода');
has(3518,'Мудрости Сл 18','парализована','В конце следующего хода лича договора','не является исчадием','55 (10d10)','ещё в одном спасброске','испугана');
has(3523,'не полные хиты','не является Конструктом или Нежитью','Телосложения Сл 18','22 (4d10)','половине причинённого урона','максимум хитов до 0');
has(3524,'1 день','устным приказам','самоубийственный приказ','24 часа');
has(3525,'2d4 дретчей, 1d4 бесов или 1 бородатого дьявола','1d4 раунда','1 час','бонусным действием');
has(3529,'22 (4d10)','спасброске Харизмы Сл 15','недееспособна и опутана','половину этого урона','хиты поверхности уменьшаются до 0','20 или больше урона','в конце этого хода','всех захваченных');
has(3531,'10 футов перемещения','100 футов от 1-го','5 футов от 2-го','Большого или большего','3 согласных');
has(3533,'Среднего или меньшего','18 (4d8)','не более трёх','20 или больше урона','Телосложения Сл 16 в конце этого хода','10 футов','15 футов перемещения');
has(3534,'обе атаки попадают по одной цели','Телосложения Сл 13','парализована на 1 минуту','в конце каждого своего хода');
has(3537,'недееспособна на 1 раунд');assert.doesNotMatch(selected(3537).russian,/ошеломл/);has(3539,'15 футов','не вызывая провоцированных атак');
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
