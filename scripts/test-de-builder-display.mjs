import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { register } from "node:module";
register("./lib/register-routes.mjs", import.meta.url);

const { contentName } = await import("../src/lib/content/names.ts");
const { spellFilterPickers } = await import("../src/components/sheet/spellFilters.ts");
const { translate, installCatalog } = await import("../src/lib/i18n/translate.ts");
installCatalog("de", JSON.parse(await readFile(new URL("../src/lib/i18n/de.json", import.meta.url), "utf8")));
const de = (key, vars) => translate("de", key, vars);
assert.equal(de("About {name}", { name: "Magier" }), "Über Magier");
assert.equal(de("{field}, in your own words", { field: "Ideal" }), "Ideal: in eigenen Worten");

assert.equal(contentName("classes", "Wizard", "de"), "Magier");
assert.equal(contentName("species", "Gnome (Rock)", "de"), "Felsengnom");
assert.equal(contentName("spells", "Detect Magic", "de"), "Magie entdecken");
assert.equal(contentName("items", "Spellbook", "de"), "Zauberbuch");
assert.equal(contentName("spells", { name: "Shield", source: "homebrew" }, "de"), "Shield");
assert.equal(contentName("classes", "Artificer", "de"), "Artificer");
assert.equal(contentName("classes", "Wizard", "en"), "Wizard");
const choices = { schools: ["evocation", "abjuration"], castingTimes: ["action", "reaction"], anyConcentration: true, anyRitual: true };
const english = spellFilterPickers(choices);
const german = spellFilterPickers(choices, de);
assert.equal(english[0].options[0].label, "School: any");
assert.equal(german[0].options[0].label, "Schule: Alle");
assert(german[1].options.some((entry) => entry.label.endsWith("Reaktion")));
assert.equal(german[2].options[1].label, "Konzentration: Erforderlich");
assert.deepEqual(german.map((value) => value.options.map((entry) => entry.value)), english.map((value) => value.options.map((entry) => entry.value)));
console.log("German builder options, English fallback, unchanged filter keys and homebrew names passed");
