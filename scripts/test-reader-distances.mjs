// Distances in the reader's own unit (issue 1493). French, German and
// Spanish readers see metres, as their translated rulebooks count them
// (1.5 m to each 5 ft square, so 30 ft is 9 m); every other reader keeps
// feet. The rules, the engine, the tools and the model all stay in feet:
// only the figure a reader sees changes (src/lib/i18n/distance.ts), and a
// table that plays in one of those languages hears metres from the narrator.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-routes.mjs", import.meta.url);

const { translate } = await import("../src/lib/i18n/translate.ts");
for (const locale of ["fr", "es", "de", "zh", "tr", "ru"]) {
  await import(`../src/lib/i18n/${locale}-catalog.ts`);
}
const { distanceSlots, feetFromMetres, inMetres, metresFromFeet, readsMetres, tableReadsMetres } = await import("../src/lib/i18n/distance.ts");
const { languageDirective } = await import("../src/lib/dm/table-language-logic.ts");
const { spellTargetWords } = await import("../src/lib/battlemap/spell-glyph-logic.ts");
const { rulerFor, jumpRulerFor } = await import("../src/lib/battlemap/board-move.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

test("the convention is the translated SRDs': 1.5 m to each 5 ft, and a typed figure lands on the nearest square", () => {
  assert.deepEqual([5, 10, 15, 30, 60, 120].map(metresFromFeet), [1.5, 3, 4.5, 9, 18, 36]);
  assert.deepEqual([1.5, 4.5, 9, 18].map((metres) => feetFromMetres(metres)), [5, 15, 30, 60]);
  assert.equal(feetFromMetres(10), 35, "10 m is no square: it lands on 10.5 m, 35 ft");
  assert.equal(feetFromMetres(10, 1), 33, "off the grid, on the nearest foot");
});

test("French, German and Spanish read metres; English, Chinese, Turkish and Russian keep feet, as their rulebooks do", () => {
  assert.deepEqual(["fr", "es", "de"].map(readsMetres), [true, true, true]);
  assert.deepEqual(["en", "zh", "tr", "ru"].map(readsMetres), [false, false, false, false]);
  assert.deepEqual(["french", "german", "spanish"].map(tableReadsMetres), [true, true, true]);
  assert.deepEqual(["english", "turkish", "russian", "italian"].map(tableReadsMetres), [false, false, false, false]);
});

test("the distances of a line are read from its English: a placeholder followed by ft, feet or -foot, and a run of them sharing one", () => {
  assert.deepEqual(distanceSlots("{feet} ft"), ["feet"]);
  assert.deepEqual(distanceSlots("{reach} ft / {range}/{long} ft"), ["reach", "range", "long"]);
  assert.deepEqual(distanceSlots("{reach} / {range} ft"), ["reach", "range"]);
  assert.deepEqual(distanceSlots("{feet}-foot {shape}"), ["feet"]);
  assert.deepEqual(distanceSlots("{feet}-ft {shape}"), ["feet"]);
  assert.deepEqual(distanceSlots("Back where you stood: {feet} feet of movement returned."), ["feet"]);
  assert.deepEqual(distanceSlots("{left} left"), [], "a count is no distance");
  assert.deepEqual(distanceSlots("{name} is back on their feet at {hp} HP"), [], "on their feet is no distance");
});

test("a translated line says metres in the reader's own figures; English and the feet languages are unchanged", () => {
  assert.equal(translate("fr", "{feet} ft", { feet: 30 }), "9 m");
  assert.equal(translate("fr", "{feet} ft", { feet: 5 }), "1,5 m", "the reader's decimal comma");
  assert.equal(translate("de", "{range}/{long} ft", { range: 80, long: 320 }), "24/96 m");
  assert.equal(translate("es", "Speed {speed} ft", { speed: 30 }), "Velocidad 9 m");
  assert.equal(translate("fr", "{feet} ft left", { feet: 25 }), "7,5 m restants");
  assert.equal(translate("en", "{feet} ft", { feet: 30 }), "30 ft");
  assert.equal(translate("tr", "{feet} ft", { feet: 30 }), "30 fit");
  assert.equal(translate("ru", "{feet} ft", { feet: 30 }), "30 фт");
  assert.equal(inMetres("fr", "{feet} ft", { feet: "Touch" }).feet, "Touch", "words are left as they came");
});

test("a line the catalog lacks reads English, and keeps its feet with it: 9 ft would be wrong in both", () => {
  assert.equal(translate("fr", "A brand new line {feet} ft away", { feet: 30 }), "A brand new line 30 ft away");
});

test("no French, German or Spanish line with a distance still says feet: a figure or a placeholder before pi, pieds, Fuß or pies", () => {
  const unit = { fr: /(?:\d|\})\s?(?:pi\b|pieds?\b|ft\b)/, de: /(?:\d|\})\s?(?:Fuß|ft\b)/, es: /(?:\d|\})\s?(?:pies?\b|ft\b)/ };
  const label = { fr: /\((?:pieds|pi|ft)\)|en pieds/, de: /\(Fuß\)|in Fuß/, es: /\(pies\)|en pies/ };
  const hasDistance = /\b(ft|feet|foot)\b|-foot\b|-ft\b/;
  for (const locale of ["fr", "de", "es"]) {
    const catalog = JSON.parse(fs.readFileSync(new URL(`../src/lib/i18n/${locale}.json`, import.meta.url), "utf8"));
    const lines = [
      ...Object.entries(catalog.messages),
      ...Object.entries(catalog.contexts).flatMap(([english, senses]) => Object.values(senses).map((text) => [english, text])),
    ];
    const left = lines.filter(([english, text]) => hasDistance.test(english) && text !== english && (unit[locale].test(text) || label[locale].test(text)));
    assert.deepEqual(left.map(([english, text]) => `${english} -> ${text}`), [], `${locale}.json still counts in feet`);
  }
});

