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
const review = read("docs/localization/upgrades/v0.44.1/clipped-shield-headings-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 4);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 1);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 4);
assert.equal(new Set(review.entries.map(row => row.document)).size, 1);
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
const {assertPrintedTitleCompletion}=await import('./lib/localization-source-title-completion.mjs');
assert.equal(review.counts.completedHeadings,4);assert.equal(new Set(review.entries.map(row=>row.english)).size,2);
assert.deepEqual(review.entries.map(row=>row.slug),['forest-gnome-illusionist-a5e','necromancer-a5e','shadow-elf-mage-a5e','vampire-mage-a5e']);
const glossary=read('docs/localization/rpg-glossary-ru.json'),actualTerm=glossary.entries.find(entry=>entry.definitionBinding?.review==='clipped-shield-headings-review');assert.ok(actualTerm);assert.equal(actualTerm.english,'Shield (1st-Level; V, S)');assert.equal(actualTerm.russian,'Щит (1-й уровень; В, С)');assert.ok(!glossary.entries.some(entry=>entry.english==='Shield (1st-Level; V'&&entry.definitionBinding?.review==='clipped-shield-headings-review'),'The malformed exporter fragment is not an approved English RPG term');
let titleNegativeCases=0;
for(const row of review.entries){
 const entry={...actualTerm,sourceTitleCompletion:row.sourceTitleCompletion,definitionContext:row.document+':'+row.slug,definitionBinding:{kind:'printed-title-completion',review:'clipped-shield-headings-review',registryKey:row.registryKey,sourceTitle:row.ability,sourceSha256:row.sourceSha256}};
 assertPrintedTitleCompletion(entry,row,registry);assert.equal(row.ability,'Shield (1st-Level; V');assert.equal(row.russianName,'Щит (1-й уровень; В, С)');assert.ok(!row.ability.includes(')'));assert.ok(row.russian.includes('+5 к КД'));assert.ok(row.russian.includes('до начала его следующего хода'));assert.doesNotMatch(row.russian,/половину|преимуществом|сопротивление/);
 for(const mutate of[value=>{value.slug='my-homebrew'},value=>{value.sourceTitleCompletion.publishedEnglishTitle='Shield (1st-Level; V)'},value=>{value.sourceTitleCompletion.witness.url='https://example.com/my-rule'},value=>{value.sourceTitleCompletion.witness.identity.hit_points++},value=>{value.ability='Shield (1st-Level; V, S)'},value=>{value.russian=value.russian.replace('до начала','до конца');value.russianSha256=hash(value.russian)}]){const changed=structuredClone(row);mutate(changed);assert.throws(()=>assertPrintedTitleCompletion(entry,changed,registry));titleNegativeCases++;}
}
assert.equal(review.existingDependencies.length,1);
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
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,existingDependencies:review.existingDependencies.length,completedHeadings:4,titleNegativeCases,sourceSpecificRulesPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
