import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
const { tourInventory } = await import("./lib/localization-tour-inventory.mjs");
await import("../src/lib/i18n/ru-catalog.ts");
await import("../src/lib/i18n/fr-catalog.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
const { displayText } = await import("../src/lib/i18n/display.ts");
const catalog = JSON.parse(fs.readFileSync(new URL("../src/lib/i18n/ru.json", import.meta.url), "utf8"));
const inventory = await tourInventory();
const signature = step => JSON.stringify([step.id, step.title, step.body]);
const runtime = new Set(inventory.groups.flatMap(group => group.steps.map(signature)));
const discovered = new Set(inventory.discovered.map(signature));
assert.deepEqual([...runtime].sort(), [...discovered].sort(), "Every tour definition, including new/inline tours, belongs to the full runtime inventory");
const placeholders = text => [...text.matchAll(/\{\w+\}|\[\[[^\]]+\]\]|\bx\d+\b/g)].map(match => match[0]).sort();
for (const { id, steps } of inventory.groups) {
  for (const step of steps) {
    for (const field of ["title", "body"]) {
      const english = step[field];
      const ru = translate("ru", english, field === "title" ? { context: "tour.title" } : undefined);
      assert.ok(catalog.messages[english] || catalog.contexts[english]?.["tour.title"], `${id}/${step.id}/${field}: missing catalog entry`);
      assert.match(ru, /[А-Яа-яЁё]/, `${id}/${step.id}/${field}: untranslated Russian step`);
      assert.deepEqual(placeholders(ru), placeholders(english), `${id}/${step.id}/${field}: changed placeholders`);
      assert.equal(translate("en", english), english);
      const french = step[`${field}Fr`];
      if (french) assert.ok(french.trim(), `${id}/${step.id}: French step stays available`);
    }
  }
}
for (const row of inventory.onboarding) assert.match(translate("ru", row.english), /[А-Яа-яЁё]/, `${row.file}: ${row.english}`);
for (const row of inventory.builder) {
  if (!/[A-Za-z]{2}/.test(row.english.replace(/\{\w+\}/g, ""))) continue; // Interpolation and notation only.
  assert.notEqual(displayText("ru", row.english), row.english, `${row.file}: missing builder copy: ${row.english}`);
}
for (const guide of inventory.guides) {
  for (const [field, texts] of Object.entries({ title: [guide.title], purpose: [guide.purpose], steps: guide.steps, atTable: [guide.atTable], tips: guide.tips })) {
    for (const english of texts) {
      if (english === "WorldForge") continue; // A product name, shared by all languages.
      const ru = field === "title" ? translate("ru", english, { context: "workshop.guide.title" }) : displayText("ru", english);
      assert.match(ru, /[А-Яа-яЁё]/, `${guide.id}/${field}: ${english}`);
      assert.deepEqual(placeholders(ru), placeholders(english));
    }
  }
}
console.log(`All ${inventory.groups.length} tour sequences / ${inventory.groups.reduce((n, group) => n + group.steps.length, 0)} step appearances, ${runtime.size} unique steps, ${inventory.guides.length} guides and ${inventory.onboarding.length} onboarding fields have Russian coverage.`);
