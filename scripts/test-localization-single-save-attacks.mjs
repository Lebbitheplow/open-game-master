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
const review = read("docs/localization/upgrades/v0.44.1/single-save-attacks-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 66);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 48);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 65);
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
const { parseAttack } = await import('../src/lib/bestiary/attack-parse.ts');
let canonicalAttackChecks = 0;
for (const row of review.entries) {
  assert.equal(hash(JSON.stringify(row.canonicalAttack)), row.canonicalAttackSha256);
  if (!getEntryDetail) continue;
  const entry = getEntryDetail('monsters', row.slug);
  const action = entry.data.actions.find(action => action.name === row.ability && action.desc.replace(/\s+/g,' ').trim() === row.english);
  const before = JSON.stringify(action);
  assert.deepEqual(parseAttack(action), row.canonicalAttack);
  const block = printedBlockOf(entry.data, entry.data.actions, entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
  block.source = {name: entry.name, document: entry.document};
  printedBlockDisplay(block, 'ru');
  assert.equal(JSON.stringify(action), before);
  assert.equal(hash(JSON.stringify(parseAttack(action))), row.canonicalAttackSha256);
  canonicalAttackChecks++;
}
const selected = index => review.entries.find(row => row.sourceIndex === index);
const has = (index, pattern) => assert.match(selected(index).russian, pattern, `${index}: published mechanic`);
for (const index of [0,1,14,25,26,43,48,50,58]) {
  const row=selected(index);
  assert.equal(row.parameters.rule,'save-damage-half');
  const [base,save] = row.russian.split('Цель совершает');
  assert.ok(base.includes('Попадание:'));
  assert.doesNotMatch(base,/половин/);
  assert.match(save,/при провале или половину этого урона при успехе/);
}
for (const index of [16,49,51,55]) {
  assert.equal(selected(index).parameters.rule,'save-damage-zero');
  assert.doesNotMatch(selected(index).russian,/половин/);
}
has(3,/атака заклинанием: \+8.*22 \(4d8\+4\) урона ядом.*спасброске Силы со Сл 16.*опутанной/);
has(14,/одно лежащее ничком существо.*4 \(1d4 \+ 2\) колющего урона.*7 \(2d6\).*половину этого урона/);
has(24,/дистанция 60\/240 футов.*12 \(2d6\+5\).*7 \(2d6\).*Телосложения со Сл 16/);
has(28,/Мудрости со Сл 15.*ошеломлённой на 1 раунд/);
has(32,/19 \(3d12\).*ослеплённой на 4 раунда/);
has(33,/17 \(3d8 \+ 4\).*ослеплённой до конца своего следующего хода/);
assert.doesNotMatch(selected(32).russian,/следующего хода/);
assert.doesNotMatch(selected(33).russian,/4 раунда/);
has(36,/Харизмы со Сл 14.*ошеломлённой/);
assert.doesNotMatch(selected(36).russian,/очарованной/);
has(41,/Попадание: 1 колющего урона и 3 \(1d6\) урона некротической энергией.*Телосложения со Сл 11.*ослеплённой/);
has(45,/дистанция 80\/320 футов.*9 \(1d8\+5\).*7 \(2d6\).*Телосложения со Сл 16/);
has(60,/10 \(3d6\) урона звуком.*Телосложения со Сл 13.*оглохшей/);
has(62,/10 \(3d6\) урона кислотой.*Ловкости со Сл 16.*отравленной/);
assert.equal(selected(7).russianName,'Зловонный коготь (только в облике гигантской гиены или гибрида)');
assert.equal(selected(19).russianName,'Удар крыльями (в облике дракона или лебедя)');
assert.equal(selected(22).russianName,'Затаптывание (только верхом)');
assert.equal(selected(26).russianName,'Жало (только в истинном облике)');
for (const index of [2,10,11,12,15,17,18,19,20,21,22,27,35,38,42,44,47,59]) {
  assert.equal(selected(index).parameters.rule,'save-prone');
  has(index,/иначе сбивается с ног\.$/);
  assert.doesNotMatch(selected(index).russian,/следующего хода|на 1 минуту/);
}
if(fixture) assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:66,creatures:65,publications:7,liveFields,canonicalAttackChecks,sourceSpecificDurationsAndDamageRiders:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
