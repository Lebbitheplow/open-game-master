import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "ogm-recovered-creature-lore-"));
process.env.ODM_ENV_FILE = path.join(scratch, "absent.env");
process.env.SQLITE_DB_PATH = path.join(scratch, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
globalThis.fetch = async () => { throw Error("No external service is used"); };
process.once("exit", () => fs.rmSync(scratch, { recursive: true, force: true }));
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { referenceDescriptionText } = await import("../src/lib/i18n/reference-display-logic.ts");
const { describeContentEntry } = await import("../src/lib/help/index.ts");
const { displayRulesText } = await import("../src/lib/i18n/rules-display-logic.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const hash = text => createHash("sha256").update(text).digest("hex");
const review = read("docs/localization/upgrades/v0.45.0/recovered-source-lore-review.json");
const registry = read("src/lib/i18n/published-creature-descriptions-ru.json");
assert.deepEqual(review.counts, { fields: 4, creatures: 4, publications: 3, foreignOwnerTexts: 1 });
assert.deepEqual(review.entries.map(row => row.slug), ["city-watch-captain", "darakhul-high-priestess", "orcish-wildling-minstrel-a5e", "ork-urk-a5e"]);
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
let protectedCases = 0;
let actualSources = 0;
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.doesNotMatch(row.russian, /[A-Za-z]{3,}/);
  assert.deepEqual(registry[row.registryKey], { sourceName: row.name, documentSlug: row.document, slug: row.slug, english: row.english, russian: row.russian, sourceRecovery: row.sourceRecovery });
  assert.equal(Object.keys(row.sourceRecovery.fields).length, 14);
  const entry = getEntryDetail ? getEntryDetail("monsters", row.slug) : structuredClone(row.canonicalEntry);
  assert.deepEqual(entry, row.canonicalEntry);
  const before = JSON.stringify(entry);
  assert.equal(entry.data.desc, "");
  assert.equal(describeContentEntry(entry.data), null);
  const assembled = describeContentEntry(entry.data);
  for (const text of [assembled, assembled ? displayRulesText("ru", assembled) : assembled]) {
    assert.equal(referenceDescriptionText("monsters", entry, text, "ru"), row.russian);
  }
  for (const locale of ["en", "fr", "es", "de", "zh"]) assert.equal(referenceDescriptionText("monsters", entry, null, locale), null);
  assert.equal(referenceDescriptionText("monsters", entry, "My own paragraph.", "ru"), "My own paragraph.");
  assert.equal(referenceDescriptionText("items", entry, null, "ru"), null);
  for (const changed of [{ ...entry, source: "homebrew" }, { ...entry, name: "My own creature" }, { ...entry, slug: "my-copy" }, { ...entry, documentSlug: "My own book" }, { ...entry, data: { ...entry.data, desc: "My own description." } }]) {
    assert.equal(referenceDescriptionText("monsters", changed, null, "ru"), null);
    protectedCases++;
  }
  for (const key of Object.keys(row.sourceRecovery.fields)) {
    const changed = structuredClone(entry);
    changed.data[key] = "My own value.";
    assert.equal(referenceDescriptionText("monsters", changed, null, "ru"), null, `${row.slug}/${key}: an edited source field prevents recovery`);
    const missing = structuredClone(entry);
    delete missing.data[key];
    assert.equal(referenceDescriptionText("monsters", missing, null, "ru"), null);
    protectedCases += 2;
  }
  const authored = { ...entry, data: { ...entry.data, description: "My own alternate description." } };
  const authoredText = describeContentEntry(authored.data);
  assert.equal(referenceDescriptionText("monsters", authored, authoredText, "ru"), authoredText);
  assert.equal(JSON.stringify(entry), before);
  if (getEntryDetail) actualSources++;
}
const priestess = review.entries[1];
assert.equal(priestess.origin.slug, "ghost-dwarf");
assert.equal(priestess.origin.fragment.name, "Etherealness");
assert.equal(priestess.canonicalEntry.data.armor_class, 17);
assert.equal(priestess.canonicalEntry.data.hit_points, 112);
assert.ok(priestess.origin.fragment.desc.includes(priestess.english));
assert.ok(review.entries[2].english.startsWith(review.entries[2].origin.fragment.name + ". "));
assert.ok(review.entries[3].origin.fragment.desc.startsWith("\u0094"));
assert.ok(review.entries[3].english.includes('"urk."'));
assert.doesNotMatch(review.entries[3].english, /\u0094/);
if (fixture) assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
console.log(JSON.stringify({ completeDescriptions: 4, guardedSourceFieldsPerEntry: 14, protectedCases, actualSources, fiveForeignLocalesUnchanged: true, authoredDescriptionsUnchanged: true, canonicalDataChanged: 0 }));
