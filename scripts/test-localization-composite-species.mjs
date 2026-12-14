import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
const review = JSON.parse(fs.readFileSync(new URL("../docs/localization/upgrades/v0.44.1/composite-species-review.json", import.meta.url), "utf8"));
assert.equal(review.entries.length, 39);
for (const row of review.entries) {
  assert.equal(contentName("species", row.english, "ru"), row.russian);
  assert.doesNotMatch(row.russian, /[A-Za-z]{3,}/);
  assert.equal(contentName("species", { name: row.english, source: "homebrew" }, "ru"), row.english);
  for (const locale of ["en", "es", "de"]) assert.equal(contentName("species", row.english, locale), row.english);
}
assert.equal(contentName("species", "Shade", "ru"), "Тень");
assert.equal(contentName("spells", "Shade", "ru"), "Затенение");
assert.equal(translate("ru", "Shade"), "Shade", "No competing global UI translation is introduced for a species");
console.log("39 complete published species option names and the source-qualified Shade species/spell homonym passed; homebrew and non-Russian values preserved.");
