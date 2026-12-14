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
const review = read("docs/localization/upgrades/v0.44.1/missing-published-owner-actions-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 11);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 8);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 6);
assert.equal(new Set(review.entries.map(row => row.document)).size, 4);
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
has(2073,'Ловкости со Сл 16','падает ничком');
has(2074,'Среднего или меньшего размера','бонусным действием','три дополнительные атаки Укусом','по той же цели','5 футов');
has(2932,'две атаки Взмахом');
has(2933,'Среднего или меньшего размера','Сл высвобождения 14','цель опутана','до трёх существ');
has(2934,'13 (4d6)','половину этого урона при успехе. Максимум хитов цели уменьшается','восстанавливает столько же хитов','продолжительный отдых','24 часа','зомби или скелет','до двенадцати');assert.doesNotMatch(selected(2934).russian,/временные хиты|уменьшается только при провале/);
has(4334,'в начале каждого её хода цель теряет','не расходуя на это своё перемещение','5 футов своего перемещения','8 хитов','включая саму цель','действием отцепить');assert.doesNotMatch(selected(4334).russian,/начале.*хода цели|получает 4.*урона из-за потери крови/);
has(4335,'в пределах 5 футов','спасброске Ловкости со Сл 12','вместо кровопийцы выбирает целью');assert.doesNotMatch(selected(4335).russian,/автоматически попадает|КД/);
has(4911,'Сл высвобождения 10','не может использовать Укус против другой цели','автоматически попадает');
has(4912,'в начале своего хода','бонусным действием','Ловкости (Ловкость рук)','10 плюс модификатор Ловкости','тот же результат проверки','пассивной Внимательности','небольшой металлический предмет');assert.doesNotMatch(selected(4912).russian,/вторую проверку|автоматически крадёт/);
has(5090,'+3 к попаданию','Телосложения со Сл 14','10 (2d8 + 1)','в начале каждого своего хода','в конце каждого своего хода');assert.doesNotMatch(selected(5090).russian,/на 1 минуту/);
has(5091,'+4 к попаданию','Телосложения со Сл 13','11 (2d8 + 2)','отравленной на 1 минуту');
if(fixture){
 const {createRequire}=await import('node:module');const require=createRequire(import.meta.url),Database=require('better-sqlite3-multiple-ciphers'),db=new Database(fixture,{readonly:true,fileMustExist:true});const slugs=db.prepare('select slug from monsters order by slug').all();db.close();const seen=new Set();
 for(const {slug}of slugs){const entry=getEntryDetail('monsters',slug);if(seen.has(entry.slug))continue;seen.add(entry.slug);const owners=Object.entries(registry).filter(([,owner])=>owner.sourceName===entry.name&&owner.sourceDocument===entry.document);assert.equal(owners.length,1,entry.slug+': every served creature has exactly one reviewed publication owner');}
 assert.equal(seen.size,2907);
}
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
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,existingDependencies:review.existingDependencies.length,sourceSpecificRulesPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
