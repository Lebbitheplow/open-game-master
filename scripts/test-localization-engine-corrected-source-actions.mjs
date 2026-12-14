import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
import { assertPublishedSourceFormatting } from "./lib/localization-source-formatting.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const review = read("docs/localization/upgrades/v0.44.1/engine-corrected-source-actions-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 67);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 19);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 62);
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
    const { parseMonster } = await import("../src/lib/bestiary/statblock.ts");
    const actual = parseMonster(entry.data, typeof entry.data.cr === "number" ? entry.data.cr : 1).printed;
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

assert.equal(review.entries.filter(row=>row.approvedReuse).length,48);
const selected=index=>review.entries.find(row=>row.engineReviewIndex===index);
assert.match(selected(0).russian,/7 \(1d8 \+ 3\) дробящего урона/);
for(const i of[40,41]){assert.match(selected(i).russian,/\+17 к попаданию/);assert.doesNotMatch(selected(i).russian,/\+7 к попаданию/);}
assert.match(selected(62).russian,/100 хитов/);assert.doesNotMatch(selected(62).russian,/190 хитов/);
for(const i of[40,41,62]){
 const row=selected(i),record=registry[row.registryKey];assert.ok(record.abilities[row.rawSource.name+'\0'+row.rawSource.desc],'Old source snapshot retains its independent translation');assert.notEqual(record.abilities[row.rawSource.name+'\0'+row.rawSource.desc].desc,row.russian);
}
assert.match(selected(33).russian,/две атаки Кислотным когтем/);assert.match(selected(33).russian,/максимум хитов/);assert.match(selected(33).russian,/восстанавливает столько же хитов/);assert.doesNotMatch(selected(33).russian,/временные хиты/);
assert.match(selected(44).russian,/труп Гуманоида/);assert.doesNotMatch(selected(44).russian,/любого существа/);
assert.match(selected(42).russian,/не вызывает провоцированных атак/);assert.match(selected(42).russian,/до половины своей скорости/);
assert.match(selected(53).russian,/Отравленной глефой/);assert.match(selected(55).russian,/Хвостовым жалом/);
assert.match(selected(64).russianName,/только во время колдовской ярости/);
for(const row of review.entries){
 if(row.approvedReuse){const original=registry[row.registryKey].abilities[row.rawSource.name+'\0'+row.rawSource.desc];assert.deepEqual(original,{name:row.russianName,desc:row.russian});assert.equal(hash(row.rawSource.desc),row.approvedReuse.sourceSha256);}
 const section=/^printed\.(\w+)\[/.exec(row.field)[1];
 for(const source of[undefined,{name:'Captain_Willow',document:row.sourceTitle},{name:row.name,document:'My authored notebook'}]){
  const block={source,traits:[],actions:[],bonus:[],reactions:[],legendary:[]};block[section].push({name:row.ability,desc:row.english,engine:row.sourceEngine});assert.strictEqual(printedBlockDisplay(block,'ru'),block);
 }
}
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:review.entries.length,liveFields,existingTranslationsReused:48,wrongSourceCases:201,oldSourceVariantsRetained:true,correctedNumbersAndReferencesVerified:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
