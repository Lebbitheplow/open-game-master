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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninety-first-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 34);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 27);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 20);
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
  const allowedTitles=row.sourceIndex===3624?['Tome of Beasts 2','Tome of Beasts 3']:[];assert.deepEqual(row.preservedPublicationTitles??[],allowedTitles);let prose=row.russian;
  for(const title of allowedTitles){assert.ok(row.english.includes(title)&&row.russian.includes(title));assert.equal(row.russian.split(title).length,2);prose=prose.replaceAll(title,'');}
  assert.doesNotMatch(prose.replace(/\b\d*d\d+\b/gi, ""), /[A-Za-z]{3,}/);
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
const rain=selected(3632),memory=selected(3640);for(const [row,mutate]of [[rain,x=>{x.russian=x.russian.split('\n* **Губительный дождь.**')[0]}],[rain,x=>{x.russian=x.russian.replace('**Восстанавливающий дождь.**','**Губительный дождь.**')}],[memory,x=>{x.russian=x.russian.split('\n| 4 |')[0]}],[memory,x=>{x.russian=x.russian.replace('| 2 |','| 3 |')}],[memory,x=>{x.russian=x.russian.replace('Интеллекта Сл 17','Интеллекта Сл 18')}],[memory,x=>{x.sourceFormattingRepair.rawSha256='0'.repeat(64)}]]){const changed=structuredClone(row);mutate(changed);assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}
has(3617,'Телосложения Сл 13','половине причинённого урона');has(3618,'концентрацию','не оставляет физических следов','только магией','два образа, два звука или один звук и один образ');
has(3622,'обе атаки попадают по одной цели','Телосложения Сл 15','Слизистая чума','половину урона и не заражается');
has(3624,'3d6 мефитов','2 ледяных элементалей','1 элементаля камнепада','в начале её следующего хода','1 час','бонусным действием','сумма их показателей опасности не превышает 10');has(3625,'иммунитет','в том числе к урону, вызвавшему эту реакцию');
has(3632,'не являющееся Конструктом или Нежитью','27 (5d10) хитов','труднопроходимой местностью','27 (5d10) урона кислотой и 27 (5d10) урона огнём','Ловкости Сл 18','5 (1d10) урона кислотой и 5 (1d10) урона огнём','действием не соскребёт или не смоет');
has(3633,'10 (4d4) урона ядом','1d4 раунда','половину урона ядом','спасброски с помехой');assert.doesNotMatch(selected(3633).russian,/очарован/);has(3634,'Харизмы Сл 11','ошеломлено до конца своего следующего хода');has(3635,'радиусом 10 футов','1 минуту','10 миль в час');
has(3636,'автоматически попадает','20 футов назад','Ловкости Сл 15','первоначально','1d12 дней','захватывает его тело','лишь один раз в день','двух разных','при каждом попадании');
has(3639,'Если цель видит вампира','Мудрости Сл 17','скорость уменьшается до 0','в конце каждого своего хода','другое существо действием');
has(3640,'Интеллекта Сл 17','18 (4d8)','равном причинённому урону','погребённый в земле','следующей ночью','Отродье вампира','Высшим восстановлением','помехой проверки с одним случайным навыком или инструментом','ещё один навык или инструмент','ещё одного союзника','первый бросок атаки в каждый ход','первый бросок атаки против неё в каждый ход');assert.doesNotMatch(selected(3640).russian,/теряет владение|половине причинённого/);
has(3641,'2d4 чернильников или 1 рой бумажных големов','1d4 раунда','1 час','бонусным действием');
has(3648,'Ловкости Сл 19','21 (6d6)','30 или больше урона','Телосложения Сл 21 в конце этого хода','10 футов','20 футов перемещения');assert.equal((selected(3648).russian.match(/<br>/g)??[]).length,1);
has(3649,'Силы Сл 19','54 (12d8)','ошеломлено до конца своего следующего хода');has(3650,'хотя бы одно','9 (2d8)','4 (1d8) за каждое существо','максимума 10d8');
has(3651,'1d8 хитов','4d8','другой гноящийся шатун','целые кости','Аморфность на 1 минуту');has(3652,'2d6 пиявок-нежити','1 урон некротической энергией за каждую пиявку','столько же временных хитов','1d3','соседнем союзнике');
has(3653,'15-футовым конусом','Ловкости Сл 13','7 (2d6) колющего урона и 7 (2d6) урона ядом','отравлено на 1 минуту','половину урона');assert.doesNotMatch(selected(3653).russian,/1d3|2d6 пиявок|временных хитов/);
has(3654,'обеими атаками','Среднего или меньшего','Сл высвобождения 16','7 (2d6)','начале каждого своего хода','только одно существо');has(3655,'52 (8d12) зм','исключая медь','половине этой стоимости','Поглощённый металл уничтожается');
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
