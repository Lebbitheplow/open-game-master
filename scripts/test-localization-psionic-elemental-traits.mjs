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
const review = read("docs/localization/upgrades/v0.44.1/psionic-elemental-traits-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 50);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 4);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 44);
assert.equal(new Set(review.entries.map(row => row.document)).size, 2);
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
    assert.equal(printedBlockDisplay(actual, "ru")[field[1]][Number(field[2])].desc, row.russian);
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
const expected = new Map([["psionic-wave",6],["elemental-roar",20],["far-thoughts",12],["essence-link",12]]);
for (const [rule,count] of expected) assert.equal(review.entries.filter(row=>row.parameters.rule===rule).length,count);
for (const row of review.entries) {
 const p=row.parameters;
 if(p.rule==="psionic-wave") {
  assert.match(row.russian,/Каждое существо в пределах 20 футов совершает спасбросок Мудрости/);
  assert.ok(row.russian.includes(`Сл ${p.saveDc}`));
  assert.ok(row.russian.includes(`${p.damage} (${p.dice}) урона психической энергией`));
  assert.match(row.russian,/при провале или половину этого урона при успехе/);
  const trigger=p.disadvantageTrigger;
  if(trigger.startsWith("Confused")) { assert.match(row.russian,/в состоянии «Сбитый с толку»/); assert.doesNotMatch(row.russian,/очарован/); }
  else if(trigger.includes("charmed")) assert.match(row.russian,/очарованные драконом/);
  else assert.match(row.russian,/получающие продолжительный урон психической энергией/);
  assert.match(row.russian,/этот спасбросок с помехой/);
 } else if(p.rule==="elemental-roar") {
  assert.equal(row.document,"blackflag");assert.ok(row.field.startsWith("printed.legendary["));
  assert.match(row.russianName,/стоит 2 легендарных действия/);
  assert.match(row.russian,/не более чем двух существ по своему выбору в пределах 120 футов/);
  assert.match(row.russian,/спасброске Харизмы/);assert.ok(row.russian.includes(`Сл ${p.saveDc}`));
  assert.match(row.russian,/до конца своего следующего хода/);
  assert.match(row.russian,/теряет это сопротивление/);
  assert.match(row.russian,/сохраняет иммунитет, даже если провалит спасбросок/);
  assert.doesNotMatch(row.russian,/половину|двойной|игнорирует иммунитет/);
 } else if(p.rule==="far-thoughts") {
  assert.equal(row.document,"menagerie");
  assert.equal((row.russian.match(/100 миль/g)??[]).length,2);
  assert.match(row.russian,/псионическую способность или общается телепатически/);
  assert.match(row.russian,/Действием дракон может псионически наблюдать за знакомым/);
  assert.match(row.russian,/неограниченно долго и действием прекратить/);
  assert.match(row.russian,/физические органы чувств слепы и глухи/);
  assert.match(row.russian,/не требуются пища и вода/);
  assert.doesNotMatch(row.russian,/не требуются.*(?:воздух|сон)/);
 } else {
  assert.equal(row.document,"menagerie");
  assert.match(row.russian,/более чем в 1 миле/);assert.match(row.russian,/впервые входит/);
  assert.match(row.russian,/по одному уровню физического истощения и душевного истощения/);
  assert.match(row.russian,/только завершением продолжительного отдыха за пределами области/);
  assert.match(row.russian,/породит нового дракона сущности, на что могут уйти столетия/);
  assert.doesNotMatch(row.russian,/короткого отдыха|смерти после 6|на 24 часа/);
 }
}
console.log(`Psionic and elemental traits:50 full fields,44 creatures,2 publications,3 distinct psionic disadvantage triggers,resistance/immunity separation,dual A5E tracked conditions and indefinite senses projection passed. Actual fields:${liveFields}.`);
