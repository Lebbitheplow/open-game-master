import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { parseAttack } = await import("../src/lib/bestiary/attack-parse.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const review = read("docs/localization/upgrades/v0.44.1/published-actor-multiattacks-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 20);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 2);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 19);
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
const multis=review.entries.filter(row=>row.ability==='Multiattack');
assert.equal(multis.length,19);
assert.equal(multis.filter(row=>row.adverbCounts).length,5);
assert.equal(multis.filter(row=>row.sourceActorIdentity).length,16);
assert.equal(multis.flatMap(row=>row.parts).filter(part=>part.reference).length,30);
const englishNumbers={a:1,one:1,two:2,three:3,four:4,once:1,twice:2};
const russianNumbers={одну:1,две:2,три:3,четыре:4};
for(const row of multis){
  let source=row.english.slice(row.sourceActor.length),russian=row.russian;
  const record=registry[row.registryKey];
  for(const part of row.parts){
    assert.equal(part.count,englishNumbers[part.sourceNumber.toLowerCase()]??Number(part.sourceNumber));
    const ref=part.reference;
    if(!ref)continue;
    assert.equal(hash(ref.english),ref.sourceSha256);
    source=source.replaceAll(part.sourceLabel,'');russian=russian.replaceAll(`«${ref.russianName}»`,'');
    if(ref.approval==='same-owner-full-definition')assert.equal(record.abilities[`${ref.ability}\0${ref.english}`].name,ref.russianName);
    else{
      assert.equal(ref.approval,'same-owner-exact-action-with-approved-title');
      assert.ok(parseAttack({name:ref.ability,desc:ref.english}));
      const witness=ref.titleWitness;assert.equal(witness.ability,ref.ability);assert.equal(hash(witness.english),witness.sourceSha256);
      assert.ok(parseAttack({name:witness.ability,desc:witness.english}),'A defensive reaction cannot witness the name of an attack');
      assert.equal(registry[witness.registryKey].abilities[`${witness.ability}\0${witness.english}`].name,ref.russianName);
    }
  }
  const before=(source.match(/\b(?:a|one|two|three|four|once|twice|\d+)\b/gi)??[]).map(word=>englishNumbers[word.toLowerCase()]??Number(word));
  const after=(russian.match(/(?<!\p{L})(?:одну|две|три|четыре|\d+)(?!\p{L})/gu)??[]).map(word=>russianNumbers[word]??Number(word));
  assert.deepEqual(after,before,`${row.slug}: textual attack counts and order`);
  assert.deepEqual(before,row.parts.map(part=>part.count));
  if(getEntryDetail){
    const entry=getEntryDetail('monsters',row.slug),actual=printedBlockOf(entry.data,entry.data.actions??[],entry.data.special_abilities??[],entry.data.bonus_actions??[]);
    for(const part of row.parts)if(part.reference)assert.ok(actual.actions.some(action=>action.name===part.reference.ability&&action.desc===part.reference.english));
    if(row.sourceActorIdentity){
      const identity=row.sourceActorIdentity;
      assert.equal(entry.data.type,identity.type);assert.equal(entry.data.subtype??'',identity.subtype);
      const actor=row.sourceActor.toLowerCase().replace(/^the |^an? /,'');
      assert.equal(actor,String(identity.mechanism==='exact-published-type'?entry.data.type:entry.data.subtype).toLowerCase());
    }
  }
}
const shield=review.entries.find(row=>row.ability==='Shield');
assert.equal(shield.slug,'lizardfolk-chosen-one-a5e');assert.equal(shield.russianName,'Удар щитом');
assert.match(shield.russian,/\+5 к попаданию.*5 \(1d4 \+ 3\) дробящего урона.*проверку Силы со Сл 13.*сбивается с ног/);
assert.doesNotMatch(shield.russian,/спасброс|бонус.*КД|заклинание/);
const chosen=multis.find(row=>row.slug===shield.slug);
assert.equal(chosen.russian,'Существо совершает одну атаку «Удар щитом» и две атаки «Трезубец».');
const shieldReference=chosen.parts.find(part=>part.reference?.ability==='Shield').reference;
assert.equal(shieldReference.approval,'same-owner-full-definition');assert.equal(shieldReference.titleWitness,undefined);
const guardian=Object.entries(registry['shield-guardian'].abilities).find(([key])=>key.startsWith('Shield\0'));
assert.equal(guardian[1].name,'Защита');assert.ok(!parseAttack({name:'Shield',desc:guardian[0].split('\0')[1]}));
console.log(`Published-actor followups:20complete fields/19creatures/4publications;19Multiattack fields/30same-owner references/16exact type-subtype actors/5adverb-count sources and1full Shield attack. Strength check differs from save;Shield Guardian reaction and canonical fields preserved. Actual fields:${liveFields}.`);
