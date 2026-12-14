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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventy-sixth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 28);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 21);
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
const selected=index=>review.entries.find(row=>row.sourceIndex===index);
const has=(index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`);};
assert.equal(review.existingDependencies.length,21);const formatNegatives=0;
has(2988,'механист','хотя бы частично сделанным из металла','Ловкости Сл 13','этот бросок атаки с помехой');assert.doesNotMatch(selected(2988).russian,/следующий бросок/);
has(2989,'Ужасающее присутствие','одну атаку укусом и две атаки когтями');has(2990,'+17','20 фт.','21 (6d6) урона огнём','кости урона трижды вместо двух раз');has(2991,'60-футовым','Ловкости Сл 24','49 (14d6) урона огнём','49 (14d6) урона кислотой','половину');
has(2993,'две атаки в любом сочетании');has(2994,'7 (2d6) урона ядом','3 (1d6) колющего урона','застигнуто врасплох или не видит');
has(2999,'одну атаку Змеиными волосами и две атаки коротким мечом','три атаки длинным луком');has(3000,'выбирает её целью атаки','Мудрости Сл 14','бросок атаки заканчивается провалом');assert.doesNotMatch(selected(3000).russian,/с помехой|попадает по/);
has(3001,'досягаемость 0 фт.','10 (4d4)','5 (2d4)','не больше половины хитов');
has(3002,'одну атаку жалом и одну атаку укусом','заменить использованием Поглощения металла');has(3003,'Большого или меньшего размера','Сл высвобождения 13','атаки по схваченной цели с преимуществом');assert.doesNotMatch(selected(3003).russian,/опутана/);
has(3004,'Среднего или меньшего размера','который никто не носит и не держит','схваченное им существо','спасброске Силы Сл 13','с преимуществом','1d4 часов');assert.doesNotMatch(selected(3004).russian,/проверке Силы/);
has(3005,'не держит в захвате существо','30 футов','5 футов','Ловкости Сл 13');has(3006,'соприкасающееся с землёй','Ловкости Сл 16','не падает ничком','труднопроходимой местностью');
has(3007,'дистанция 90 фт.','Плохое восприятие глубины','Силы Сл 16','до 30 футов');assert.doesNotMatch(selected(3007).russian,/20\/60/);
has(3008,'одно действующее на него состояние','провалом спасброска Мудрости');has(3009,'рукопашной атакой','Следующую атаку дубинкой','до конца своего следующего хода');
has(3011,'20 футов по прямой','6 (1d12)','Силы Сл 13','с помехой','5 футов');assert.equal(selected(3011).russianName,'Длинное копьё (только верхом)');
has(3012,'слышат и понимают','следующей минуты','кость экспертности к броскам атаки и спасброскам','только одного','не может выбрать целью себя');assert.doesNotMatch(selected(3012).russian,/1d4|с преимуществом/);
has(3014,'попадает по нему рукопашной атакой','Ловкости Сл 11','следующий бросок атаки','до конца своего следующего хода');
has(3015,'11 (2d6 + 4) колющего','Сл высвобождения 14','не может атаковать когтями другое существо');has(3016,'дистанция 20/60 фт.','Силы Сл 14','до 20 футов');
has(3019,'60 футов','радиусом 15 футов','1 минуту','с тёмным зрением не может видеть','немагический свет');assert.doesNotMatch(selected(3019).russian,/10 минут|концентрац/);assert.equal(selected(3019).russianName,'Тьма (2-й уровень; В)');
has(3020,'1 часа','не атакует','не использует Разряд мага','не наложит заклинание');assert.equal(selected(3020).russianName,'Невидимость (2-й уровень; В)');
has(3021,'одну атаку укусом и две атаки когтями','Одну атаку когтями','атакой гарпуном');
has(3022,'цель и мерроу не могут удаляться','60 футов','проверке Силы Сл 14','КД 10; 15 хитов','иммунитет к дробящему урону, яду и психической энергии','свободное пространство','5 футов','не может использовать Возврат гарпуна');assert.doesNotMatch(selected(3022).russian,/спасброске Силы/);
has(3023,'действие Рывок','одно видимое существо','Силы Сл 14','со стороны цели, провалившей спасбросок');has(3024,'свободную руку','спасброске Силы Сл 14','до 20 футов','В любом случае');assert.doesNotMatch(selected(3024).russian,/проверке Силы/);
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
