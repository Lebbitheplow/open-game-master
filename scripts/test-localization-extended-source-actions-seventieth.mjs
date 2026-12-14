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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventieth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 36);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 28);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 19);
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
assert.equal(review.existingDependencies.length,7);let formatNegatives=0;
has(2781,'Харизмы Сл 13','очарованной до конца своего следующего хода','проклятой на 1 час','спасброски Мудрости и все проверки характеристик');
has(2782,'лежащее ничком','не являющееся конструктом или нежитью','не может атаковать','цель теряет 3 (1d4+1) хита','не расходуя своего перемещения','поглотив плоть на 6 хитов','Мудрости (Медицина) Сл 11');
has(2783,'по прямой','не провоцируя атаки','до начала следующего хода миксины','впервые за ход','Ловкости Сл 11');
has(2784,'четыре атаки ударом','дважды использовать Бросок лавы');
has(2785,'21 (6d6)','Ловкости Сл 19','в начале своего следующего хода','10 (3d6)');
has(2786,'Телосложения Сл 19','21 (6d6) дробящего урона и 21 (6d6) урона огнём','не становится отравленным','до конца его следующего хода','10 миль в час');
has(2787,'Ловкости Сл 13','10 (3d6) урона излучением','не становится ослеплённым','в конце каждого своего хода');
has(2788,'Язва и любое существо, схваченное её Уздой жизни','восстанавливают хиты','причинённого урона некротической энергией');
has(2789,'13 (3d8) урона некротической энергией','получают по 13 (3d8) временных хитов');
has(2790,'не прикреплённое к узде','в конце хода язвы','восстанавливает столько же хитов','Язва или само существо','бонусным действием','только к одному существу');
has(2791,'Ловкости Сл 13','теряет 2 (1d4) хита','Мудрости (Внимательность) Сл 13','получает урон огнём');assert.doesNotMatch(selected(2791).russian,/Медицина|Восприятие|отравлен/);
has(2792,'не являющееся дьяволом','до начала своего следующего хода','все броски атаки с помехой','лишь половину урона атаками оружием, использующими Силу','на 5 или больше','этого же лемура в течение 24 часов');
for(const i of [2793,2794]){has(i,'Телосложения Сл 13','на 1d4 часа','но отравление при этом не оканчивается');assert.doesNotMatch(selected(i).russian,/получает урон|на 5 или больше/);}
has(2795,'Телосложения Сл 12','на 1 час','на 5 или больше','если получает урон');
has(2796,'5 (1d4 + 3) рубящего','за последние 24 часа','впервые попадает','Мудрости Сл 10');
has(2797,'исключительно иллюзия','параметры лешего не меняются');
has(2798,'которое видит его','Мудрости Сл 13','способное видеть сквозь иллюзии');
has(2799,'немагическим растениям','20 футов','на 24 часа');assert.ok(!review.entries.some(x=>x.sourceIndex===2800));
has(2801,'Психическим хлыстом');has(2802,'Дальнобойная атака заклинанием','досягаемость 5 фт. или дистанция 120 фт.','сохранены как в источнике');assert.doesNotMatch(selected(2802).russian,/Рукопашная/);
has(2803,'Интеллекта Сл 15','3-го уровня или ниже','немедленно оканчивается','5 временных хитов за каждое');
has(2804,'до шести согласных существ','держащихся за руки','100 миль','300 миль');
has(2805,'1d6 зарядов','одно дневное использование','уничтожается','на 1 минуту','5 временных хитов','через 24 часа');
for(const i of [2806,2815]){has(i,'всегда должен совершать проверку заклинательной характеристики','5 временных хитов');assert.doesNotMatch(selected(i).russian,/спасбросок|автоматически/);}
has(2806,'30 футов','+7');has(2815,'60 футов','+12','независимо от уровня заклинания');
has(2807,'Интеллекта Сл 12','проверки, спасброски и атаки, основанные на Интеллекте','до конца своего следующего хода','половину урона');
has(2808,'заговор Волшебная рука','только на книги, свитки, карты');
has(2809,'Мудрости Сл 13','следующий бросок атаки, проверку характеристики или спасбросок','до начала следующего хода автоматона');
has(2810,'Бонусным действием','соседнему существу, лежащему ничком','19 (3d12)','на 1d4 раунда');assert.doesNotMatch(selected(2810).russian,/бросок атаки|5 футов/);
has(2811,'требуется действие','100 футов','на 5 раундов','24 часов');assert.doesNotMatch(selected(2811).russian,/повторять|повторяет/);
has(2812,'Магической вспышкой смерти','Жезлом, насыщенным смертью','Колдовства');
has(2813,'очарованной или испуганной по выбору лича','до конца своего следующего хода');
has(2814,'20 футов','не имеет ограничения длительности','не нужно поддерживать концентрацию');
has(2817,'Жуткий вой','Если обе атаки попадают по одному существу','Телосложения Сл 14','7 (2d6)','до конца своего следующего хода');
has(2818,'30 футов','Мудрости Сл 14','в конце каждого своего хода','этой гончей лича','24 часа');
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
