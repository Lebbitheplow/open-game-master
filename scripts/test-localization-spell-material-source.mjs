import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { publishedSpellMaterialText, spellMetadataValueText } = await import("../src/lib/i18n/spell-display-logic.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const hash = text => createHash("sha256").update(text).digest("hex");
const index = read("src/lib/i18n/spell-material-sources-ru.json");
const review = read("docs/localization/upgrades/v0.43.2/spell-material-source-bindings.json");
const original = read(review.sourceReview);
assert.equal(hash(fs.readFileSync(new URL(`../${review.sourceReview}`, import.meta.url))), review.sourceReviewSha256);
assert.equal(Object.keys(index).length, 1108);
assert.equal(review.bindings.length, 1273);
let checks = 0;
for (const row of original.entries.filter(row => row.category === "material")) {
  for (const source of row.sources) {
    const binding = review.bindings.find(binding => binding.slug === source.id && binding.name === source.name && binding.englishSha256 === hash(row.english) && binding.source === source.file);
    assert.ok(binding, `${source.id}: every original source is accounted for`);
    const variants = index[source.id].filter(value => value.name === source.name);
    assert.ok(variants.some(value => value.values.includes(row.english)));
    assert.equal(spellMetadataValueText("ru", "material", row.english), row.russian);
    for (const provenance of ["published", "bundled"]) {
      const data = { material: row.english, copiedFrom: { source: provenance, slug: source.id, name: source.name } };
      const snapshot = JSON.stringify(data);
      assert.equal(publishedSpellMaterialText(data, "ru"), row.russian);
      for (const locale of ["en", "fr", "es", "de"]) assert.equal(publishedSpellMaterialText(data, locale), row.english);
      assert.equal(JSON.stringify(data), snapshot);
      checks++;
    }
  }
}
const material = "A tiny ball of bat guano and sulfur.";
const from = { source: "published", slug: "fireball", name: "Fireball" };
assert.equal(publishedSpellMaterialText({ material, copiedFrom: from }, "ru"), "крошечный шарик из гуано летучей мыши и серы");
for (const copiedFrom of [undefined, { ...from, source: "homebrew" }, { ...from, slug: "homebrew:fireball" }, { ...from, name: "My Fireball" }, { ...from, slug: "unknown" }]) assert.equal(publishedSpellMaterialText({ material, copiedFrom }, "ru"), material);
const edited = `${material} My own addition.`;
assert.equal(publishedSpellMaterialText({ material: edited, copiedFrom: from }, "ru"), edited);
assert.equal(publishedSpellMaterialText({ material: "a sprig of mistletoe", copiedFrom: from }, "ru"), "a sprig of mistletoe", "Another spell's known material is not a match for this definition");
assert.equal(publishedSpellMaterialText({ material: "Особая авторская смесь", copiedFrom: from }, "ru"), "Особая авторская смесь");
assert.equal(publishedSpellMaterialText({}, "ru"), "");
console.log(`Published spell materials: ${checks} source-qualified projections, 1273 source bindings, 1108 slugs; all existing metadata translations, source/canonical preservation, ru/en/fr/es/de and author negatives passed.`);
