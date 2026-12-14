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
const review = read("docs/localization/upgrades/v0.44.1/conditional-attack-grammar-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 59);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 33);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 54);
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
const expectedRules={'versatile':16,'ignite':4,'prone-and-push':3,'grapple-only':1,'conditional-save-prone':13,'save-repeat':14,'conditional-save-condition':5,'conditional-grapple':3};
for(const [rule,count]of Object.entries(expectedRules))assert.equal(review.entries.filter(row=>row.parameters.rule===rule).length,count);
for(const row of review.entries){
 const {rule,tailParameters:parameters}=row.parameters;
 if(rule==='versatile'){
  assert.equal(row.parameters.damage.length,1);
  assert.ok(row.russian.includes('или '+parameters[0]+' ('+parameters[1]+')'));
  assert.match(row.russian,/двумя руками/);
  assert.equal(row.russian.includes('для рукопашной атаки'),Boolean(parameters[3]));
 }
 if(rule==='save-repeat'){
  assert.match(row.russian,/Цель может повторять спасбросок в конце каждого своего хода, оканчивая эффект на себе при успехе/);
  assert.doesNotMatch(row.russian,/в начале своего хода/);
 }
 if(rule==='conditional-grapple'||rule==='grapple-only'){
  assert.match(row.russian,/схвачена \(Сл высвобождения \d+\)/);
  assert.doesNotMatch(row.russian,/опутан|спасбросок Силы/);
 }
 if(rule==='ignite'){
  assert.match(row.russian,/существо или горючий предмет.*какое-либо существо.*действие.*начале каждого своего хода/);
  assert.doesNotMatch(row.russian,/бонусное действие|спасбросок/);
 }
}
has(0,/досягаемость 15 футов или дистанция 20\/60 футов.*15 \(3d6\+5\).*18 \(3d8\+5\).*двумя руками для рукопашной атаки/);
has(3,/38 \(8d6 \+ 10\).*14 \(4d6\).*Силы со Сл 25.*до 30 футов и сбивается с ног/);
has(4,/12 \(3d4 \+ 5\).*4 \(1d8\).*Сл высвобождения 16/);
has(6,/Большого размера или меньше.*Силы со Сл 14.*сбивается с ног/);
has(7,/6 \(1d6\+3\).*13 \(3d8\).*Телосложения со Сл 14.*отравленной на 1 минуту/);
has(13,/Если цель — существо.*Мудрости со Сл 16.*ошеломлённой до конца своего следующего хода/);
has(14,/Если цель — существо.*Мудрости со Сл 16.*испуганной до конца своего следующего хода/);
assert.doesNotMatch(selected(13).russian,/испуганной/);
has(20,/парализованной на 1 минуту/);
has(21,/Среднего размера или меньше.*Силы со Сл 13/);
has(28,/10 \(1d8 \+ 6\).*11 \(1d10 \+ 6\)/);
assert.equal(selected(28).russianName,'Длинный меч +1 (только в смертном или ангельском облике)');
assert.equal(selected(40).russianName,'Клешня');
has(40,/Большого размера или меньше.*Сл высвобождения 15/);
has(44,/2 \(1d6 - 1\).*3 \(1d8 - 1\)/);
assert.equal(selected(45).russianName,'Секира (только в облике палача)');
has(47,/Большого размера или меньше.*Сл высвобождения 18/);
has(51,/20 \(3d6\+10\).*13 \(3d8\).*Силы со Сл 27/);
has(53,/атака заклинанием.*21 \(6d6\) урона силовым полем.*Телосложения со Сл 18.*ошеломлённой на 1 минуту/);
assert.equal(selected(53).parameters.kind,'Spell');
if(fixture) assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:59,creatures:54,publications:7,liveFields,canonicalAttackChecks,completeTailStructures:8,sourceSpecificDurationsAndDamageRiders:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
