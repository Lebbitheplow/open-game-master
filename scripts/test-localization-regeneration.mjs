import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { createRequire, register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const { parseRulesBlocks } = await import("../src/lib/help/rules-text.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const hash = text => createHash("sha256").update(text).digest("hex");
const review = read("docs/localization/upgrades/v0.44.1/regeneration-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
assert.equal(review.entries.length, 83);
assert.equal(review.entries.filter(row => row.ability.startsWith("Regeneration")).length, 79);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 79);
assert.equal(Object.keys(review.documents).length, 7);
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
const shape = text => parseRulesBlocks(text).map(block => ({ kind: block.kind, ...(block.kind === "list" ? { items: block.items.length } : {}) }));
let liveFields = 0, restoredLists = 0;
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(ruleQuantities(row.russianName), ruleQuantities(row.ability));
  assert.deepEqual(row.russian.match(/\b\d*d\d+\b/gi), row.english.match(/\b\d*d\d+\b/gi));
  if (row.sourceStructure) {
    assert.equal(row.slug, "mallqui");
    assert.equal(row.ability, "Water Sensitivity");
    assert.equal(hash(row.sourceStructure.rawEnglish), row.sourceStructure.rawSha256);
    assert.equal(row.sourceStructure.rawEnglish.replace(/\s/g, ""), row.english.replace(/\s/g, ""), "Restoring original list breaks must not change even one non-whitespace source character");
    assert.equal(parseRulesBlocks(row.russian).filter(block => block.kind === "list").reduce((n, block) => n + block.items.length, 0), 4);
    restoredLists++;
  }
  assert.deepEqual(shape(row.russian), shape(row.sourceStructure?.rawEnglish ?? row.english));
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ""), /[a-z]{3,}/i);
  const record = registry[row.registryKey];
  assert.equal(record.sourceName, row.name);
  assert.equal(record.sourceDocument, row.sourceTitle);
  assert.ok(record.legendary && typeof record.legendary === "object");
  assert.deepEqual(record.abilities[`${row.ability}\0${row.english}`], { name: row.russianName, desc: row.russian });
  const [, section, index] = /^printed\.(traits|actions|bonus|reactions|legendary)\[(\d+)\]$/.exec(row.field);
  const original = { name: row.ability, desc: row.english, engine: { kind: "source-rule", uses: 3 } };
  const block = { source: { name: row.name, document: row.sourceTitle }, traits: [], actions: [], reactions: [], legendary: [], [section]: [original] };
  const before = JSON.stringify(block);
  const shown = printedBlockDisplay(block, "ru")[section][0];
  assert.equal(shown.name, row.russianName);
  assert.equal(shown.desc, row.russian);
  assert.equal(shown.engine, original.engine);
  assert.equal(JSON.stringify(block), before);
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(printedBlockDisplay(block, locale), block);
  const custom = { ...block, source: { name: row.name, document: "My own book" } };
  assert.equal(printedBlockDisplay(custom, "ru"), custom);
  const edited = { ...block, [section]: [{ ...original, desc: `${original.desc} My additional rule.` }] };
  assert.equal(printedBlockDisplay(edited, "ru")[section][0], edited[section][0]);
  if (getEntryDetail) {
    const entry = getEntryDetail("monsters", row.slug);
    assert.equal(entry.name, row.name);
    assert.equal(entry.document, row.sourceTitle);
    const actual = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    assert.equal(actual[section][Number(index)].name, row.ability);
    assert.equal(actual[section][Number(index)].desc, row.english);
    if (row.sourceStructure) assert.equal(entry.data.special_abilities.find(ability => ability.name === row.ability).desc, row.sourceStructure.rawEnglish, "The restored list is checked against the exact raw source field, not reconstructed from Russian");
    actual.source = { name: entry.name, document: entry.document };
    assert.equal(printedBlockDisplay(actual, "ru")[section][Number(index)].desc, row.russian);
    liveFields++;
  }
}
assert.equal(restoredLists, 1);
const from = (slug, ability = "Regeneration") => review.entries.find(row => row.slug === slug && row.ability.startsWith(ability));
assert.match(from("cave-troll-a5e").russian, /излучением или оказывается на солнечном свету.*в его следующий ход.*окаменевает/);
assert.doesNotMatch(from("cave-troll-a5e").russian, /умирает|кислот|огнём/);
for (const slug of ["lake-troll", "laketroll-tob1-2023"]) assert.match(from(slug).russian, /10 хитов.*холодом или огнём.*лишь 5 хитов.*и холодом, и огнём.*не действует/);
assert.match(from("elder-vampire-a5e").russian, /не менее 1 хита.*с его прошлого хода.*урона излучением/);
assert.doesNotMatch(from("elder-vampire-a5e").russian, /солнечн|проточн|святой/);
assert.match(from("vampiric-knight").russian, /проточной воде.*урон излучением или урон от святой воды/);
assert.doesNotMatch(from("vampiric-knight").russian, /солнечн/);
assert.match(from("scrag-a5e").russian, /с начала своего прошлого хода.*не погружался в воду/);
assert.match(from("mallqui").russian, /Чувствительность к воде/);
assert.doesNotMatch(from("mallqui").russian, /излучением/);
assert.match(from("mallqui-tob1-2023").russian, /урон излучением/);
assert.match(from("folk-of-leng").russian, /5 хитов.*Даже если.*восстанавливаются в склепе Ленга/);
assert.match(from("folkofleng-tob1-2023").russian, /2 хита/);
assert.doesNotMatch(from("folkofleng-tob1-2023").russian, /склеп/);
assert.match(from("faceless-wanderer").russian, /последнюю 1 минуту.*Поглощения воспоминаний.*0.*способен регенерировать.*1d10 дней.*Пустоте.*навсегда/);
assert.match(from("faceless-wanderer", "Memory Drain").russian, /взрослого существа.*Интеллекта Сл 13.*14 \(4d6\).*значение её Интеллекта уменьшается на 1d4.*до 0.*Гуманоид.*1d4 часа.*короткого или продолжительного отдыха/);
assert.match(from("fleshdreg", "Disgorge Innards").russian, /9 \(2d8\).*в конце своего следующего хода.*в пределах 5 футов.*действие/);
assert.match(from("vine-troll-skeleton").russian, /10 футов.*сердце тролля/);
assert.doesNotMatch(from("vine-troll-skeleton").russian, /1 мили/);
assert.match(from("vinetrollskeleton-tob1-2023", "Tree Bound").russian, /1 мили.*немедленно уничтожается и не регенерирует/);
assert.match(from("zmey").russian, /все головы.*24 часа/);
assert.doesNotMatch(from("zmey-tob1-2023").russian, /голов|24/);
assert.equal(from("zmeyheadling-tob1-2023").definitionReference.slug, "zmey-tob1-2023");
assert.equal(from("zmeyheadling-tob1-2023").definitionReference.sourceSha256, from("zmey-tob1-2023").sourceSha256);
assert.match(from("zoryas").russian, /Его тело уничтожается/);
assert.doesNotMatch(from("zoryas").russian, /умирает/);
assert.doesNotMatch(from("mallqui", "Water Sensitivity").russian, /кислот|огн[её]м/);
let uniqueFamilyFields = 0;
if (fixture) {
  const require = createRequire(import.meta.url), Database = require("better-sqlite3-multiple-ciphers");
  const db = new Database(fixture, { readonly: true, fileMustExist: true }), seen = new Set();
  for (const { slug } of db.prepare("SELECT slug FROM monsters").all()) {
    const entry = getEntryDetail("monsters", slug);
    if (seen.has(entry.slug)) continue;
    seen.add(entry.slug);
    const block = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    block.source = { name: entry.name, document: entry.document };
    const shown = printedBlockDisplay(block, "ru");
    for (const section of ["traits", "actions", "bonus", "reactions", "legendary"]) for (const [index, ability] of (block[section] ?? []).entries()) if (ability.name.startsWith("Regeneration")) {
      assert.doesNotMatch((shown[section][index].name + " " + shown[section][index].desc).replace(/\b\d*d\d+\b/gi, ""), /[a-z]{3,}/i, `${slug}: complete regeneration family`);
      uniqueFamilyFields++;
    }
  }
  db.close();
  assert.equal(uniqueFamilyFields, 84);
  assert.equal(uniqueFamilyFields, review.completeUniqueRegenerationFamilyFields);
}
console.log(`Regeneration: 83 complete source fields, 79 regeneration definitions, four complete peers, all source edition/OR-AND/zero-HP/time/score-drain distinctions, one restored original four-item list, unchanged source commands and ru/en/fr/es/de passed. Actual fields: ${liveFields}; unique complete family fields: ${uniqueFamilyFields}.`);
