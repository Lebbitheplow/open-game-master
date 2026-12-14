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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundredth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 38);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 29);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 21);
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
  const titles=row.sourceIndex===4041?['Creature Codex']:[];assert.deepEqual(row.preservedPublicationTitles??[],titles);let prose=row.russian;for(const title of titles){assert.equal(row.english.split(title).length,2);assert.equal(row.russian.split(title).length,2);prose=prose.replaceAll(title,'');}assert.doesNotMatch(prose.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);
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
assert.equal(review.existingDependencies.length,25);const formatNegatives=0;
has(4016,'20 футов','300 футов','10 минут','при появлении облака','впервые за ход','оканчивающее там свой ход','Телосложения Сл 15','22 (4d10)','иммунитетом к этому урону');assert.doesNotMatch(selected(4016).russian,/начинающее свой ход/);
has(4017,'5 футов','100 футов','Ловкости Сл 14','28 (8d6) урона электричеством');
has(4020,'120 футов','20 футов','10 минут','Сильный ветер','начинающее свой ход','впервые за ход','Телосложения Сл 17','22 (5d8)','В начале каждого хода мага','на 10 футов от него','уровня земли');
has(4024,'Когтями','Укусом или Длинным мечом','две атаки Длинным луком');has(4025,'15 (2d10 + 4)','Сл высвобождения 15','другую цель');assert.doesNotMatch(selected(4025).russian,/Среднего|Большого/);
has(4026,'30 футов','15 футов','1 минуту','тёмным зрением','немагический свет');assert.doesNotMatch(selected(4026).russian,/60 футов|10 минут/);
has(4027,'20-футовый куб','60 футов','двумя твёрдыми опорами','5 футов','входящее в неё в свой ход','Ловкости Сл 14','действием совершить проверку Силы Сл 14','5-футовый куб','1 раунд','5 (2d4)','1 минуту');assert.doesNotMatch(selected(4027).russian,/Сл 15|1 час/);
has(4028,'4 (1d6 + 1)','Телосложения Сл 13','на 1 час','на 5 или больше','не перестанет быть отравленной','не получит урон','действием не растормошит');
has(4029,'Иссушающий взгляд','затем','три атаки Рапирой');has(4030,'Каждое существо','30 футов','Мудрости Сл 16','мудрым и заслуживающим доверия союзником','не обязана выполнять приказы','видит','ей или её спутникам','поддерживает концентрацию','8 часов');assert.doesNotMatch(selected(4030).russian,/24 часа|в конце каждого/);
has(4031,'видимое ему существо','Если цель видит посла','Мудрости Сл 16','1 минуту','в конце каждого своего хода','этого посла','24 часа');
has(4032,'две атаки Рапирой','уже обнажён кинжал','одну атаку Кинжалом');has(4033,'7 (1d4 + 5)','Телосложения Сл 15','на 1 минуту','в конце каждого своего хода');assert.doesNotMatch(selected(4033).russian,/урона ядом/);
has(4034,'60 футов','слышит','Харизмы Сл 15','очаровано на 1 минуту','спасброски Мудрости и Харизмы','против заклинаний чаровательницы');assert.doesNotMatch(selected(4034).russian,/в конце каждого|Мудрости Сл 15/);
has(4035,'не должно быть враждебно','приказ слышит только','1 минуты','d4','броскам атаки и спасброскам','только одной чаровательницы','недееспособной');assert.doesNotMatch(selected(4035).russian,/с преимуществом|концентраци/);
has(4036,'союзника','5 футов','реакцию','держать рукопашное оружие');assert.doesNotMatch(selected(4036).russian,/щит|видит|видимого/);
has(4037,'60-футовый конус','Телосложения Сл 18','52 (15d6)','броски атаки и спасброски','до конца своего следующего хода','половину урона');
has(4038,'две атаки Кухонным ножом','Вторая атака','с помехой');has(4039,'попадает атака','видимого ему существа','броски атаки до конца своего следующего хода');
has(4040,'два Теневых удара','заменить один','Кражей тени');has(4041,'спасброске Харизмы Сл 15','Спящая цель совершает этот бросок с помехой','одну степень истощения','нельзя снять, пока проклятие не окончится','10 футов','проверкой Харизмы (Убеждение) Сл 15','Исполнение желаний','Живой тенью (см. Creature Codex)','две украденные тени в одну Тень','десяти Живых теней или пяти Теней','обычной тенью','с преимуществом проверку','все украденные тени возвращаются');assert.doesNotMatch(selected(4041).russian,/спящая[^.!?]*проверку|уничтожена[^.!?]*проклятие оканчивается/i);
has(4043,'может использовать Видение конца','три атаки Коротким мечом');has(4044,'кроме нежити','60 футов','которое видит её','Мудрости Сл 22','1 минуту','Пока существо испугано таким образом','парализовано','в конце каждого своего хода','этой тени смерти','24 часа');assert.doesNotMatch(selected(4044).russian,/конструкт/);
has(4045,'одну атаку Ложноножкой','Гашение света');has(4046,'естественный или магический','60 футов','заклинанием','рассеивается');assert.doesNotMatch(selected(4046).russian,/уровня|тускл/);
has(4047,'две атаки Посохом зелёного огня или два Заряда теневого мороза','две атаки попадают по одной цели','Телосложения Сл 16','до конца своего следующего хода');has(4048,'30-футовом конусе','Ловкости Сл 16','21 (6d6) урона некротической энергией и 21 (6d6) урона холодом','половину');
has(4049,'5 (1d4 + 3)','3 (1d6)','кроме нежити или конструкта','Телосложения Сл 12','на 1 минуту','7 (2d6)','Скимитаром теневого скелета','действием','проверке Интеллекта (Магия) Сл 12','магическое исцеление');
has(4050,'9 (2d6+2)','Силы цели уменьшается на 1d4','до 0','погибает','короткого или продолжительного отдыха','гуманоид погибает от этой атаки','1d4 часа');assert.doesNotMatch(selected(4050).russian,/злого|злой|мировоззрени/);
has(4051,'5 футов','Мудрости Сл 12','на 1 минуту','этим бонусным действием','свободное пространство','120 футов');assert.doesNotMatch(selected(4051).russian,/очарован|недееспособ|управляет телом/);
has(4052,'Дерро','две атаки Скимитаром или Тяжёлым арбалетом');has(4053,'до трёх','30 футов','Мудрости Сл 13','21 (6d6)','недееспособно на 1 минуту','половину урона','в конце каждого своего хода');
has(4054,'30-футовым конусом','Мудрости Сл 15','42 (12d6)','испугано на 1 минуту','В каждый свой ход','действие Рывок','самым безопасным доступным путём','если только ему есть куда двигаться','в конце каждого своего хода');assert.doesNotMatch(selected(4054).russian,/24 часа/);
has(4056,'обе атаки','Среднего или меньшего','Сл высвобождения 14');has(4057,'В дополнение к захвату','ослеплена, опутана и не может дышать','В начале каждого хода насыпи','Телосложения Сл 14','4 (1d8)','3 (1d6)','перемещается вместе с ней','только одно существо');assert.doesNotMatch(selected(4057).russian,/больше не схвачена|захват оканчивается/);
has(4058,'не являющееся шантаком','60 футов','которое его слышит','Телосложения Сл 15','до конца следующего хода шантака','затронуть или исключить своего всадника');
has(4059,'досягаемость 0 фт.','в пространстве роя','5 (2d4)','2 (1d4)','половина хитов или меньше');has(4060,'30 фт.','3 (1d6)','откалывается и падает в пространство цели');
assert.deepEqual(review.existingDependencies.filter(x=>[4018,4019,4021,4022,4023,4042,4055].includes(x.sourceIndex)).map(x=>x.sourceIndex),[4018,4019,4021,4022,4023,4042,4055]);
const dep=index=>review.existingDependencies.find(x=>x.sourceIndex===index);
assert.equal(dep(4023).russianName,'Щит (1-й уровень; В, С)');assert.equal(dep(4055).russianName,'Странник теней (2/день)');assert.ok(dep(4042).russian.includes('Скрыться'));assert.doesNotMatch(dep(4042).russian,/Засад/);
const glossary=read('docs/localization/rpg-glossary-ru.json');assert.ok(glossary.entries.some(x=>x.english==='Living Shade'&&x.russian==='Живая тень'));assert.ok(glossary.entries.some(x=>x.english==='Wish'&&x.russian==='Исполнение желаний'));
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
