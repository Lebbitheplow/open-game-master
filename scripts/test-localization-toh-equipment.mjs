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
const review = read("docs/localization/upgrades/v0.44.1/toh-equipment-description-review.json");
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
assert.equal(review.entries.length, 29);
assert.equal(review.entries.filter(row => row.sourceApostrophes).length, 2);
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
let liveFields = 0, tableRows = 0, repairedApostrophes = 0;
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(row.document, "toh");
  assert.equal(row.license, "OGL-1.0a");
  assert.match(row.edition, /not WotC SRD/);
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ""), /[A-Za-z]{3,}/);
  let source = row.english;
  for (const repair of row.sourceApostrophes ?? []) {
    assert.ok(["esquires-rowels", "heartglow-lantern"].includes(row.slug));
    assert.ok(["mount1s", "doesn1t", "creature1s"].includes(repair.before));
    assert.equal(repair.after, repair.before.replace("1", "'"));
    assert.equal(source.split(repair.before).length - 1, repair.occurrences);
    repairedApostrophes += repair.occurrences;
    source = source.replaceAll(repair.before, repair.after);
  }
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(source), `${row.slug}: no rule quantity changed`);
  const signed = value => value.match(/[+−-]\s*\d+(?:d\d+)?/g)?.map(term => term.replace(/\s/g, "")).sort() ?? [];
  assert.deepEqual(signed(row.russian), signed(source), `${row.slug}: signed modifiers preserved`);
  assert.deepEqual(row.russian.match(/\b\d*d\d+\b/gi), source.match(/\b\d*d\d+\b/gi), `${row.slug}: dice preserved`);
  assert.equal(reviewedRulesText("ru", row.english), row.russian);
  assert.equal(displayRulesText("ru", row.english), row.russian);
  assert.equal(workshopPublishedText({ copiedFrom: { source: "published" } }, row.english, "ru"), row.russian);
  assert.equal(workshopPublishedText({ copiedFrom: { source: "published" } }, row.english.trim(), "ru"), row.russian, "The unchanged upstream desc trim does not lose the display projection");
  for (const locale of ["ru", "en", "fr", "es", "de"]) {
    assert.equal(workshopPublishedText({ copiedFrom: { source: "homebrew" } }, row.english, locale), row.english);
    assert.equal(workshopPublishedText({}, row.english, locale), row.english);
    if (locale !== "ru") assert.equal(reviewedRulesText(locale, row.english), row.english);
  }
  const changed = `${row.english}\nMy own additional rule.`;
  assert.equal(reviewedRulesText("ru", changed), changed, "No partial translation of author edits");
  if (row.sourceStructureRepair) {
    assert.equal(row.slug, "potion-of-infinite-possibilities");
    assert.ok(source.includes(row.sourceStructureRepair.before));
    source = source.replace(row.sourceStructureRepair.before, row.sourceStructureRepair.after);
  }
  const sourceTables = parseRulesBlocks(source).filter(block => block.kind === "table");
  const russianTables = parseRulesBlocks(row.russian).filter(block => block.kind === "table");
  assert.equal(russianTables.length, sourceTables.length);
  const cells = value => value.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(cell => cell.trim());
  for (const [table, before] of sourceTables.entries()) {
    const after = russianTables[table];
    assert.equal(after.rows.length, before.rows.length);
    for (const [index, original] of before.rows.entries()) {
      const a = cells(original), b = cells(after.rows[index]);
      assert.equal(a.length, b.length);
      for (const [column, text] of a.entries()) {
        assert.deepEqual(ruleQuantities(b[column]), ruleQuantities(text), "Rules stay in the same table cell");
        if (text && !/^:?-+:?$/.test(text)) assert.ok(b[column], "No emptied source cell");
      }
      tableRows++;
    }
  }
  const listSizes = value => parseRulesBlocks(value).filter(block => block.kind === "list").map(block => block.items.length);
  assert.deepEqual(listSizes(row.russian), listSizes(source), `${row.slug}: complete list of benefits`);
  if (getEntryDetail) {
    const actual = getEntryDetail("items", row.slug);
    assert.equal(actual.documentSlug, row.document);
    assert.equal(actual.name, row.name);
    assert.equal(actual.data.desc, row.english);
    const frozen = JSON.stringify(actual);
    assert.equal(displayRulesText("ru", actual.data.desc), row.russian);
    assert.equal(JSON.stringify(actual), frozen);
    liveFields++;
  }
}
assert.equal(repairedApostrophes, 5);
assert.equal(tableRows, 28);
console.log(`Tome of Heroes: 29 complete item descriptions; 2 intact tables / 28 rows; 5 source apostrophes distinguished from rule values; quantities, dice, modifiers, author boundaries and foreign locales passed. Actual public fields checked: ${liveFields}.`);
