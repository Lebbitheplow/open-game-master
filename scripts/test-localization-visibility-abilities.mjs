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
const review = read("docs/localization/upgrades/v0.44.1/visibility-abilities-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 66);
assert.equal(review.entries.filter(row => row.ability === "Invisibility").length, 46);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 46);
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
  const original = { name: row.ability, desc: row.english, engine: { kind: "unchanged", id: "invisibility", counter: 3 } };
  block[field[1]].push(original);
  const frozen = JSON.stringify(block);
  const result = printedBlockDisplay(block, "ru")[field[1]][0];
  assert.equal(result.name, row.russianName);
  assert.equal(result.desc, row.russian);
  assert.strictEqual(result.engine, original.engine);
  assert.equal(JSON.stringify(block), frozen);
  for (const locale of ["en", "fr", "es", "de"]) assert.strictEqual(printedBlockDisplay(block, locale), block);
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
  if (row.ability === "Invisibility") {
    bySlug.set(row.slug, row);
    assert.equal(/concentrat/i.test(row.english), /концентраци/i.test(row.russian), "Concentration is neither removed nor invented");
    assert.equal(/magically/i.test(row.english), /магически/i.test(row.russian));
    assert.equal(/equipment|items/i.test(row.english), /снаряжени/i.test(row.russian));
  }
}
for (const slug of ["faerie-dragon-a5e", "faerie-dragon-familiar-a5e"]) {
  assert.match(bySlug.get(slug).russian, /теряет сознание.*Благодушное дыхание.*Призматический свет.*Звериная форма/);
  assert.doesNotMatch(bySlug.get(slug).russian, /атакует|накладывает заклинание|концентраци/);
}
assert.match(bySlug.get("pixie-a5e").russian, /недееспособной.*бонусным действием/);
assert.match(bySlug.get("eldershadowdrake-tob1-2023").russian, /начинает ход на солнечном свету/);
assert.match(bySlug.get("eldershadowdrake-tob1-2023").russian, /должен находиться в тусклом свете или темноте/);
assert.match(bySlug.get("dokkaebi").russian, /Без своей шляпы/);
assert.match(bySlug.get("invisible_stalker_bf").russian, /уже учтено/);
assert.match(bySlug.get("moon-nymph").russian, /темноте и при ярком свете.*лишь в тусклом свете/);
assert.doesNotMatch(bySlug.get("pombero").russian, /концентраци/);
const related = name => review.entries.filter(row => row.ability === name);
for (const row of related("Beast Form (1/Day, 50+ Years Old Only)")) {
  assert.match(row.sourceCaveat, /missing restriction/);
  assert.doesNotMatch(row.russian, /бонусн/);
  assert.match(row.russian, /статистика.*остаётся неизменной/);
}
assert.match(related("Beckon")[0].russian, /реакцией.*не избегает провоцированных атак/s);
assert.match(related("Charming Touch (Recharge 5-6)")[0].russian, /конце каждой минуты/);
assert.match(related("Slumbering Song")[0].russian, /спасброске Харизмы.*меньше половины/s);
assert.match(related("Shadow-Stealing Ray (Recharge 5-6)")[0].russian, /не более пяти теней/);
assert.match(related("Seize Strand")[0].russian, /Харизмы Сл 16.*8 часов.*24 часа/s);
console.log(`Visibility abilities: 46 complete Invisibility variants + 20 referenced definitions; seven source publications, concentration/trigger/equipment distinctions and canonical boundaries passed. Actual source fields: ${liveFields}.`);
