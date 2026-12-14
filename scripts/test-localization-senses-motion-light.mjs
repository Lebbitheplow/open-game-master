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
const review = read("docs/localization/upgrades/v0.44.1/senses-motion-light-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const repairs = read("src/lib/i18n/printed-source-repairs-ru.json");
assert.equal(review.entries.length, 156);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 144);
assert.equal(Object.keys(review.documents).length, 7);
assert.deepEqual(review.counts.byName, { Detect: 36, Illumination: 19, Teleport: 23, Move: 32, Amorphous: 25, "Heightened Smell": 20, Deathlights: 1 });
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
const uniqueBindings = new Map();
let liveFields = 0;
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(ruleQuantities(row.russianName), ruleQuantities(row.ability));
  assert.deepEqual(parseRulesBlocks(row.russian).map(block => block.kind), parseRulesBlocks(row.english).map(block => block.kind));
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ""), /[a-z]{3,}/i);
  const identity = `${row.registryKey}\0${row.ability}\0${row.sourceSha256}`;
  if (uniqueBindings.has(identity)) assert.equal(uniqueBindings.get(identity), row.russian);
  else uniqueBindings.set(identity, row.russian);
  const record = registry[row.registryKey];
  assert.equal(record.sourceName, row.name);
  assert.equal(record.sourceDocument, row.sourceTitle);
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
    actual.source = { name: entry.name, document: entry.document };
    const joined = repairs.filter(repair => repair.sourceName === row.name && repair.sourceDocument === row.sourceTitle && repair.section === section && repair.mode !== "append" && repair.fragments.some(fragment => fragment.name === row.ability && fragment.desc === row.english));
    const shown = printedBlockDisplay(actual, "ru")[section];
    if (joined.length) {
      assert.equal(joined.length, 1);
      assert.equal(shown.filter(item => item.name === joined[0].translation.name && item.desc === joined[0].translation.desc).length, 1);
      if (row.slug === "cave-troll-a5e") assert.equal(joined[0].translation.desc.split(row.russian).length - 1, 1, "The previously approved outcome remains visible exactly once inside its table");
    } else assert.equal(shown.filter(item => item.name === row.russianName && item.desc === row.russian).length, 1);
    liveFields++;
  }
}
assert.equal(uniqueBindings.size, 150);
assert.equal(review.entries.length - uniqueBindings.size, 6, "Repeated action/legendary UI paths share one approved complete translation");
const from = (slug, ability) => review.entries.find(row => row.slug === slug && row.ability === ability);
for (const row of review.entries.filter(row => row.ability === "Heightened Smell")) {
  assert.equal(row.document, "blackflag");
  assert.match(row.russian, new RegExp(`Внимательность существа равна ${row.parameters.fixedPerception}`));
  assert.doesNotMatch(row.russian, /преимуществ|бонус|проверку|Мудрост/);
}
assert.match(from("aboleth_bf", "Detect").russian, /автоматически.*все ловушки.*60 футов.*текущее местоположение/);
assert.doesNotMatch(from("aboleth_bf", "Detect").russian, /проверку|видит|видим/);
assert.doesNotMatch(from("derendian-moth-abomination", "Detect").russian, /Мудрост/);
assert.match(from("ankou-soul-herald", "Detect").russian, /120 футов.*Вместо этого.*нежити.*не более 1 часа.*1 мили/);
assert.match(from("angel-zirnitran", "Detect").russian, /Наследие драконьей крови/);
assert.doesNotMatch(from("adult-void-dragon", "Teleport").russian, /видит|видим/);
assert.doesNotMatch(from("balor-general-a5e", "Teleport").russian, /свободн|снаряжени/);
assert.match(from("balor_bf", "Teleport").russian, /надетым и переносимым снаряжением.*60 футов.*которое видит/);
assert.match(from("avatar-of-shoth", "Amorphous").russian, /вместе со своим снаряжением.*1 дюйм/);
assert.match(from("xecha", "Amorphous").russian, /1 фут.*снаряжение остаётся позади/);
assert.match(from("shoggoth", "Amorphous").russian, /дополнительно 1 фут перемещения.*другим штрафам/);
assert.match(from("gulon", "Amorphous").russian, /5 футов.*труднопроходимую.*Телосложения Сл 16.*отравленными на 1 минуту/);
const unresolved = from("giant-husk", "Amorphous");
assert.equal(unresolved.russian, "Как у оболочки.");
assert.equal(unresolved.definitionReference.status, "underlying-definition-absent-from-served-pack");
assert.match(unresolved.definitionReference.notEquivalentTo, /Black Flag/);
assert.doesNotMatch(from("spinosaurus", "Move").russian, /провоцированн/);
assert.match(from("spinosaurus-tob1-2023", "Move").russian, /не вызывая провоцированных атак/);
assert.match(from("hraesvelgr-tob1-2023", "Move").russian, /если.*в облике руха.*половины своей скорости полёта/);
assert.match(from("lich_bf", "Move").russian, /легендарное действие для горизонтального перемещения/);
assert.doesNotMatch(from("lich_bf", "Move").russian, /половины/);
assert.match(from("psychic-vampire", "Move").russian, /по горизонтали.*половины своей скорости/);
assert.match(from("lantern-beetle", "Illumination").russian, /После его смерти.*6 часов/);
const gaze = from("cave-sovereign", "Deathlights").russian;
assert.match(gaze, /Мудрости Сл 18.*5 или более.*ошеломлено.*В остальных случаях.*недееспособным.*0.*отвести взгляд.*немедленно/);
assert.doesNotMatch(gaze, /ослеплён/);
let uniqueFamilyFields = 0;
if (fixture) {
  const require = createRequire(import.meta.url), Database = require("better-sqlite3-multiple-ciphers");
  const db = new Database(fixture, { readonly: true, fileMustExist: true }), seen = new Set();
  const families = Object.fromEntries(Object.keys(review.completeUniqueFamilies).map(key => [key, 0]));
  assert.equal(getEntryDetail("monsters", "husk"), null, "Missing Husk is not silently resolved to another publication's Husk Demon");
  for (const { slug } of db.prepare("SELECT slug FROM monsters").all()) {
    const entry = getEntryDetail("monsters", slug);
    if (seen.has(entry.slug)) continue;
    seen.add(entry.slug);
    const block = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    block.source = { name: entry.name, document: entry.document };
    const shown = printedBlockDisplay(block, "ru");
    for (const section of ["traits", "actions", "bonus", "reactions", "legendary"]) for (const [index, ability] of (block[section] ?? []).entries()) if (Object.hasOwn(families, ability.name)) {
      assert.doesNotMatch((shown[section][index].name + " " + shown[section][index].desc).replace(/\b\d*d\d+\b/gi, ""), /[a-z]{3,}/i, `${slug}/${ability.name}: complete served family`);
      families[ability.name]++;
      uniqueFamilyFields++;
    }
  }
  db.close();
  assert.deepEqual(families, review.completeUniqueFamilies);
  assert.equal(uniqueFamilyFields, 282);
}
console.log(`Senses/motion/light: 156 source UI fields, 150 unique complete bindings, six shared paths, 144 creatures, exact fixed-score/automatic-detect/visibility/equipment/movement/squeezing/light distinctions, explicit missing Husk reference, unchanged commands and ru/en/fr/es/de passed. Actual fields: ${liveFields}; unique complete family fields: ${uniqueFamilyFields}.`);
