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
const review = read("docs/localization/upgrades/v0.44.1/senses-movement-swarm-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 272);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 251);
assert.equal(Object.keys(review.documents).length, 7);
assert.deepEqual(review.counts.bySection, { "printed.traits": 265, "printed.actions": 5, "printed.legendary": 1, "printed.reactions": 1 });
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
let liveFields = 0;
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(ruleQuantities(row.russianName), ruleQuantities(row.ability));
  assert.deepEqual(row.russian.match(/\b\d*d\d+\b/gi), row.english.match(/\b\d*d\d+\b/gi));
  assert.deepEqual(parseRulesBlocks(row.russian).map(block => block.kind), parseRulesBlocks(row.english).map(block => block.kind));
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ""), /[a-z]{3,}/i);
  const record = registry[row.registryKey];
  assert.equal(record.sourceName, row.name);
  assert.equal(record.sourceDocument, row.sourceTitle);
  assert.deepEqual(record.abilities[`${row.ability}\0${row.english}`], { name: row.russianName, desc: row.russian });
  const section = /^printed\.(\w+)\[(\d+)\]$/.exec(row.field);
  assert.ok(section);
  const original = { name: row.ability, desc: row.english, engine: { kind: "source-rule", uses: 3 } };
  const block = { source: { name: row.name, document: row.sourceTitle }, traits: [], actions: [], reactions: [], legendary: [], [section[1]]: [original] };
  const frozen = JSON.stringify(block);
  const shown = printedBlockDisplay(block, "ru")[section[1]][0];
  assert.equal(shown.name, row.russianName);
  assert.equal(shown.desc, row.russian);
  assert.equal(shown.engine, original.engine);
  assert.equal(JSON.stringify(block), frozen);
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(printedBlockDisplay(block, locale), block);
  const edited = { ...block, [section[1]]: [{ ...original, desc: `${original.desc} My own rule.` }] };
  assert.equal(printedBlockDisplay(edited, "ru")[section[1]][0], edited[section[1]][0]);
  const custom = { ...block, source: { name: row.name, document: "My own book" } };
  assert.equal(printedBlockDisplay(custom, "ru"), custom);
  if (getEntryDetail) {
    const entry = getEntryDetail("monsters", row.slug);
    assert.equal(entry.name, row.name);
    assert.equal(entry.document, row.sourceTitle);
    const actual = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    const ability = actual[section[1]][Number(section[2])];
    assert.equal(ability.name, row.ability);
    assert.equal(ability.desc, row.english);
    actual.source = { name: entry.name, document: entry.document };
    assert.equal(printedBlockDisplay(actual, "ru")[section[1]][Number(section[2])].desc, row.russian);
    liveFields++;
  }
}
const from = (slug, ability) => review.entries.find(row => row.slug === slug && (!ability || row.ability === ability));
assert.match(from("shellycoat").russian, /окаменевает после 5 \(2d4\).*непрерывного.*прямого естественного/);
assert.doesNotMatch(from("shellycoat").russian, /помех/);
assert.match(from("vaettir").russian, /проверки характеристик/);
assert.match(from("kobold_bf", "Sunlight Sensitivity").russian, /Внимательность.*равна 3/);
assert.doesNotMatch(from("kobold-broodguard-a5e", "Sunlight Sensitivity").russian, /Мудрост/);
assert.match(from("glass-gator").russian, /15 футов из воды.*10 футов на суше/);
assert.doesNotMatch(from("glass-gator").russian, /высоту/);
assert.match(from("glassgator-tob1-2023").russian, /в высоту до 10 футов/);
assert.match(from("horakh").russian, /20 футов.*10 футов/);
assert.match(from("horakh-tob1-2023").russian, /30 футов.*15 футов/);
assert.match(from("niya-atha-warrior").russian, /не может.*пока увеличено/);
assert.doesNotMatch(from("vampire-assassin-a5e", "Spider Climb").russian, /без проверки/);
assert.match(from("angler-worm", "Spider Climb").russian, /других червей-удильщиков/);
assert.match(from("blood-hag").russian, /90 футов.*30 футов/);
assert.match(from("bloodhag-tob1-2023").russian, /60 футов.*1 мили/);
assert.doesNotMatch(from("culicoid").russian, /конструкт|нежит|ниже максимума/);
assert.match(from("blood-barnacle").russian, /хиты ниже максимума/);
assert.doesNotMatch(from("blood-flurry", "Blood Sense").russian, /ниже максимума/);
assert.match(from("swarm-vampire-blossom", "Blood Sense").russian, /В остальном рой слеп/);
assert.match(from("animated-instrument-symphony", "Swarm").russian, /Маленького музыкального инструмента.*кроме как.*Гармонизация/);
assert.match(from("imperator-penguin-swarm", "Swarm").russian, /Среднего пингвина/);
assert.doesNotMatch(from("swarmofwolfspirits-tob1-2023").russian, /отверстие/);
assert.match(from("astral-devourer", "Serpent Spray (Recharge 6)").russian, /наибольшему колющему урону.*одной цели/);
assert.match(from("astral-devourer", "Recombine").russian, /не могут превышать.*Среднего размера/);
assert.match(from("bone-collective", "Wyrmblood Venom (Injury)").russian, /1d6 урона Харизме.*четыре часа.*двух спасбросках подряд.*24 часа/);
assert.doesNotMatch(from("bone-collective", "Wyrmblood Venom (Injury)").russian, /Высшее восстановление|урона психической энергией/);
let completeNamedFields = 0;
if (fixture) {
  const require = createRequire(import.meta.url);
  const db = new (require("better-sqlite3-multiple-ciphers"))(fixture, { readonly: true, fileMustExist: true });
  const names = new Set(["Devil's Sight", "Turn Resistance", "Sunlight Sensitivity", "Spider Climb", "Standing Leap", "Blood Sense", "Immortal Nature", "Siege Monster", "Brute", "Swarm"]);
  const seen = new Set();
  for (const { slug } of db.prepare("SELECT slug FROM monsters").all()) {
    const entry = getEntryDetail("monsters", slug);
    if (!entry || seen.has(entry.slug) || !review.documents[entry.documentSlug]) continue;
    seen.add(entry.slug);
    const block = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    if (!block) continue;
    block.source = { name: entry.name, document: entry.document };
    const displayed = printedBlockDisplay(block, "ru");
    for (const section of ["traits", "actions", "reactions", "legendary"]) for (const [index, ability] of block[section].entries()) if (names.has(ability.name)) {
      assert.doesNotMatch(displayed[section][index].desc.replace(/\b\d*d\d+\b/gi, ""), /[a-z]{3,}/i, `${entry.slug}/${ability.name}: every actual field in this named family, including older bindings`);
      completeNamedFields++;
    }
  }
  db.close();
  assert.ok(completeNamedFields >= 266);
}
console.log(`Senses/movement/swarm: 272 complete source fields / 251 creatures / seven publications; ${liveFields} actual fields and ${completeNamedFields} complete named-family fields checked. Edition variants, source exceptions, quantities, Markdown, author boundaries and foreign locales passed.`);
