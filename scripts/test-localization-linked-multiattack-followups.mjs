import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { parseRulesBlocks } = await import("../src/lib/help/rules-text.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const review = read("docs/localization/upgrades/v0.44.1/linked-multiattack-followups-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 8);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 1);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 8);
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
  assert.deepEqual(parseRulesBlocks(row.russian).map(block=>block.kind),parseRulesBlocks(row.english).map(block=>block.kind));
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
    actual.source = { name: entry.name, document: entry.document };
    assert.equal(printedBlockDisplay(actual, "ru")[field[1]][Number(field[2])].desc, row.russian);
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
const {parseAttack}=await import('../src/lib/bestiary/attack-parse.ts');
let references=0,prefaces=0;
for(const row of review.entries){
 if(row.total)for(const choice of row.choices)assert.equal(choice.reduce((sum,part)=>sum+part.count,0),row.total.count);
 for(const part of row.parts){
  if(!part.reference)continue;
  const ref=part.reference;
  assert.equal(hash(ref.english),ref.sourceSha256);
  assert.ok(row.russian.includes(ref.russianName));
  const owner=registry[row.registryKey];
  if(ref.approval==='same-owner-full-definition')assert.equal(owner.abilities[ref.ability+'\0'+ref.english].name,ref.russianName);
  else{
   const witness=ref.titleWitness;
   assert.equal(hash(witness.english),witness.sourceSha256);
   assert.equal(registry[witness.registryKey].abilities[witness.ability+'\0'+witness.english].name,ref.russianName);
   const source=parseAttack({name:witness.ability,desc:witness.english}),target=parseAttack({name:ref.ability,desc:ref.english});
   assert.ok(source&&target,'Both title witness and target are actual attacks');
   assert.equal(Boolean(source.spellAttack),Boolean(target.spellAttack));
  }
  if(getEntryDetail){
   const actual=getEntryDetail('monsters',row.slug);
   const block=printedBlockOf(actual.data,actual.data.actions??[],actual.data.special_abilities??[],actual.data.bonus_actions??[]);
   assert.equal(block.actions.filter(action=>action.name===ref.ability&&action.desc===ref.english).length,1);
  }
  references++;
 }
 if(row.preface){
  const ref=row.preface.reference;
  assert.equal(hash(ref.english),ref.sourceSha256);
  assert.equal(registry[row.registryKey].abilities[ref.ability+'\0'+ref.english].name,ref.russianName);
  assert.ok(row.russian.startsWith('Существо использует способность «Расправление плавников». Затем'));
  assert.equal(row.preface.optional,false);
  prefaces++;
 }
}
assert.equal(references,13);assert.equal(prefaces,1);
const get=slug=>review.entries.find(row=>row.slug===slug);
assert.equal(get('dinosaur-therizinosaurus').russian,'Существо совершает две атаки «Коготь».');
assert.equal(get('nalfeshnee_bf').russian,'Существо совершает одну атаку «Укус» и одну атаку «Бодание» и две атаки «Коготь».');
assert.equal(get('neophron').total.count,3);
assert.match(get('bouda-tob1-2023').russian,/только в облике гигантской гиены.*Зловонный коготь.*только в облике гигантской гиены/);
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:8,creatures:8,publications:6,liveFields,references,prefaces,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
