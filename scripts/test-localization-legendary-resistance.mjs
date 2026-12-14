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
const review = read("docs/localization/upgrades/v0.44.1/legendary-resistance-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
assert.equal(review.entries.length, 74);
assert.equal(review.entries.filter(row => row.ability.startsWith("Legendary Resistance")).length, 63);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 63);
assert.equal(Object.keys(review.documents).length, 5);
assert.equal(review.reusedPeerFields.length, 1);
assert.equal(review.reusedPeerFields[0].ability, "Incorporeal Movement");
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
    actual.source = { name: entry.name, document: entry.document };
    assert.equal(printedBlockDisplay(actual, "ru")[section][Number(index)].desc, row.russian);
    liveFields++;
  }
}
const from = (slug, ability = "Legendary Resistance") => review.entries.find(row => row.slug === slug && row.ability.startsWith(ability));
assert.match(from("adult-amethyst-dragon-a5e").russian, /телепатию и псионические способности/);
assert.match(from("adult-river-dragon-a5e").russian, /Текучая грация.*Мерцающая чешуя.*до начала/);
assert.match(from("adult-sapphire-dragon-a5e").russian, /До конца своего следующего хода.*не может использовать.*Предречение.*Прорицание.*Пророчество гибели/);
assert.match(from("adult-shadow-dragon-a5e").sourceCaveat, /Incorporeal Movement/);
assert.match(from("balor-general-a5e").russian, /меч-молния не наносит урона электричеством/);
assert.match(from("great-wyrm-green-dragon-a5e").russian, /КД уменьшается до 19/);
assert.match(from("great-wyrm-white-dragon-a5e").russian, /КД уменьшается до 18/);
assert.match(from("great-wyrm-red-dragon-a5e").russian, /КД уменьшается до 20/);
assert.match(from("pyrohydra-a5e").russian, /потрясённым/);
assert.doesNotMatch(from("pyrohydra-a5e").russian, /испуганным|ошеломлённым/);
assert.match(from("stone-colossus-a5e").russian, /теряя 20 хитов/);
assert.doesNotMatch(from("stone-colossus-a5e").russian, /урон/);
assert.match(from("ur-otyugh-a5e").russian, /Каждый раз.*на 10.*одно легендарное действие в каждом своём ходу/);
assert.match(from("titanic-kraken-a5e").russian, /реакцию, если она доступна/);
assert.match(from("adult-sapphire-dragon-a5e", "Prognosticate").russian, /100 лет.*67 процентов.*33 процента.*90 футов/);
assert.match(from("ancient-sapphire-dragon-a5e", "Prognosticate").russian, /300 лет.*75 процентов.*25 процентов.*120 футов/);
assert.match(from("adult-sapphire-dragon-a5e", "Foretell").russian, /d20.*до конца своего следующего хода.*любого броска d20/is);
assert.match(from("ancient-sapphire-dragon-a5e", "Prophesy Doom").russian, /периодический урон психической энергией.*Обречённый.*13 \(2d12\).*Гадание.*Связь с иным миром.*Предвидение/);
assert.match(from("titanic-dragon-turtle-a5e", "Retract").russian, /50 или более.*одной атаки или заклинания.*20 хитов.*скорость равна 0.*не может совершать реакции.*сопротивление всем видам урона.*до начала/);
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
    for (const section of ["traits", "actions", "bonus", "reactions", "legendary"]) for (const [index, ability] of (block[section] ?? []).entries()) if (ability.name.startsWith("Legendary Resistance")) {
      assert.doesNotMatch((shown[section][index].name + " " + shown[section][index].desc).replace(/\b\d*d\d+\b/gi, ""), /[a-z]{3,}/i, `${slug}: complete legendary-resistance family`);
      uniqueFamilyFields++;
    }
  }
  db.close();
  assert.equal(uniqueFamilyFields, 170);
}
console.log(`Legendary resistance: 74 complete source fields, 63 resistance definitions, 11 new peers, one untouched reused peer, exact costs/timings/AC/prediction variants, immutable source commands and ru/en/fr/es/de passed. Actual fields: ${liveFields}; unique complete family fields: ${uniqueFamilyFields}.`);