test("every workshop number field that holds feet is read in the reader's unit: its label names feet, so it carries `distance`", () => {
  // A field added without it shows a French reader "Taille en mètres: 15"
  // for a 15 ft area, the label translated and the figure not.
  const roots = ["../src/app/workshop", "../src/app/campaigns/[campaignId]"];
  const files = roots.flatMap((root) => fs.readdirSync(new URL(root, import.meta.url), { recursive: true }).filter((name) => String(name).endsWith(".tsx")).map((name) => new URL(`${root}/${name}`, import.meta.url)));
  const feetLabel = /label=\{t\("(?:[^"]*\((?:ft|feet)\)|[^"]* in feet[^"]*|Feet)"/;
  const missing = [];
  let seen = 0;
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    for (const match of source.matchAll(/<(NumberField|NumberStepper|OptionalStepper|EffectStepper)\b/g)) {
      const end = source.indexOf("/>", match.index);
      const element = source.slice(match.index, end < 0 ? match.index + 600 : end);
      if (!feetLabel.test(element)) continue;
      seen += 1;
      if (!/\bdistance\b/.test(element.replace(feetLabel, ""))) missing.push(`${String(file).split("/src/")[1]}: ${feetLabel.exec(element)[0]}`);
    }
  }
  assert.ok(seen >= 12, `the scan found only ${seen} feet fields: its pattern no longer matches the editors`);
  assert.deepEqual(missing, []);
});

test("the board's ruler and the Hand's area words read in the reader's unit", () => {
  const fr = (key, vars) => translate("fr", key, vars);
  assert.equal(spellTargetWords({ area: { blast: { self: true, shape: "sphere", feet: 20 } } }, fr), "6 m autour de toi");
  assert.equal(spellTargetWords({ area: { blast: { shape: "cone", feet: 15 } } }, fr), "cône de 4,5 m");
  assert.equal(spellTargetWords({ area: { blast: { shape: "cone", feet: 15 } } }), "15-ft cone", "English as before");
  const view = { width: 10, height: 10, terrain: ".".repeat(100), tokens: [{ id: "a", x: 0, y: 0 }], reachable: [], budgetLeft: 6 };
  assert.equal(rulerFor(view, "a", { x: 2, y: 0 }, false, 1, fr)?.label, "3 m");
  assert.equal(rulerFor(view, "a", { x: 2, y: 0 }, false)?.label, "10 ft");
  assert.equal(jumpRulerFor(view, "a", { x: 3, y: 0 }, 15, fr)?.label, "saut de 4,5 m");
});

test("a French, German or Spanish table's narrator says metres and keeps feet in every tool call; others are told nothing new", () => {
  for (const language of ["french", "german", "spanish"]) {
    assert.match(languageDirective(language), /Say distances in metres.*30 ft is 9 m.*send feet to the tools/);
  }
  for (const language of ["turkish", "russian", "italian"]) {
    assert.doesNotMatch(languageDirective(language), /metres/);
  }
  assert.equal(languageDirective("english"), "");
});

console.log(`${passed} reader distance tests passed`);
