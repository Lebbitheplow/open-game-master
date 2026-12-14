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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-tenth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 45);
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
const selected = index => review.entries.find(row => row.sourceIndex === index);
const has=(index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`);};
has(381,'скорость уменьшается до 0','парализованным','24 часа');assert.doesNotMatch(selected(381).russian,/испуган/);
for(const i of [382,385])has(i,'Нежить автоматически проваливает','излучением вместо холода');
has(382,'120 футов и шириной 10','66 (12d10)','Ловкости со Сл 22');has(385,'30 футов и шириной 5','44 (8d10)','Ловкости со Сл 15');
for(const i of [383,386])has(i,'восьми соприкасающихся','мёртвых или бестелесных','не может','изгнать несогласное');
has(384,'не провоцируя атаки');has(387,'опутанное аннелидастом, автоматически преуспевает');
has(388,'Большого или меньшего','пока делит пространство','выбранное им свободное пространство','проверке Силы со Сл 17','хотя бы 20 футов','с помехой');has(389,'опутанного им существа');
has(390,'теряет 5 (1d6 + 2) хитов от потери крови','20 хитов крови','включая саму цель','проверке Силы со Сл 13');assert.doesNotMatch(selected(390).russian,/некротич/);
has(391,'кроме анубианов','оканчивает там свой ход','оканчивает ход внутри','скорость уменьшается до 5 футов','не может использовать Песчаный шаг');assert.doesNotMatch(selected(391).russian,/начинающее свой ход|бонусным действием/);
has(392,'окончит бурю бонусным действием','начинающее свой ход','Пока существо опутано','в начале каждого своего хода');assert.doesNotMatch(selected(392).russian,/кроме анубианов|скорость уменьшается/);
has(393,'в пространстве назначения есть песок','Скрыться','пока действует Хабуб');assert.doesNotMatch(selected(393).russian,/Засада/);
has(394,'Огненное дыхание','Водяное дыхание','45 (10d8)','38 (11d6)');has(395,'от обеих точек','только один раз');
has(396,'гигантскую обезьяну','50-процентный шанс');has(398,'1d4 обезьян','Исчадиями','через 1d4 раунда','на 1 час','бонусным действием');assert.doesNotMatch(selected(398).russian,/гигантск/);
has(399,'действие, чтобы протереть глаза');has(401,'бросьте d12');
has(402,'Среднего или меньшего','не может схватить другое');has(403,'Большого или меньшего','два кулака','каждый из которых');
has(405,'безошибочно','до 3 существ','3 (1d4 + 1)');
assert.equal(selected(406).ability,'Shield (1st-Level; V');assert.equal(selected(406).sourceTitleRecovery.fullEnglishTitle,'Shield (1st-Level; V, S)');assert.equal(selected(406).sourceTitleRecovery.page,3);assert.equal(selected(406).russianName,'Щит (1-й уровень; В, С)');has(406,'спровоцировавшей реакцию атаки','иммунитет к Волшебной стреле','до начала его следующего хода');
has(407,'пожилого мага-самоучки');assert.equal(selected(407).field,'printed.reactions[1]');assert.equal(selected(407).sourceEngine,'text');
has(408,'проверку Силы','КД 12; 8 хитов','иммунитет к дробящему');has(409,'урон ядом уменьшает хиты цели до 0','стабильной','даже после восстановления','парализована');
has(410,'максимум хитов','за каждые прошедшие 24 часа','немедленно превращается');
has(411,'провалившее этот спасбросок','Телосложения со Сл 22','бонусным действием','2 минут','пяти роёв');
has(414,'Отделение лоз');has(415,'в начале каждого хода арборцита','с преимуществом','до двух существ');
has(416,'кроме носителя','включая дополнительные заговоры и ячейки','проверка Силы не требуется','за каждый уровень заклинателя');has(417,'автоматически отсоединяется');
has(418,'четыре раза','заговор');has(419,'до начала своего следующего хода');assert.doesNotMatch(selected(419).russian,/хода мастера/);
has(420,'не перемещается вместе','5-го уровня или ниже','ячейка более высокого уровня');has(421,'на том же плане существования');
has(422,'100 футах прямо над собой','кроме самого мастера клинка','четыре пылающих обломка','только один раз');
has(423,'150 хитов','потрясённым','повторяет спасбросок');assert.doesNotMatch(selected(423).russian,/спасбросок Телосложения|спасбросок Мудрости|Сл 19/);
has(424,'49 (14d6) урона огнём и 49 (14d6) дробящего','Существа и предметы','в пределах 1 мили','только один раз');assert.doesNotMatch(selected(424).russian,/20d6/);
for(const dependency of review.existingDependencies){
 assert.deepEqual(registry[dependency.registryKey].abilities[dependency.sourceTitle+'\0'+dependency.english],{name:dependency.russianName,desc:dependency.russian});
}
for(const ref of review.sourceReferences){
 assert.equal(selected(ref.fromSourceIndex).registryKey,selected(ref.toSourceIndex).registryKey);
 assert.ok(selected(ref.fromSourceIndex).russian.includes(ref.russianSurface));
}
let negativeSources=0;
for(const row of review.entries){
 const section=/^printed\.(\w+)\[/.exec(row.field)[1];
 for(const source of [undefined,{name:'Captain_Willow',document:row.sourceTitle},{name:row.name,document:'My authored notebook'}]){
  const block={source,traits:[],actions:[],bonus:[],reactions:[],legendary:[]};
  block[section].push({name:row.ability,desc:row.english,engine:row.sourceEngine});
  assert.strictEqual(printedBlockDisplay(block,'ru'),block);negativeSources++;
 }
}
let duplicateSourceFields=0;
if(getEntryDetail)for(const row of review.entries){
 const entry=getEntryDetail('monsters',row.slug),actual=printedBlockOf(entry.data,entry.data.actions??[],entry.data.special_abilities??[],entry.data.bonus_actions??[]);actual.source={name:entry.name,document:entry.document};
 for(const duplicate of row.sourceDuplicateFields??[]){
  const field=/^printed\.(\w+)\[(\d+)\]$/.exec(duplicate.field),raw=actual[field[1]][+field[2]];
  assert.equal(raw.name,row.ability);assert.equal(raw.desc,row.english);assert.equal(raw.engine,duplicate.sourceEngine);
  const shown=printedBlockDisplay(actual,'ru')[field[1]][+field[2]];assert.equal(shown.name,row.russianName);assert.equal(shown.desc,row.russian);assert.equal(shown.engine,duplicate.sourceEngine);duplicateSourceFields++;
 }
}
let formatNegativeCases=0;
for(const row of review.entries.filter(row=>row.sourceFormattingRepair)){
 for(const change of [r=>{r.document='my-source';},r=>{r.slug='my-creature';},r=>{r.sourceFormattingRepair.rawSha256='0'.repeat(64);},r=>{r.russian=r.russian.replaceAll('\n\n',' ');},r=>{r.russian=r.russian.replace(/\d/,digit=>String((+digit+1)%10));}]){
  const changed=structuredClone(row);change(changed);assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegativeCases++;
 }
}
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,duplicateSourceFields,formatNegativeCases,existingDependencies:review.existingDependencies.length,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
