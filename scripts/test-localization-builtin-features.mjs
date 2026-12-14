import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
const base = fileURLToPath(new URL("../", import.meta.url));
await import("../src/lib/i18n/ru-catalog.ts");
const { classFeatureName, subclassName, contentName } = await import("../src/lib/content/names.ts");
const { ALL_CLASSES } = await import("../src/lib/srd/index.ts");
const { displayRulesText } = await import("../src/lib/i18n/rules-display-logic.ts");
const read = file => JSON.parse(fs.readFileSync(base + file, "utf8"));
const classes = read("src/lib/srd/class-features.json").classes;
const subclasses = read("src/lib/srd/subclasses.json").classes;
const help = read("src/lib/help/srd-features.json");
const missing = [];
for (const row of ALL_CLASSES) if (!/[А-Яа-яЁё]/.test(contentName("classes", row.name, "ru"))) missing.push({ className: row.name });
const classIds = new Set();
const featureNames = new Set();
const classFeatureNames = new Set();
let featureAppearances = 0, subclassCount = 0, descriptions = 0, helpDescriptions = 0;
const checkDescription = (source, identity, isHelp = false) => {
  const ru = displayRulesText("ru", source);
  // Check every paragraph and heading, including fragments without the
  // usual you/your wording. Original reference destinations are identifiers.
  const prose = ru.replace(/\]\(https?:\/\/[^)\s]+\)/g, "]()");
  if (ru === source || /[A-Za-z]{2,}/.test(prose)) missing.push({ description: identity });
  for (const locale of ["en", "fr"]) assert.equal(displayRulesText(locale, source), source, "Original definitions remain intact in the other languages");
  if (isHelp) helpDescriptions++; else descriptions++;
};
const checkFeature = (id, level, feature) => {
  featureAppearances++;
  featureNames.add(feature.n);
  classFeatureNames.add(`${id}:${feature.n}`);
  if (!/[А-Яа-яЁё]/.test(classFeatureName(id, feature.n, "ru"))) missing.push({ class: id, level, name: feature.n });
  assert.equal(classFeatureName(id, feature.n, "en"), feature.n);
  if (feature.d) checkDescription(feature.d, `${id}/${level}/${feature.n}`);
};
for (const [id, row] of Object.entries(classes)) {
  classIds.add(id);
  for (const [level, features] of Object.entries(row.levels)) for (const name of features) checkFeature(id, level, { n: name });
}
for (const [id, rows] of Object.entries(subclasses)) for (const row of rows) {
  subclassCount++;
  if (!/[А-Яа-яЁё]/.test(subclassName(id, row.name, "ru"))) missing.push({ subclass: row.name, class: id });
  checkDescription(row.desc, `${id}/${row.name}/introduction`);
  for (const [level, features] of Object.entries(row.levels)) for (const feature of features) checkFeature(id, level, feature);
}
for (const file of fs.readdirSync(base + "src/lib/classes").filter(file => file.endsWith("-features.json"))) {
  for (const [id, row] of Object.entries(read(`src/lib/classes/${file}`).classes)) {
    classIds.add(id);
    for (const [level, features] of Object.entries(row.levels)) for (const feature of features) checkFeature(id, level, feature);
    subclassCount++;
    if (!/[А-Яа-яЁё]/.test(subclassName(id, row.subclass.name, "ru"))) missing.push({ class: id, subclass: row.subclass.name });
    for (const [level, features] of Object.entries(row.subclass.levels)) for (const feature of features) checkFeature(id, level, feature);
  }
}
for (const [name, source] of Object.entries(help.features)) checkDescription(source, name, true);
for (const [id, rows] of Object.entries(help.byClass ?? {})) for (const [name, source] of Object.entries(rows)) checkDescription(source, `${id}/${name}`, true);
assert.deepEqual(missing, [], "Every built-in class/subclass level feature, introduction and help paragraph has Russian display coverage");
console.log(JSON.stringify({ classes: classIds.size, subclasses: subclassCount, featureAppearances, featureNames: featureNames.size, classFeatureNames: classFeatureNames.size, descriptions, helpDescriptions, missing }));
