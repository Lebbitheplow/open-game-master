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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninety-second-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 36);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 28);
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
assert.equal(review.existingDependencies.length,20);const formatNegatives=0;
has(3660,'схвачен и вырван из земли','больше 0 хитов','12 (5d4)','Ловкости Сл 15');assert.doesNotMatch(selected(3660).russian,/умирает|погибает/);
has(3662,'15 (2d10+4)','Среднего или меньшего','2 других существ','Сл высвобождения 15','цель опутана');
has(3663,'Если цель слышит','Мудрости Сл 12','9 (2d8)','половину');has(3664,'существо, причинившее урон','слышит','Мудрости Сл 12','до конца своего следующего хода');
has(3666,'Большого или меньшего','пока Коргет не переместится','проверке Силы Сл 21');assert.equal(selected(3666).russianName,'Сдавливание');
has(3672,'которое видит квазита','Мудрости Сл 11','любых квазитов','24 часа');has(3673,'5 (1d4+3) колющего','Телосложения Сл 13','5 (2d4)','отравлена на 1 минуту');assert.doesNotMatch(selected(3673).russian,/половин/);
has(3675,'не использует Испуг или Смену облика','концентрацию','снаряжение');has(3676,'Мудрости Сл 13');assert.doesNotMatch(selected(3676).russian,/24 часа|иммунитет/);
has(3678,'проверке Харизмы','большему из двух значений','10 + уровень заклинания или Сл магического эффекта');assert.doesNotMatch(selected(3678).russian,/спасброс/);
has(3679,'120 футов','20 футов','Телосложения Сл 23','36 (8d8) урона холодом и 36 (8d8)','опутано','1 минуту');has(3680,'60 футов','снаряжением','действие Скрыться');assert.doesNotMatch(selected(3680).russian,/Засад|действие Скрыть(?![А-Яа-яЁё])/);
has(3681,'длительность заклинания не мгновенная','после наложения','не нужно видеть само заклинание','часть области или предмета');
has(3684,'двумя атаками Мистическим выбросом','Силы Сл 20','до 10 футов');has(3685,'42 (12d6)','лунного света','спасбросок с помехой','на 5 или больше','до конца своего следующего хода');
has(3686,'всегда должна совершать проверку','независимо от уровня','+10','5 хитов за каждый его уровень');assert.doesNotMatch(selected(3686).russian,/временные хиты/);
has(3688,'1d4 фута','впервые за ход','начинающее там свой ход','не может дышать','проверку Силы Сл 15','вытаскивающего существа до конца его следующего хода');
has(3690,'20 футов по прямой, затем пролетает до 20 футов','в другом направлении','впервые входит','Ловкости Сл 16','35 (10d6)');has(3691,'параметры одинаковы','лужу ртути');
has(3693,'Телосложения Сл 15','9 (2d8)','7 (2d6)','парализована на 1 раунд');has(3694,'не вызывая провоцированных атак','из досягаемости атакующего, атака промахивается');
has(3695,'Мудрости Сл 15','оставаясь без сознания при провале или просыпаясь при успехе');
has(3696,'Ловкости Сл 13','теряет 4 (1d8) хита','проверке Мудрости (Медицина) Сл 10','магическое лечение');
has(3697,'не являющееся кумдаком','1 час','не менее 1 пинты воды','Телосложения Сл 10','не получает истощения','не более 3 степеней','сколько кумдаков');
has(3699,'Телосложения Сл 14','16 (3d8 + 3)','до начала следующего хода квиллиона','2d4 часа','Спектр');assert.doesNotMatch(selected(3699).russian,/8 часов|психической энергией/);
has(3700,'две атаки Смертельным взглядом','Телосложения Сл 15','до конца своего следующего хода');has(3701,'17 (4d6 + 3) урона психической энергией','8 часов','вернут к жизни','не более десяти Спектров');assert.doesNotMatch(selected(3701).russian,/2d4|некротической энергией/);
has(3702,'Гуманоид или Зверь','Мудрости Сл 15','1 день','самоубийственный приказ','этого квиллиона','24 часа');has(3703,'9 (2d8) урона излучением плюс 9 (2d8) урона огнём','4 (1d8) урона излучением плюс 4 (1d8) урона огнём');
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
