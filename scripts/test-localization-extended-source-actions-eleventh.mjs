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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eleventh-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 36);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 30);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 12);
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
has(427,'одну атаку Ударом и две Когтем или четыре атаки Молнией');has(428,'Огромного или меньшего','два когтя','каждый из которых');
has(430,'точку, которую видит','200 футов','Ловкости со Сл 19','до конца своего следующего хода');has(431,'в конце своего следующего хода','Телосложения со Сл 19','поровну делится','кроме левиафана');
has(433,'три атаки','использованием Колдовства');has(434,'колющего','холодом, огнём, электричеством, ядом или звуком');has(435,'холодом, огнём, электричеством, ядом или звуком');
has(438,'150/600','укрытие наполовину и на три четверти');assert.doesNotMatch(selected(438).russian,/полное укрытие/);
has(443,'диаметром 5 миль','на 1 час','действием');has(444,'В конце каждого своего хода','затем повторяет спасбросок');
has(446,'попадает рукопашная атака','которое она видит');has(447,'попадает дальнобойная атака или она становится целью заклинания','если они видят друг друга');
has(449,'Рукопашная или дальнобойная атака заклинанием','Силы со Сл 17','отталкивается','сбивается с ног');
has(450,'33 (6d10) урона силовым полем и 18 (4d8)','кислотой, холодом, огнём, электричеством или звуком');assert.doesNotMatch(selected(450).russian,/яд/);
has(451,'всем надетым и переносимым снаряжением');
has(452,'видит в пределах 30 футов','+5 к проверке заклинательной характеристики','всегда должен совершать эту проверку','независимо от круга заклинания','с преимуществом','арканного источника');assert.doesNotMatch(selected(452).russian,/спасброс|60 футов|атаки заклинанием/);
has(453,'соприкасающееся с землёй','Каждое сооружение','хиты до 0');has(454,'вместо одной атаки');
has(455,'30-футовым конусом','Телосложения со Сл 16','60 футов','которое его слышит','Мудрости со Сл 15','Существа в 30-футовом конусе','с помехой');
has(456,'испугано, парализовано, ошеломлено или без сознания','следующий спасбросок','без этих состояний','следующий бросок атаки','которое слышит рёв','14 (4d6) временных хитов');
assert.ok(selected(456).english.includes('with o those conditions'));assert.ok(!selected(456).english.includes('without those conditions'));assert.equal(selected(456).sourceCleanup.confirmedEnglish,'A friendly creature without those conditions has advantage on its next attack roll.');
has(457,'которое видит и слышит','Первый раз в ход','13 (3d8) урона излучением');
has(458,'радиусом 10 футов и высотой 40','14 (4d6) урона огнём и 14 (4d6) урона излучением');
has(459,'связную группу из десяти 10-футовых кубов','никто не носит и не несёт');
assert.equal(selected(460).russianName,'Аура святости (8-й уровень; В, С, М, концентрация)');has(460,'радиусом 30 футов','тусклый свет в радиусе 5 футов','Когда Исчадие или Нежить попадает по цели','до окончания заклинания');assert.doesNotMatch(selected(460).russian,/рукопашн/);
has(461,'до 700 хитов','не являющихся Конструктами или Нежитью','в последующие ходы','бонусным действием','неиспользованные хиты');
has(462,'Меньше 50 хитов','Меньше 40 хитов','Меньше 30 хитов','Меньше 20 хитов','24 часов','родном плане','1-го уровня или выше в один ход');assert.doesNotMatch(selected(462).russian,/спасброс|может слышать/);
has(463,'2d4 - 1','2d4 раунда','2d4 минуты','лежит ничком и бесконтрольно смеётся','действием растормошит');assert.equal((selected(463).russian.match(/Мудрости со Сл 14/g)??[]).length,4);
has(470,'восстанавливает 10 хитов','КД увеличивается на 2','до конца его следующего хода');assert.doesNotMatch(selected(470).russian,/временных/);
has(471,'кроме аркса','10-футовом конусе','Ловкости со Сл 16');
has(472,'толщиной 3 дюйма','двух панелей размером 10 на 10 футов','перпендикулярно','позади аркса','аркс определяет','само выбирает');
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
