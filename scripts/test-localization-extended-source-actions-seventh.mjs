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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventh-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 38);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 28);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 28);
assert.equal(new Set(review.entries.map(row => row.document)).size, 5);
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
has(254,'77 (14d10)','Телосложения со Сл 23','Мудрости со Сл 23','ПО 3 или ниже','мгновенно уничтожается');assert.doesNotMatch(selected(254).russian,/ослеплённым на 1 минуту/);
has(256,'Среднего или меньшего размера','до трёх существ');
has(257,'полученного урона некротической энергией','продолжительного отдыха','зомби или скелетом','двенадцати');
const incomplete=selected(258);assert.equal(incomplete.sourceTextIncomplete.exactFragment,'except it only creates zombies and the zombies.');assert.ok(incomplete.english.includes(incomplete.sourceTextIncomplete.exactFragment));assert.ok(incomplete.russian.includes(incomplete.sourceTextIncomplete.russianDisclosure));has(258,'только зомби','двадцати зомби');
has(259,'шести раундов','магическое исцеление','5 хитов за каждую кровоточащую рану');
has(260,'линией','магического рубящего урона','уменьшает вдвое и рубящий урон, и урон от кровотечения','6 раундов','1 раунд');
has(264,'транспортные средства Огромного или меньшего размера','25 процентов','35 (10d6)');
has(265,'кроме самого дракона','впервые за ход','28 (8d6)','отталкивается на 15 футов');
has(266,'без периодического урона при успехе','теряет сознание','действием');has(267,'в конце каждого своего хода','действием');
has(272,'видит','рукопашной атакой оружием','атаку Когтями');
function assertNumericContext(row){
 assert.ok(row.numericContextWitnesses.length);
 const grammar=value=>{const n=Number(value);assert.ok(Number.isSafeInteger(n));return n%100>=11&&n%100<=14?5:n%10===1?1:[2,3,4].includes(n%10)?2:5;};
 for(const source of row.numericContextWitnesses){
  const owner=registry[source.registryKey];assert.equal(owner.sourceDocument,row.sourceTitle);assert.equal(owner.sourceName,source.sourceName);assert.deepEqual(owner.abilities[row.ability+'\0'+source.english],{name:source.russianName,desc:source.russian});
  assert.equal(source.english.replace(/\d+/g,'#'),row.english.replace(/\d+/g,'#'));const from=source.english.match(/\d+/g)??[],to=row.english.match(/\d+/g)??[];assert.equal(from.length,to.length);for(let i=0;i<from.length;i++)assert.equal(source.numericMapping[from[i]],to[i]);
  assert.deepEqual(ruleQuantities(source.english),ruleQuantities(source.russian));
  for(const match of source.russian.matchAll(/\d+/g)){
   if(grammar(match[0])===grammar(source.numericMapping[match[0]]))continue;
   const before=source.russian.slice(Math.max(0,match.index-6),match.index),after=source.russian.slice(match.index+match[0].length);
   assert.ok(/Сл\s*$/.test(before)||after.startsWith('d')||/d$/.test(before)||/^(?: \(|\(|\)| \+| -|,|;|\.)/.test(after)||/^\s+(?:урона|к)(?:\s|$)/.test(after),'A changed count class must be a DC, dice term, or uninflected numeric damage/modifier value');
  }
  assert.equal(row.russianName,source.russianName);assert.equal(row.russian,source.russian.replace(/\d+/g,value=>source.numericMapping[value]));
 }
}
const variants=review.entries.filter(row=>row.numericContextWitnesses);assert.equal(variants.length,26);variants.forEach(assertNumericContext);
for(const change of [r=>{r.sourceTitle='My notes';},r=>{r.numericContextWitnesses[0].sourceName='Captain_Willow';},r=>{r.english+=' It also paralyzes.';},r=>{r.russian+=' Extra homebrew';}]){const changed=structuredClone(variants[0]);change(changed);assert.throws(()=>assertNumericContext(changed));}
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
