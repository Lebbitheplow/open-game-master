import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { reviewedRulesText, displayRulesText } = await import("../src/lib/i18n/rules-display-logic.ts");
const { workshopPublishedText } = await import("../src/lib/i18n/workshop-display-logic.ts");
const { parseRulesBlocks } = await import("../src/lib/help/rules-text.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const hash = text => createHash("sha256").update(text).digest("hex");
const review = read("docs/localization/upgrades/v0.44.1/srd-equipment-description-review.json");
const display = read("src/lib/i18n/ru-display.json");
const book = read("src/lib/rulebook/srd-5.1.json").pages;
const russianBook = read("src/lib/rulebook/srd-5.1-ru.json").pages;
assert.equal(review.entries.length, 206);
assert.equal(review.entries.flatMap(row => row.bindings).length, 246);
assert.equal(review.entries.filter(row => row.sourcePage).length, 41);
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256, "Only the pinned public pack is read");
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
let liveFields = 0;
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(display[row.english], row.russian);
  assert.match(row.russian, /[а-яё]/i);
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b|\{#[^}]+\}/gi, ""), /[A-Za-z]{3,}/);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english), "All capacities, DCs, damage dice, charges and durations survive");
  // Percentile ranges are checked as cell quantities below; their hyphen
  // is not a negative modifier. A typographic sentence dash is not one
  // either. Arithmetic signs in bonuses and dice remain checked.
  const signed = value => value.replace(/−/g, "-").replace(/\b\d+\s*[-–]\s*\d+\b/g, "")
    .match(/[+-]\s*\d+(?:d\d+)?/g)?.map(term => term.replace(/\s/g, "")).sort() ?? [];
  assert.deepEqual(signed(row.russian), signed(row.english), `${row.bindings[0].slug}: signs of bonuses and penalties preserved`);
  assert.deepEqual(row.russian.match(/\b\d*d\d+\b/gi), row.english.match(/\b\d*d\d+\b/gi), "Dice are unchanged");
  assert.equal(displayRulesText("ru", row.english), row.russian);
  assert.equal(reviewedRulesText("ru", row.english), row.russian);
  const edited = `${row.english}\nMy own rule in English.`;
  assert.equal(reviewedRulesText("ru", edited), edited, "No fragment matching of an edited field");
  assert.equal(workshopPublishedText({ copiedFrom: { source: "homebrew" } }, row.english, "ru"), row.english);
  assert.equal(workshopPublishedText({}, row.english, "ru"), row.english, "Unmarked author prose remains literal");
  assert.equal(workshopPublishedText({ copiedFrom: { source: "published" } }, row.english, "ru"), row.russian);
  assert.equal(workshopPublishedText({ copiedFrom: { source: "published" } }, row.english.trim(), "ru"), row.russian, "An upstream-trimmed saved source keeps its complete display projection");
  for (const locale of ["en", "fr", "es", "de"]) {
    assert.equal(reviewedRulesText(locale, row.english), row.english);
    assert.equal(workshopPublishedText({ copiedFrom: { source: "published" } }, row.english, locale), row.english);
  }
  const structure = value => parseRulesBlocks(value).filter(block => ["table", "list"].includes(block.kind)).map(block => ({
    kind: block.kind, rows: block.kind === "table" ? block.rows.length : block.items.length,
  }));
  let structureSource = row.english;
  if (row.sourceTableRepair) {
    assert.equal(row.bindings[0].slug, "bag-of-beans", "Only the exact reviewed extraction defect is repaired");
    assert.ok(structureSource.includes(row.sourceTableRepair.before));
    structureSource = structureSource.replace(row.sourceTableRepair.before, row.sourceTableRepair.after);
    assert.deepEqual(ruleQuantities(structureSource), ruleQuantities(row.english), "Repairing a row boundary changes no quantities");
  }
  assert.deepEqual(structure(row.russian), structure(structureSource), `${row.bindings[0].slug}: table/list structure`);
  const sourceTables = parseRulesBlocks(structureSource).filter(block => block.kind === "table");
  const russianTables = parseRulesBlocks(row.russian).filter(block => block.kind === "table");
  const cells = value => value.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(cell => cell.trim());
  for (const [table, before] of sourceTables.entries()) for (const [index, sourceRow] of before.rows.entries()) {
    const sourceCells = cells(sourceRow), translated = cells(russianTables[table].rows[index]);
    assert.equal(translated.length, sourceCells.length, "No shifted or missing table columns");
    for (const [column, cell] of sourceCells.entries()) {
      assert.deepEqual(ruleQuantities(translated[column]), ruleQuantities(cell), "Numeric rules stay in their exact table cell");
      assert.deepEqual(signed(translated[column]), signed(cell), "The sign of a numeric table modifier is unchanged");
      if (cell && !/^:?-+:?$/.test(cell)) assert.ok(translated[column], "No emptied source cell");
    }
  }
  if (row.sourcePage) {
    const index = book.findIndex(page => page.id === row.sourcePage);
    assert.ok(index >= 0);
    assert.equal(hash(book[index].md.split("\n\n").slice(1).join("\n\n")), row.sourceEnglishBodySha256);
    let expected = russianBook[index].md.split("\n\n").slice(1).join("\n\n");
    if (row.bookPlan) {
      const plan = row.bookPlan;
      expected = russianBook[index].md.split("\n\n").filter((_, paragraph) => !plan.excludedParagraphs.includes(paragraph)).join("\n\n");
      let english = book[index].md.split("\n\n").filter((_, paragraph) => !plan.excludedParagraphs.includes(paragraph)).join("\n\n");
      for (const [before, after] of plan.englishReplacements) {
        assert.ok(english.includes(before)); english = english.replace(before, after);
      }
      for (const [before, after] of plan.russianReplacements) {
        assert.ok(expected.includes(before)); expected = expected.replace(before, after);
      }
      // Offline verification of the two known exports of the same source.
      // Runtime lookup remains an exact complete-field lookup.
      const words = value => value.replace(/\\n/g, "\n")
        .replace(/^\*\*(?:Table[- ].*|[^\n]*\(table\))\*\*\s*$/gmi, "")
        .replace(/\{#[^}]+\}|<[^>]+>/g, " ")
        .replace(/\[\^1\](?::)?/g, "")
        .replace(/[\u00ad\u2010-\u2015\u2018\u2019\u201c\u201d]/g, " ")
        .toLowerCase().match(/[a-z0-9]+/g);
      assert.deepEqual(words(english), words(row.english), `${row.sourcePage}: no unreviewed source wording difference`);
      if (plan.literalFootnotes) expected = expected.replaceAll("[^1]:", "\\*").replaceAll("[^1]", "\\*");
      if (plan.removeEmptyTableRows) expected = expected.split("\n").filter(line => !(line.trim().startsWith("|") && !line.replaceAll("|", "").trim())).join("\n");
    }
    assert.equal(row.russian, expected, "Previously approved SRD wording is preserved by the recorded source projection");
  }
  for (const binding of row.bindings) {
    assert.ok(["srd-2014", "wotc-srd"].includes(binding.document));
    assert.equal(binding.field, "desc");
    assert.equal(row.license, binding.document === "srd-2014" ? "CC-BY-4.0" : "OGL-1.0a");
    if (getEntryDetail) {
      const actual = getEntryDetail("items", binding.slug);
      assert.equal(actual.documentSlug, binding.document);
      assert.equal(actual.name, binding.name);
      assert.equal(actual.data.desc, row.english, "The whole published field is the reviewed source");
      const before = JSON.stringify(actual);
      assert.equal(displayRulesText("ru", actual.data.desc), row.russian);
      assert.equal(JSON.stringify(actual), before, "Canonical entries are never mutated");
      liveFields++;
    }
  }
}
console.log(`Complete SRD equipment: 206 descriptions / 246 source bindings, including 41 reused existing SRD translations; quantities, dice, complete-field editing boundary and foreign locales passed. Actual public fields checked: ${liveFields}.`);
