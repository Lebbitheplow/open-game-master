import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const { parseAttack } = await import("../src/lib/bestiary/attack-parse.ts");
const { ruleQuantities } = await import("./lib/localization-rule-quantities.mjs");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const review = read("docs/localization/upgrades/v0.43.2/complete-attack-projection-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
const terminologyCorrections = read("docs/localization/upgrades/v0.45.0/term-corrections.json").entries;
const correctedOwners = new Set();
const expectedTitle = row => {
  const matches = terminologyCorrections.filter(correction => correction.field === "name" && correction.registryKey === row.registryKey && correction.ability === row.ability && correction.english === row.english);
  assert.ok(matches.length <= 1);
  if (!matches.length) return row.russianName;
  const correction = matches[0];
  assert.equal(correction.sourceName, row.name); assert.equal(correction.sourceDocument, row.sourceTitle);
  assert.equal(correction.previousRussianName, row.russianName);
  assert.equal(correction.previousRussian, row.russian); assert.equal(correction.russian, row.russian, "Only the already reviewed weapon/anatomy title changes");
  assert.deepEqual(registry[row.registryKey].abilities[`${row.ability}\0${row.english}`], { name: correction.russianName, desc: row.russian });
  correctedOwners.add(row.registryKey);
  return correction.russianName;
};
assert.equal(review.entries.length, 1468);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 1124);
const typeWords = { acid: "кислотой", bludgeoning: "дробящего", cold: "холодом", fire: "огнём", force: "силовым полем", lightning: "электричеством", necrotic: "некротической энергией", piercing: "колющего", poison: "ядом", psychic: "психической энергией", radiant: "излучением", slashing: "рубящего", thunder: "звуком" };
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(row.russian.match(/\d+/g), row.english.match(/\d+/g), "Each number remains in the same source-clause order");
  assert.deepEqual(row.russian.match(/\d+d\d+(?:\s*[+−-]\s*\d+(?:d\d+)?)?/g), row.english.match(/\d+d\d+(?:\s*[+−-]\s*\d+(?:d\d+)?)?/g), "Dice and signed modifiers are unchanged");
  const attackKind = /^[_*]*(Melee or Ranged|Melee|Ranged) (Weapon|Spell) Attack:/.exec(row.english);
  assert.ok(attackKind);
  assert.ok(row.russian.startsWith(attackKind[1] === "Melee or Ranged" ? "Рукопашная или дальнобойная" : attackKind[1] === "Melee" ? "Рукопашная" : "Дальнобойная"));
  assert.ok(row.russian.includes(attackKind[2] === "Weapon" ? "атака оружием:" : "атака заклинанием:"));
  for (const [english, russian] of Object.entries(typeWords)) assert.equal((row.english.match(new RegExp(`\\b${english} damage`, "g")) ?? []).length, (row.russian.match(new RegExp(russian, "g")) ?? []).length, `${row.slug}: ${english} damage clauses are neither replaced nor dropped`);
  assert.doesNotMatch(row.russian.replace(/\d+d\d+/g, ""), /[A-Za-z]{3,}/);
  const record = registry[row.registryKey];
  assert.equal(record.sourceName, row.name);
  assert.equal(record.sourceDocument, row.sourceTitle);
  const original = { name: row.ability, desc: row.english, engine: { dice: "1d8+4" } };
  const block = { source: { name: row.name, document: row.sourceTitle, rulebook: "aboleth" }, traits: [], actions: [original], reactions: [], legendary: [] };
  const before = JSON.stringify(block);
  const shown = printedBlockDisplay(block, "ru");
  assert.equal(shown.actions[0].name, expectedTitle(row));
  assert.equal(shown.actions[0].desc, row.russian);
  assert.equal(shown.actions[0].engine, original.engine);
  assert.equal(JSON.stringify(block), before);
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(printedBlockDisplay(block, locale), block);
  const edited = { ...block, actions: [{ ...original, desc: `${original.desc} My own addition.` }] };
  assert.equal(printedBlockDisplay(edited, "ru").actions[0], edited.actions[0], "Edited author prose is never partially replaced");
  const own = { ...block, source: { ...block.source, document: "My own book" } };
  assert.equal(printedBlockDisplay(own, "ru"), own, "A copied page link cannot impersonate the source publication");
  const parsed = parseAttack({ name: row.ability, desc: row.english });
  if (parsed) assert.equal(Number(/([+−-]\d+) к попаданию/.exec(row.russian)[1].replace("−", "-")), parsed.toHit, "The displayed attack bonus agrees with the independent engine parser");
}
let liveFields = 0;
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), "f5538c67290b5b63dba2ace3d3de4b9f7776446aa917228785cd471c541c756c", "Only the pinned public fixture is permitted");
  const { getEntryDetail } = await import("../src/lib/content/index.ts");
  const cached = new Map();
  for (const row of review.entries) {
    let block = cached.get(row.slug);
    if (!block) {
      const entry = getEntryDetail("monsters", row.slug);
      assert.equal(entry.name, row.name);
      assert.equal(entry.document, row.sourceTitle);
      const data = entry.data;
      block = printedBlockOf(data, data.actions ?? [], data.special_abilities ?? [], data.bonus_actions ?? []);
      assert.ok(block);
      block.source = { name: entry.name, document: entry.document };
      cached.set(row.slug, block);
    }
    const [, field, index] = /^printed\.(\w+)\[(\d+)\]$/.exec(row.field);
    assert.equal(block[field][index].name, row.ability);
    assert.equal(block[field][index].desc, row.english);
    assert.equal(printedBlockDisplay(block, "ru")[field].filter(item => item.name === expectedTitle(row) && item.desc === row.russian).length, 1, "The whole original attack remains visible exactly once after any preceding source-boundary joins");
    liveFields++;
  }
}
assert.deepEqual([...correctedOwners].sort(), ["pack:cc:oliphaunt", "pack:cc:pech", "pack:cc:pech-lithlord", "pack:cc:pech-stonemaster"].sort(), "All four prior terminology corrections are explicit; the other 1464 titles stay pinned");
console.log(`Complete source-qualified attacks: 1468 fields, 1124 creatures, 6 publications; ru projection, other-locale identity, numeric/dice/type integrity and author negatives passed. Actual pinned public fields checked: ${liveFields}.`);
