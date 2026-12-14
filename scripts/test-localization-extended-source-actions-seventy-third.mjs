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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventy-third-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 32);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 25);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 16);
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
assert.equal(review.existingDependencies.length,10);let formatNegatives=0;
has(2888,'выбранное им существо','Мудрости Сл 13','в конце каждого своего хода','этого дудочника','24 часа');
has(2889,'кинжалом или Магическим зарядом','Колдовства');
has(2890,'Ловкости Сл 16','на 5 или больше','5 (1d10)','в начале каждого своего хода');
has(2891,'Силы Сл 11','не отталкивается и не падает ничком');assert.doesNotMatch(selected(2891).russian,/Ловкости/);
has(2894,'золота и серебра','пределах 5 футов','Силы Сл 15','Сл высвобождения 15','проверке Силы Сл 15','на 1 за каждое схваченное таким образом существо','пределах 10 футов','21 (6d6) урона силовым полем','с помехой');
has(2895,'до конца следующего хода махору','парализованной на тот же срок','Рёву всех махору');assert.doesNotMatch(selected(2895).russian,/в конце каждого|на 1 минуту/);
has(2896,'критическое попадание','спасброске Силы Сл 14','Правая стопа');assert.doesNotMatch(selected(2896).russian,/d12|голову|обезглав/);
has(2897,'рубящего урона','иммунитет к рубящему урону');
has(2898,'на 1 минуту','в конце каждого своего хода','парализованным до конца своего следующего хода','Рёву всех махору');
has(2899,'три атаки мясистыми усиками');has(2900,'Огромного или меньшего размера','Сл высвобождения 16');assert.doesNotMatch(selected(2900).russian,/опутан/);
has(2901,'половину этого урона при успехе','Максимум хитов цели уменьшается на величину полученного урона','продолжительного отдыха','становится малым изменчивцем');assert.doesNotMatch(selected(2901).russian,/восстанавливает/);
has(2902,'оба могут одновременно использовать это действие','сумме хитов обоих','на любого из них','на той же инициативе');
has(2903,'восемь малых или двух средних','на число созданных изменчивцев с округлением вниз','все состояния');
has(2904,'20 или больше урона от одной атаки','Разделение изменчивцев','поровну распределяется');
has(2905,'31 (7d8) урона излучением','предотвращает истощение');has(2906,'ярком свете','13 (3d8) урона огнём и 22 (4d10) урона излучением','не получает истощения');
has(2907,'на том же плане существования','на 1 день','другое существо','каждый раз, когда получает урон','любого малкуба');
has(2908,'согласное или очарованное существо','половину урона при успехе','Максимум хитов цели уменьшается на ту же величину','малкуб восстанавливает столько же','этим малкубом');
has(2909,'Находясь на Эфирном плане','Магическим кругом','Защитой от зла и добра','в любой момент','1 час','даже если оно находится на другом плане');assert.equal(selected(2909).russianName,'Вещий сон (1/день)');
has(2910,'попадает по нему атакой','очарованному им существу','есть реакция','попадает по очарованному существу вместо');
has(2911,'Иссушающую ауру','Обезвоживающим прикосновением');has(2912,'11 (2d10)','одну степень истощения');has(2913,'одну степень истощения');assert.doesNotMatch(selected(2913).russian,/урона|2d10/);
has(2914,'одну атаку укусом и две атаки Адамантиновыми когтями');assert.equal(selected(2914).ability,'Mulitattack');assert.equal(selected(2914).russianName,'Мультиатака');
has(2915,'Сл высвобождения 18','цель опутана');has(2916,'двойной урон предметам и строениям');has(2917,'45 (13d6)','Ловкости Сл 18');
has(2918,'железосодержащего металла','Силы Сл 18','схвачено мальмбьёрном','с помехой','в начале следующего хода','8 часов','Артефакты никогда');
has(2919,'металлическим оружием','до конца его следующего хода','на 2','обычным попаданием');
has(2920,'реакцией','Волшебную стрелу','попадает дальнобойная атака оружием');
has(2921,'обе атаки длинным мечом попадают по одному существу','Телосложения Сл 15','магическую тьму','с преимуществом');
for(const index of [2894,2896]){const original=selected(index);for(const mutate of [x=>{x.slug='my-homebrew'},x=>{x.russian=x.russian.split('\n').slice(0,-1).join('\n')},x=>{x.sourceFormattingRepair.rawEnglish+=' My own rule.';x.sourceFormattingRepair.rawSha256=hash(x.sourceFormattingRepair.rawEnglish)},x=>{x.russian=index===2896?x.russian.replace('Правая кисть','Левая кисть'):x.russian.replace('Притяжение.','Другой режим.')},x=>{x.russian=index===2896?x.russian.replace('| 1-2 |','| 1-3 |'):x.russian.replace('в пределах 5 футов','в пределах 10 футов').replace('в пределах 10 футов от элементаля','в пределах 5 футов от элементаля')}]){const changed=structuredClone(original);mutate(changed);assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}}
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
