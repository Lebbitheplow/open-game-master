import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { createRequire, register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { structuredPublishedDescription } = await import("../src/lib/i18n/published-structured-display-logic.ts");
const { describeContentEntry } = await import("../src/lib/help/index.ts");
const { reviewedRulesText } = await import("../src/lib/i18n/rules-display-logic.ts");
const { parseRulesBlocks } = await import("../src/lib/help/rules-text.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const hash = text => createHash("sha256").update(text).digest("hex");
const review = read("docs/localization/upgrades/v0.44.1/feat-benefits-review.json");
const prerequisiteReview = read("docs/localization/upgrades/v0.44.1/feat-prerequisites-review.json");
assert.equal(review.entries.length, 67);
assert.equal(prerequisiteReview.entries.length, 33);
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
let liveFields = 0;
let completeReaders = 0;
const normalize = text => text.replace(/[*_\s]/g, "");
const shape = text => parseRulesBlocks(text).map(block => [block.kind, ...(block.kind === "list" ? [block.items.length] : [])]);
for (const row of review.entries) {
  assert.equal(row.field, "effects_desc");
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(row.russian.match(/\b\d*d\d+\b/gi), row.english.match(/\b\d*d\d+\b/gi));
  assert.deepEqual(shape(row.russian), shape(row.english));
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ""), /[a-z]{3,}/i);
  assert.equal(reviewedRulesText("ru", row.english), row.russian);
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(reviewedRulesText(locale, row.english), row.english);
  const entry = getEntryDetail ? getEntryDetail("feats", row.slug) : { source: "open5e", slug: row.slug, name: row.name, documentSlug: row.document, data: { effects_desc: row.english } };
  if (getEntryDetail) {
    assert.equal(entry.name, row.name);
    assert.equal(entry.documentSlug, row.document);
    assert.equal(entry.document, row.sourceTitle);
    assert.equal(describeContentEntry({ desc: entry.data.effects_desc }), describeContentEntry({ desc: row.english }));
    liveFields++;
  }
  const before = JSON.stringify(entry);
  const english = describeContentEntry(entry.data);
  const russian = structuredPublishedDescription("feats", entry, "ru");
  assert.doesNotMatch(russian.replace(/\b\d*d\d+\b/gi, ""), /[a-z]{3,}/i, `${row.slug}: complete actual assembled reader`);
  for (const paragraph of row.russian.split(/\n\s*\n/)) assert.ok(normalize(russian).includes(normalize(paragraph.replace(/^[-*+]\s+/, ""))), `${row.slug}: every complete benefit remains visible in order`);
  assert.deepEqual(ruleQuantities(russian), ruleQuantities(english));
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(structuredPublishedDescription("feats", entry, locale), undefined);
  const homebrew = { ...entry, source: "homebrew" };
  assert.equal(structuredPublishedDescription("feats", homebrew, "ru"), undefined);
  assert.equal(JSON.stringify(entry), before);
}
if (fixture) {
  const require = createRequire(import.meta.url);
  const db = new (require("better-sqlite3-multiple-ciphers"))(fixture, { readonly: true, fileMustExist: true });
  const seen = new Set();
  const orphanedPrerequisites = [];
  for (const raw of db.prepare("SELECT slug FROM feats").all()) {
    const entry = getEntryDetail("feats", raw.slug);
    if (!entry || seen.has(entry.slug)) continue;
    seen.add(entry.slug);
    const before = JSON.stringify(entry);
    let english = describeContentEntry(entry.data);
    // The upstream assembler hides prerequisite when effects_desc is empty.
    // The Russian reader retains this actual source field, without fixing
    // the canonical foreign assembler or inventing a missing description.
    if (entry.data.prerequisite && !describeContentEntry({ desc: entry.data.effects_desc })) {
      orphanedPrerequisites.push(entry.slug);
      const checked = prerequisiteReview.entries.find(row => row.slug === entry.slug);
      assert.ok(checked, `${entry.slug}: exact source field review`);
      assert.equal(checked.document, entry.documentSlug);
      assert.equal(hash(entry.data.prerequisite), checked.sourceSha256);
      assert.equal(hash(checked.russian), checked.russianSha256);
      english = [english, describeContentEntry({ desc: entry.data.prerequisite })].filter(Boolean).join("\n\n");
    }
    const russian = structuredPublishedDescription("feats", entry, "ru");
    assert.ok(english && russian, `${entry.slug}: complete source and Russian reader`);
    assert.doesNotMatch(russian.replace(/\b\d*d\d+\b/gi, ""), /[a-z]{3,}/i, `${entry.slug}: all assembled fields, including prerequisites`);
    assert.deepEqual(ruleQuantities(russian), ruleQuantities(english), `${entry.slug}: all source quantities`);
    for (const locale of ["en", "fr", "es", "de"]) assert.equal(structuredPublishedDescription("feats", entry, locale), undefined);
    assert.equal(JSON.stringify(entry), before);
    completeReaders++;
  }
  db.close();
  assert.equal(completeReaders, 146);
  assert.deepEqual(orphanedPrerequisites, prerequisiteReview.entries.map(row => row.slug));
}
const from = slug => review.entries.find(row => row.slug === slug);
assert.match(from("battle-caster").russian, /кость экспертности 1d6/);
assert.doesNotMatch(from("battle-caster").russian, /сомати|с преимуществом/);
assert.match(from("battle-caster").russian, /с видимым компонентом/);
assert.doesNotMatch(from("destinys-call").russian, /20/);
assert.doesNotMatch(from("empathic").russian, /максимум|не выше 20/);
assert.match(from("fear-breaker").russian, /«Потрясённый»/);
assert.doesNotMatch(from("fear-breaker").russian, /«Испуганный»/);
assert.match(from("fortunate").sourceCaveat, /not silently rewritten as the SRD Lucky feat/);
assert.match(from("grappler").sourceCaveat, /unlike SRD 5.1/);
assert.match(from("grappler").russian, /спасбросок Силы или Ловкости против вашей Сл манёвров/);
assert.match(read("src/lib/rulebook/srd-5.1.json").pages.find(page => page.id === "feats").md, /another grapple check/i, "The authentic SRD definition remains unchanged despite the distinct pack field");
console.log(`Feat benefits: 67 complete fields (${liveFields} actual served definitions), ${completeReaders} complete assembled readers, all benefits and prerequisites in Russian; numbers, dice, source distinctions, en/fr/es/de and author boundaries passed.`);
