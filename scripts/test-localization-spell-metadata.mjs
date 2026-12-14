import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
await import("../src/lib/i18n/fr-catalog.ts");
const { spellMetadataText, spellDisplayData } = await import("../src/lib/i18n/spell-display-logic.ts");
const { spellSummary, spellRowConcentrates, describeSpellDisplayEntry } = await import("../src/lib/help/index.ts");
const { servedSpellRow } = await import("../src/lib/content/spell-overrides.ts");
const { translate, translateContext } = await import("../src/lib/i18n/translate.ts");
const review = JSON.parse(fs.readFileSync(new URL("../docs/localization/open5e-metadata-review.json", import.meta.url), "utf8"));
const numberTokens = text => text.replace(/(\d),(?=\d{3}(?!\d))/g, "$1").replace(/(\d) (?=\d{3}(?!\d))/g, "$1").match(/\d+(?:[.,]\d+)?/g) ?? [];
for (const row of review.entries) {
  assert.ok(row.sources.length && row.licensedSource && row.license);
  assert.deepEqual(numberTokens(row.russian), numberTokens(row.english), `Metadata quantities unchanged: ${row.english}`);
  const key = ({ reaction: "reaction_condition", material: "material_specified" })[row.category] ?? row.category;
  const data = { [key]: row.english };
  const before = JSON.stringify(data);
  assert.ok(spellMetadataText(data, "ru").includes(row.russian), `${row.category}: ${row.english}`);
  if (["casting_time", "range", "school"].includes(row.category)) assert.ok(spellSummary(data, "ru").includes(row.russian), `The compact picker also translates ${row.category}: ${row.english}`);
  for (const locale of ["en", "fr"]) assert.ok(spellMetadataText(data, locale).includes(row.english), `Existing ${locale} metadata remains available`);
  assert.equal(JSON.stringify(data), before);
}
const v2 = { level: 2, school: "evocation", material: true, verbal: true, somatic: true, material_specified: "авторский компонент", material_consumed: true, concentration: true, duration: "1 minute", ritual: true };
const before = JSON.stringify(v2);
const text = spellMetadataText(v2, "ru");
assert.match(text, /авторский компонент/);
assert.match(text, /В, С, М/);
assert.match(text, /Концентрация: Да/);
assert.match(text, /Ритуал: Да/);
assert.match(text, /Есть расходуемые компоненты: Да/);
assert.equal(JSON.stringify(v2), before);
const raw = { slug: "revivify", name: "Revivify", documentSlug: "wotc-srd", level: 3, school: "conjuration", classes: [], ritual: false, concentration: false, aliases: [], data: { level_int: 3, school: "conjuration", desc: "A source-specific definition." } };
const rawBefore = JSON.stringify(raw);
const canonical = servedSpellRow(raw);
assert.equal(canonical.school, "necromancy");
const canonicalData = spellDisplayData(canonical);
assert.equal(canonicalData.school, "necromancy", "Read the engine's canonical school instead of the source misprint");
assert.equal(raw.data.school, "conjuration");
assert.equal(JSON.stringify(raw), rawBefore);
assert.equal(canonicalData.desc, raw.data.desc, "Projection never substitutes a different spell's body");
assert.match(spellMetadataText(canonicalData, "ru"), /Некромантия/);
const material = "a chip of mica";
const line = { components: `V, S, M (${material})` };
const componentText = spellMetadataText(line, "ru");
assert.match(componentText, /В, С, М/);
assert.equal((componentText.match(/кусочек слюды/g) ?? []).length, 1, "Material in a combined component line appears once");
assert.doesNotMatch(componentText, /chip|mica/);
assert.ok(spellMetadataText({ components: "V (an author's whispered word)" }, "ru").includes("an author's whispered word"), "A verbal note is not guessed to be a material");
const nested = { source: "srd", data: { components: "V, S, M (a vessel (with a lid) and a diamond)", material: "a vessel (with a lid" } };
assert.equal(spellDisplayData(nested).material, "a vessel (with a lid) and a diamond");
assert.equal(nested.data.material, "a vessel (with a lid", "Only the display copy restores the full known producer's header");
assert.equal(describeSpellDisplayEntry({ source: "open5e", level: 3, data: {} }, "ru"), null, "Lite search entries still load their description lazily");
const knownProse = JSON.parse(fs.readFileSync(new URL("../docs/localization/open5e-prose-review.json", import.meta.url), "utf8")).entries.find(row => row.field === "desc").english;
const custom = { source: "homebrew", data: { desc: knownProse } };
assert.equal(describeSpellDisplayEntry(custom, "ru"), describeSpellDisplayEntry(custom, "en"), "Authored prose is preserved even when an exact catalog translation exists");
assert.notEqual(describeSpellDisplayEntry({ ...custom, source: "open5e" }, "ru"), describeSpellDisplayEntry(custom, "ru"));
assert.match(spellMetadataText({ spell_level: 3 }, "ru"), /3/);
assert.match(spellSummary({ spell_level: 3 }, "ru"), /3-й уровень/);
assert.match(spellSummary({ level: 1, range: 60, range_text: "60 feet" }, "ru"), /60 футов/);
for (const enabled of [true, 1, "yes", "true", " YES "]) {
  const api = { concentration: enabled, ritual: enabled, material_consumed: enabled, verbal: enabled };
  assert.equal(spellRowConcentrates(api), true);
  assert.match(spellMetadataText(api, "ru"), /Концентрация: Да/);
  assert.match(spellMetadataText(api, "ru"), /Ритуал: Да/);
  assert.match(spellSummary(api, "ru"), /концентрация · ритуал/);
}
for (const disabled of [false, 0, "no", "false", " NO "]) {
  const api = { concentration: disabled, ritual: disabled, material_consumed: disabled, verbal: disabled };
  assert.equal(spellRowConcentrates(api), false);
  assert.doesNotMatch(spellMetadataText(api, "ru"), /Концентрация|Ритуал|расходуемые|Компоненты/);
  assert.doesNotMatch(spellSummary(api, "ru"), /концентрация|ритуал/);
}
assert.equal(translateContext("ru", "Save", "missing-spell-context"), "Save");
assert.equal(translate("ru", "Save", { context: "missing-spell-context" }), "Сохранить", "Ordinary UI fallback behavior remains unchanged");
const authored = "A unique component the author wrote themselves.";
assert.ok(spellMetadataText({ material_specified: authored }, "ru").includes(authored));
assert.ok(spellMetadataText({ material_specified: "Save" }, "ru").includes("Save"), "An author component name is not an ordinary Save UI button");
assert.ok(spellSummary({ casting_time: "Save" }, "ru").includes("Save"), "An unknown casting value is not translated as a Save button");
const oldConcentration = spellMetadataText({ concentration: true, duration: "Concentration, up to 1 minute" }, "ru");
assert.match(oldConcentration, /Концентрация, до 1 минуты/);
assert.equal((oldConcentration.match(/Концентрация/g) ?? []).length, 1);
// A noun phrase must not become a false "complete" just because it lacks
// words such as you, damage or feet. The audit writes only to this scratch.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ogm-spell-metadata-audit-"));
try {
  const spell = JSON.parse(fs.readFileSync(new URL("../docs/localization/open5e-spell-additions-review.json", import.meta.url), "utf8")).checkedDescriptions[0];
  fs.writeFileSync(path.join(dir, "Spell.json"), JSON.stringify([
    { pk: spell.slug, fields: { name: spell.name, desc: spell.english, material_specified: "a polished silver disk engraved with roses" } },
    { pk: spell.slug, fields: { name: spell.name, desc: spell.english, material_specified: "_silver_disk_" } },
    { pk: spell.slug, fields: { name: spell.name, desc: spell.english, material_specified: "1st" } },
  ]));
  const output = path.join(dir, "report.json");
  const run = spawnSync(process.execPath, [fileURLToPath(new URL("./audit-russian-gameplay.mjs", import.meta.url)), dir, output], { encoding: "utf8" });
  assert.equal(run.status, 1, run.stderr);
  assert.equal(JSON.parse(fs.readFileSync(output, "utf8")).missingMetadata, 3, "Underscores and ordinal suffixes must not hide English from the audit");
  fs.writeFileSync(path.join(dir, "Spell.json"), JSON.stringify([{ pk: "new-uncatalogued-spell", fields: { name: "Гнев Frost", desc: "" } }]));
  const mixed = spawnSync(process.execPath, [fileURLToPath(new URL("./audit-russian-gameplay.mjs", import.meta.url)), dir, output], { encoding: "utf8" });
  assert.equal(mixed.status, 1, "A missing source description cannot disappear from the audit");
  const gaps = JSON.parse(fs.readFileSync(output, "utf8"));
  assert.equal(gaps.definitions, 1);
  assert.equal(gaps.missingNames, 1, "A partly Russian title is still an English gap");
  assert.equal(gaps.missingDescriptions, 1);
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`Exact spell metadata: ${review.entries.length} reviewed values, ru/en/fr, v1/v2 fields, reaction timing, component flags and unchanged canonical data`);
