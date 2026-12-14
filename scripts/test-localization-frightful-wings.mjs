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
const review = read("docs/localization/upgrades/v0.44.1/frightful-wings-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
assert.equal(review.entries.length, 87);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 54);
assert.equal(Object.keys(review.documents).length, 6);
assert.deepEqual(review.counts.byName, { "Frightful Presence": 45, "Wing Attack (Costs 2 Actions)": 42 });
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
    assert.equal(printedBlockDisplay(actual, "ru")[section][Number(index)].desc, row.russian);
    liveFields++;
  }
}
assert.equal(uniqueBindings.size, 85);
assert.equal(review.entries.length - uniqueBindings.size, 2, "Repeated action/legendary UI paths share one approved complete translation");
const from = (slug, ability) => review.entries.find(row => row.slug === slug && row.ability === ability);
const wing = slug => from(slug, "Wing Attack (Costs 2 Actions)");
const fear = slug => from(slug, "Frightful Presence");
for (const row of review.entries.filter(row => row.ability === "Frightful Presence")) {
  assert.match(row.russian, /осознающее его присутствие/);
  assert.doesNotMatch(row.russian, /которое видит|видит его/);
  assert.match(row.russian, /Мудрости Сл.*испуганным на 1 минуту/);
  assert.equal(row.russian.includes("может повторять"), row.parameters.repeatOptional);
  assert.equal(row.russian.includes("или действие эффекта на нём заканчивается"), row.parameters.immunityOnEffectEnd);
  assert.match(row.russian, /иммунитет к «Ужасающему присутствию» существа, использовавшего эту способность.*24 часа/);
}
assert.equal(fear("jotun-giant").parameters.dc, 19);
assert.equal(fear("jotun-giant").parameters.immunityOnEffectEnd, false);
assert.equal(fear("jotun-tob1-2023").parameters.dc, 20);
assert.equal(fear("jotun-tob1-2023").parameters.immunityOnEffectEnd, true);
assert.equal(fear("sarcophagus-slime").parameters.rangeFeet, 60);
assert.equal(fear("tarrasque_bf").parameters.dc, 27);
assert.equal(fear("ancient-mithral-dragon").parameters.dc, 21);
assert.equal(fear("ancientmithraldragon-tob1-2023").parameters.dc, 20);
assert.equal(wing("adult-sea-dragon").parameters.rangeFeet, 15);
assert.equal(wing("adultseadragon-tob1-2023").parameters.rangeFeet, 10);
assert.equal(wing("adult-sea-dragon").parameters.postMove.swimFraction, 0.5);
assert.equal(wing("adultseadragon-tob1-2023").parameters.postMove.swimFraction, 0.5);
assert.equal(wing("ancient-sea-dragon").parameters.postMove.swimFraction, 1);
assert.equal(wing("ancientseadragon-tob1-2023").parameters.postMove.swimFraction, 1);
assert.match(wing("adult-sea-dragon").russian, /до половины своей скорости плавания/);
assert.doesNotMatch(wing("ancient-sea-dragon").russian, /половины своей скорости плавания/);
assert.equal(wing("lamassu").parameters.postMove.flyFraction, 1);
assert.doesNotMatch(wing("lamassu").russian, /половины/);
assert.equal(wing("ancient-mithral-dragon").parameters.dice, "2d8 + 9");
assert.equal(wing("ancient-wind-dragon").parameters.dice, "2d10 + 9");
assert.equal(wing("adult-mithral-dragon").parameters.dc, 21);
assert.equal(wing("adult-mithral-dragon").parameters.averageDamage, 15);
assert.equal(wing("adultmithraldragon-tob1-2023").parameters.dc, 20);
assert.equal(wing("adultmithraldragon-tob1-2023").parameters.averageDamage, 13);
for (const row of review.entries.filter(row => row.ability === "Wing Attack (Costs 2 Actions)")) {
  assert.equal(row.parameters.legendaryActionCost, 2);
  assert.match(row.russianName, /2 действия/);
  assert.match(row.russian, /Ловкости Сл.*дробящего урона и падает ничком/);
  assert.doesNotMatch(row.russian, /половину.*урона при успехе/);
  assert.equal(row.russian.includes("не вызывая провоцированных атак"), row.parameters.postMove.withoutOpportunityAttacks);
  if (row.document === "blackflag") assert.equal(row.parameters.postMove.withoutOpportunityAttacks, true);
}
let servedFamilyFields = 0;
if (fixture) {
  const require = createRequire(import.meta.url), Database = require("better-sqlite3-multiple-ciphers");
  const db = new Database(fixture, { readonly: true, fileMustExist: true }), seen = new Set(), familyBindings = new Set();
  const families = Object.fromEntries(Object.keys(review.completeServedFieldPathsByName).map(key => [key, 0]));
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
      servedFamilyFields++;
      familyBindings.add(JSON.stringify([entry.document, entry.name, ability.name, hash(ability.desc)]));
    }
  }
  db.close();
  assert.deepEqual(families, review.completeServedFieldPathsByName);
  assert.equal(servedFamilyFields, 146);
  assert.equal(familyBindings.size, 144);
}
console.log(`Frightful presence/wings: 87 source UI fields, 85 unique complete bindings, two shared paths, 54 creatures, source-version immunity/awareness/save/cost/dice/movement distinctions and unchanged commands passed. Actual fields: ${liveFields}; complete family fields: ${servedFamilyFields}.`);
