import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const review = read("docs/localization/upgrades/v0.44.1/short-linked-actions-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
const kitsuneReview = read("docs/localization/upgrades/v0.44.1/kitsune-boundary-integrity-review.json");
const { assertKitsuneBoundaryIntegrity } = await import("./lib/localization-kitsune-boundary-integrity.mjs");
assertKitsuneBoundaryIntegrity(kitsuneReview, read("src/lib/i18n/printed-source-repairs-ru.json"), registry);
let recoveredDefinitions = 0;
assert.equal(review.entries.length, 48);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 6);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 48);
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
  assert.deepEqual(ruleQuantities(row.russianName), ruleQuantities(row.ability));
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ""), /[A-Za-z]{3,}/);
  const record = registry[row.registryKey];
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
    const legacy = kitsuneReview.legacyPartialBindings.filter(old => old.ability === row.ability && old.english === row.english && row.registryKey === kitsuneReview.entries[0].registryKey);
    assert.ok(legacy.length <= 1);
    const recovered = legacy.length ? kitsuneReview.entries.find(full => full.field === row.field && full.registryKey === row.registryKey) : undefined;
    if (recovered) { assert.equal(recovered.ability, "Dagger (Humanoid Form Only)"); recoveredDefinitions++; }
    const expected = recovered ?? row;
    const shown = printedBlockDisplay(actual, "ru")[field[1]][Number(field[2])];
    assert.equal(shown.name, expected.russianName);
    assert.equal(shown.desc, expected.russian);
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
assert.equal(recoveredDefinitions, getEntryDetail ? 1 : 0);
const selected = index => review.entries.find(row => row.selectionIndex === index);
let liveReferences=0;
for(const row of review.entries){
 const owner=registry[row.registryKey];
 for(const ref of row.references){
  assert.equal(hash(ref.english),ref.sourceSha256);
  assert.equal(owner.abilities[`${ref.ability}\0${ref.english}`].name,ref.russianName);
  assert.ok(row.russian.includes(`«${ref.russianName}»`));
  assert.ok(!review.entries.some(other=>other.registryKey===row.registryKey&&other.ability===ref.ability&&other.english===ref.english),"The referenced full translation predates this group");
  if(getEntryDetail){const e=getEntryDetail("monsters",row.slug);const b=printedBlockOf(e.data,e.data.actions??[],e.data.special_abilities??[],e.data.bonus_actions??[]);assert.ok([...b.actions,...b.traits].some(action=>action.name===ref.ability&&action.desc===ref.english));liveReferences++;}
 }
 if(row.ability.startsWith("Cast a Spell (Costs ")){assert.ok(row.field.startsWith("printed.legendary["));const cost=/Costs (\d+) Actions/.exec(row.ability)[1];assert.ok(row.russianName.includes(`${cost} легендарных действия`));}
}
for(const index of [1,32,33,34,35,36,37]){const row=selected(index);assert.ok(row.field.startsWith("printed.reactions["));assert.match(row.russian,/видимое дракону существо в пределах 10 футов.*попадает.*рукопашной атакой/);assert.match(row.russian,/против этого существа/);}
for(const index of [5,12,23,38]){const row=selected(index);assert.match(row.russian,/врождённых заклинаний.*расходуя.*использование/);assert.doesNotMatch(row.russian,/ячейк|подготовлен/);}
assert.match(selected(23).russian,/суточное использование/);
assert.match(selected(62).russian,/подготовленных заклинаний.*ячейку заклинания/);
assert.doesNotMatch(selected(62).russian,/врождённ/);
for(const index of [21,22]){assert.match(selected(index).russian,/опутанное его сетью/);assert.doesNotMatch(selected(index).russian,/схвачен/);}
for(const index of [16,17,18,29,44,45])assert.match(selected(index).russian,/каждое схваченное им существо/);
assert.match(selected(17).russian,/5 футов/);assert.match(selected(18).russian,/10 футов/);
assert.match(selected(28).russian,/одно схваченное им Большое или меньшее существо/);
assert.doesNotMatch(selected(29).russian,/Большое/);
assert.match(selected(49).russian,/до двух.*25 футов/);
assert.match(selected(59).russian,/до 2.*15 футов/);
assert.match(selected(61).russian,/Каждый рой корешков, схвативший существо, перемещается.*20 футов.*основному телу.*100 футов/);
assert.doesNotMatch(selected(47).russian,/оружием|заклинанием/);
for(const index of [7,30,46])assert.equal(selected(index).russian,"Эмпирей совершает атаку оружием.");
console.log(`Short linked actions:48 full fields,24 same-owner canonical references,7 reactions, innate-use/prepared-slot and legendary-cost distinctions, target counts, net restraint and rootlet movement passed. Actual fields:${liveFields};actual references:${liveReferences}.`);
