import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { parseRulesBlocks } = await import("../src/lib/help/rules-text.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const hash = text => createHash("sha256").update(text).digest("hex");
const review = read("docs/localization/upgrades/v0.44.1/innate-spellcasting-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
assert.deepEqual(review.counts, { fields: 166, creatures: 166, publications: 4, spellReferences: 969 });
assert.equal(review.entries.length, 166);
assert.equal(review.rejected.length, 97, "Complex source definitions are accounted for separately by qualified-innate-spellcasting-review, never partially translated by this simple preparer");
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
let liveFields = 0, spellReferences = 0;
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.equal(row.ability, "Innate Spellcasting");
  assert.equal(row.russianName, "Врождённое колдовство");
  assert.equal(row.license, "Open Gaming License");
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(parseRulesBlocks(row.russian).map(block => block.kind), parseRulesBlocks(row.english).map(block => block.kind));
  assert.doesNotMatch(row.russian, /[a-z]{3,}/i);
  const record = registry[row.registryKey];
  assert.equal(record.sourceName, row.name);
  assert.equal(record.sourceDocument, row.sourceTitle);
  assert.deepEqual(record.abilities[`${row.ability}\0${row.english}`], { name: row.russianName, desc: row.russian });
  const original = { name: row.ability, desc: row.english, engine: { kind: "source-rule", uses: 3 } };
  const block = { source: { name: row.name, document: row.sourceTitle }, traits: [original], actions: [], reactions: [], legendary: [] };
  const frozen = JSON.stringify(block);
  assert.equal(printedBlockDisplay(block, "ru").traits[0].desc, row.russian);
  assert.equal(printedBlockDisplay(block, "ru").traits[0].engine, original.engine);
  assert.equal(JSON.stringify(block), frozen);
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(printedBlockDisplay(block, locale), block);
  const custom = { ...block, source: { name: row.name, document: "My own book" } };
  assert.equal(printedBlockDisplay(custom, "ru"), custom);
  const edited = { ...block, traits: [{ ...original, desc: `${original.desc} My additional rule.` }] };
  assert.equal(printedBlockDisplay(edited, "ru").traits[0], edited.traits[0]);
  for (const group of row.parameters.groups) {
    assert.ok(group.references.length > 0);
    assert.match(group.rate, /^(?:constant|at will|\d+\/(?:day|week|month)(?: each)?)$/);
    for (const ref of group.references) {
      assert.ok(ref.sourceSlugs.length);
      assert.ok(row.russian.includes(`«${ref.russianName}»`));
      if (getEntryDetail) for (const slug of ref.sourceSlugs) {
        const spell = getEntryDetail("spells", slug);
        assert.equal(spell.name, ref.englishName);
        assert.equal(contentName("spells", spell, "ru"), ref.russianName);
      }
      spellReferences++;
    }
  }
  if (getEntryDetail) {
    const entry = getEntryDetail("monsters", row.slug);
    assert.equal(entry.document, row.sourceTitle);
    const actual = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    const [, section, index] = /^printed\.(traits|actions)\[(\d+)\]$/.exec(row.field);
    assert.equal(actual[section][Number(index)].desc, row.english);
    actual.source = { name: entry.name, document: entry.document };
    assert.equal(printedBlockDisplay(actual, "ru")[section][Number(index)].desc, row.russian);
    liveFields++;
  }
}
assert.equal(spellReferences, 969);
const from = slug => review.entries.find(row => row.slug === slug).russian;
assert.match(from("angelic-enforcer"), /используя только вербальные компоненты/);
assert.match(from("dullahan"), /без материальных и соматических компонентов/);
assert.match(from("clurichaun"), /в качестве компонента только алкоголь/);
assert.doesNotMatch(from("aridni"), /без .*компонент|только .*компонент/, "An omitted component exemption is not invented");
assert.match(from("yumerai"), /По 1 разу в день каждое/);
assert.doesNotMatch(from("aridni"), /По 3 раза/, "A shared daily limit does not become an independent limit for each spell");
assert.match(from("apau-perape"), /^Существо обладает врождённым колдовством\./, "The introductory source sentence remains represented");
console.log(`Innate spellcasting: 166 complete source-qualified fields, 969 canonical spell references, all component and usage restrictions, exact quantities, source formatting, author edits and ru/en/fr/es/de passed. Actual public fields: ${liveFields}.`);
