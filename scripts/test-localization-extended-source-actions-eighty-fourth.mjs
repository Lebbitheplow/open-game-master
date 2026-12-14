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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighty-fourth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 43);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 30);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 14);
assert.equal(new Set(review.entries.map(row => row.document)).size, 2);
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
assert.equal(review.existingDependencies.length,22);const formatNegatives=0;
has(3314,'две атаки ударом','Бросок обломков');has(3315,'27 (4d10 + 5)','Силы Сл 16','падает ничком');has(3316,'Большого или меньшего','60 футов в случайном направлении','3 (1d6)','за каждые 10 футов','Ловкости Сл 16','такой же урон и падает ничком');
has(3317,'Силы Сл 16','ослеплено и опутано','21 (6d6)','в начале каждого хода нот-норрена','30 урона за один ход','Телосложения Сл 18','выпускает всех существ','10 футов','в груду зубов');
has(3318,'три атаки булавой или Божественным разрядом','Одну атаку','Колдовства');has(3319,'4 (1d6+1)','9 (2d8)','или излучением по выбору');has(3320,'видит или слышит','28 (8d6) урона излучением','Мудрости Сл 15','половину');assert.doesNotMatch(selected(3320).russian,/показатель опасности|изгон/);
has(3321,'Кератиновым клинком или Костяным осколком','обе атаки попадают по одной цели','7 (2d6)');has(3322,'две атаки Коротким мечом и одну атаку кинжалом','три атаки Психическим выбросом','Судорожного вдоха');
has(3323,'16 (4d6+2)','сейчас задыхается из-за Судорожного вдоха','вместо этого причинить ей 1 урон');
has(3324,'последней минуты','14 (4d6)','считает, что задыхается','не может говорить','Мудрости Сл 15','не считает, что задыхается','В начале каждого своего хода','с начала своего предыдущего хода','проваливает три таких спасброска, прежде чем преуспеет в трёх','на 1 час','нормально дышать','прекращает совершать эти спасброски','При третьем успешном спасброске');assert.doesNotMatch(selected(3324).russian,/три подряд|последовательных/);
has(3325,'три атаки Психическим ударом','два Психических удара','Интеллекта Сл 16','до конца своего следующего хода');has(3326,'31 (9d6)','Интеллекта Сл 16','отравленным на 1 минуту','в конце каждого своего хода');assert.doesNotMatch(selected(3326).russian,/Телосложения/);
const reused=review.existingDependencies.filter(x=>x.identicalSourceTokensAndApprovedRussianReused);assert.equal(reused.length,1);assert.equal(reused[0].sourceIndex,3327);assert.equal(selected(3327).russian,reused[0].russian);assert.deepEqual(selected(3327).english.match(/[A-Za-z]+|\d+/g),reused[0].english.match(/[A-Za-z]+|\d+/g));has(3327,'без компонентов','Харизма','16','рука невидима','По 3 раза в день каждое','По 1 разу в день каждое');
has(3328,'немагическое оружие','Мудрости Сл 16','половину обычного урона','броски атаки этим оружием с помехой','Починка','короткий отдых','подходящими инструментами');has(3329,'выбирает его целью','меняется местами','дружественным','5 футов','вместо психофанта');
has(3330,'Боевой клич','три атаки Длинным мечом либо две атаки Длинным мечом и использует Колдовство','две атаки','Телосложения Сл 16','до конца своего следующего хода');has(3331,'8 (1d8+4)','9 (1d10+4)','2 руками','13 (3d8)');
has(3332,'в пределах 30 от командира (единица расстояния в оригинале не указана)','Мудрости Сл 16','на 1 минуту','дружественное существо в пределах 30 футов','следующий бросок атаки до начала следующего хода командира');
has(3333,'атакой оружием','5 (1d10) временных хитов');assert.doesNotMatch(selected(3333).russian,/10 футов|восстанавливает/);
has(3334,'3 атаки Божественным всплеском','1 атаку Ослепляющим жезлом и 2 атаки Божественным всплеском','Одну атаку');has(3335,'Телосложения Сл 17','ослеплённой и оглохшей до конца своего следующего хода');has(3336,'Рукопашная или дальнобойная атака заклинанием','23 (4d8+5)','или излучением по выбору');has(3337,'знает о его присутствии','Мудрости Сл 17','бонусные действия и реакции до начала следующего хода слуги');assert.doesNotMatch(selected(3337).russian,/недееспособ/);
has(3339,'Коротким мечом или пращой','есть ручной арбалет; отдельной атаки пращой нет');has(3340,'неограниченно','Фокусы и Невидимый слуга','без материальных компонентов','Мудрость');
has(3341,'атакой оружием','Телосложения Сл 13','5 (2d4)','половину');has(3342,'одну атаку ударом и две атаки Коротким мечом','две атаки Выстрелом шипом');has(3343,'15 (2d8+6)','Телосложения Сл 15','14 (4d6)','отравленной на 1 минуту','в конце каждого своего хода');
has(3344,'урон от дальнобойной атаки','5 футов','сильно заслонённой','в начале следующего хода дуэлянта');
has(3345,'две атаки Коротким мечом и одну атаку кинжалом','Одну атаку','Колдовства');has(3346,'Быструю речь','три атаки рапирой или Колкостью','Одну атаку');has(3347,'Харизмы Сл 15','следующий спасбросок Мудрости до конца следующего хода капитана');has(3348,'проваливает бросок атаки, проверку характеристики или спасбросок','заставить его перебросить кость','обязана использовать новый результат');assert.doesNotMatch(selected(3348).russian,/с преимуществом/);
has(3349,'Стихийным всплеском или кинжалом','Одну атаку');for(const i of [3350,3351])has(i,'кислотой, холодом, огнём, электричеством или звуком по выбору колдуна');has(3352,'с преимуществом следующую атаку Стихийным всплеском','до конца своего следующего хода','урон того же типа');
has(3353,'три атаки Воздушным оружием','две атаки','Силы Сл 15','15 футов');has(3354,'атака оружием','дистанция выбранного оружия','12 (2d6+5)','дробящего, рубящего или колющего');has(3355,'Телосложения Сл 15','немедленно начинает задыхаться на 1 минуту или до потери сознания','в конце каждого своего хода');assert.doesNotMatch(selected(3355).russian,/считает, что/);
has(3356,'не более 5','60 футов от себя','60 футов за раунд','1 минуты','не получает урона от падения','на ноги');has(3357,'15 футов','половины своей скорости полёта');assert.doesNotMatch(selected(3357).russian,/не провоцируя/);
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
