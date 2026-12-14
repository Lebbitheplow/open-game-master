import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { createRequire, register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { structuredPublishedDescription } = await import("../src/lib/i18n/published-structured-display-logic.ts");
const { backgroundFeatureLabel } = await import("../src/lib/content/names.ts");
const { describeContentEntry } = await import("../src/lib/help/index.ts");
const { displayRulesText } = await import("../src/lib/i18n/rules-display-logic.ts");
const { srdDisplayPageMatchesKind } = await import("../src/lib/rulebook/display-logic.ts");
assert.equal(srdDisplayPageMatchesKind({ kind: "monster" }, "backgrounds"), false, "Acolyte background must not display the Acolyte monster's rules");
assert.equal(srdDisplayPageMatchesKind({ kind: "monster" }, "monsters"), true);
for (const [kind, pageKind] of [["classes", "class"], ["races", "race"], ["spells", "spell"], ["items", "item"]]) {
  assert.equal(srdDisplayPageMatchesKind({ kind: pageKind }, kind), true);
  assert.equal(srdDisplayPageMatchesKind({ kind: "rules" }, kind), false);
}
assert.equal(srdDisplayPageMatchesKind(undefined, "backgrounds"), false);
assert.equal(srdDisplayPageMatchesKind({ kind: "rules" }, "feats"), false);
const review = JSON.parse(fs.readFileSync(new URL("../docs/localization/upgrades/v0.44.1/structured-background-features-review.json", import.meta.url)));
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 39);
assert.equal(review.entries.filter(row => row.sourceCaveat).length, 10);
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(backgroundFeatureLabel(row.slug, row.english, "ru"), row.russian);
  assert.doesNotMatch(row.russian, /[a-z]{3,}/i);
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(structuredPublishedDescription("backgrounds", { source: "open5e", slug: row.slug, data: { feature: row.english } }, locale), undefined);
}
assert.equal(backgroundFeatureLabel("charlatan", "False Identity", "ru"), "Поддельная личность");
assert.equal(backgroundFeatureLabel("charlatan", "Many Identities", "ru"), "Множество личин", "Different source features keep their own labels and definitions");
const custom = { source: "homebrew", slug: "artisan", name: "My own background", data: { desc: "My own story.", feature: "Trade Mark", feature_desc: "My own benefit.", effects_desc: ["My own rule."], prerequisite: "My own prerequisite." } };
const customBefore = JSON.stringify(custom);
for (const kind of ["backgrounds", "feats", "spells"]) for (const locale of ["ru", "en", "fr", "es", "de"]) assert.equal(structuredPublishedDescription(kind, custom, locale), undefined);
assert.equal(JSON.stringify(custom), customBefore);
const unknown = { ...custom, source: "open5e", slug: "unknown-author-background", data: { desc: "An unknown complete description.", feature: "My own feature", feature_desc: "My own benefit." } };
assert.match(structuredPublishedDescription("backgrounds", unknown, "ru"), /An unknown complete description/);
assert.match(structuredPublishedDescription("backgrounds", unknown, "ru"), /My own feature/);
assert.match(structuredPublishedDescription("backgrounds", unknown, "ru"), /My own benefit/);
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
let backgrounds = 0;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
  const { getEntryDetail } = await import("../src/lib/content/index.ts");
  const require = createRequire(import.meta.url);
  const db = new (require("better-sqlite3-multiple-ciphers"))(fixture, { readonly: true, fileMustExist: true });
  const seen = new Set();
  const normalize = text => text.replace(/[*_\s]/g, "");
  for (const raw of db.prepare("SELECT slug FROM backgrounds").all()) {
    const entry = getEntryDetail("backgrounds", raw.slug);
    if (!entry || seen.has(entry.slug)) continue;
    seen.add(entry.slug);
    const before = JSON.stringify(entry);
    const english = describeContentEntry(entry.data);
    const russian = structuredPublishedDescription("backgrounds", entry, "ru");
    assert.ok(russian);
    assert.doesNotMatch(russian.replace(/\b\d*d\d+\b/gi, ""), /[a-z]{3,}/i, `${entry.slug}: complete actual assembled reader, not only desc`);
    assert.deepEqual(ruleQuantities(russian), ruleQuantities(english), `${entry.slug}: all source quantities`);
    const body = describeContentEntry({ desc: entry.data.feature_desc });
    if (body) {
      assert.ok(normalize(russian).includes(normalize(displayRulesText("ru", body))), `${entry.slug}: complete feature body remains represented`);
      const focused = structuredPublishedDescription("backgrounds", entry, "ru", entry.data.feature);
      assert.ok(normalize(focused).includes(normalize(displayRulesText("ru", body))));
    }
    const checked = review.entries.find(row => row.slug === entry.slug);
    if (checked) {
      assert.equal(entry.data.feature, checked.english);
      assert.equal(hash(JSON.stringify(entry.data)), checked.sourceDataSha256);
      assert.equal(hash(entry.data.feature_desc ?? ""), checked.featureDescriptionSha256);
      assert.ok(russian.includes(checked.russian));
      if (checked.sourceCaveat) assert.ok(!body, "No similar feature body is substituted when the source has none");
    }
    for (const locale of ["en", "fr", "es", "de"]) assert.equal(structuredPublishedDescription("backgrounds", entry, locale), undefined);
    assert.equal(JSON.stringify(entry), before);
    backgrounds++;
  }
  db.close();
  assert.equal(backgrounds, 52);
}
console.log(`Structured readers: 39 source-qualified feature names, ${backgrounds} complete actual backgrounds, ten explicit absent source bodies; quantities, full feature prose, focus, ru/en/fr/es/de and author boundaries passed.`);
