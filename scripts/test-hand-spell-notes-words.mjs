// Issue 1499: three texts on a spell card stayed in English at a table in
// another language: a cantrip that takes the place of an attack, a cast paid
// in a pool (a monk's ki), and a feat's spell cast at will.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-jsx.mjs", import.meta.url);

const { deriveHand, FRESH_TURN } = await import("../src/lib/battlemap/hand.ts");
const { freeUseOf } = await import("../src/lib/battlemap/hand-spells.ts");
const { bundledSpellFacts } = await import("../src/lib/srd/spell-facts.ts");
const { freeCastFeatureName } = await import("../src/lib/srd/feat-spells.ts");
const { resourceDisplayName } = await import("../src/lib/srd/class-resources-fr.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");

const LOCALES = ["fr", "es", "de", "zh", "tr", "ru"];
const catalogs = {};
for (const code of LOCALES) {
  catalogs[code] = JSON.parse(fs.readFileSync(new URL(`../src/lib/i18n/${code}.json`, import.meta.url), "utf8")).messages;
  await import(`../src/lib/i18n/${code}-catalog.ts`);
}
const tFor = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const lineOf = (locale, key, vars = {}) => {
  assert.ok(catalogs[locale][key], `${locale} carries "${key}"`);
  return catalogs[locale][key].replace(/\{(\w+)\}/g, (_, name) => String(vars[name]));
};
const feature = (name) => ({ name, description: "" });
const hero = (over) => ({ id: "s1", name: "Mira", equipment: [], conditions: [], feats: [], attacks: [], saves: [], skills: [], spells: [], acOverride: true, ac: 12, initiative: 0, speed: 30, race: "", subclass: "", classes: [], features: [], maxHp: 40, currentHp: 40, proficiencies: { saves: [], skills: [], weapons: [], armor: [], tools: [] }, class: "monk", level: 6, abilities: { str: 10, dex: 16, con: 10, int: 16, wis: 14, cha: 10 }, resources: {}, spellcasting: null, ...over });

const monk = hero({ features: [feature("Shadow Arts")], resources: { ki: { max: 6, used: 1 } } });
const paid = (t) => freeUseOf(monk, "Darkness", bundledSpellFacts("Darkness"), t);
assert.deepEqual([paid(undefined).line, paid(undefined).note], ["2 Ki Points", "No slot: 2 Ki Points a cast, 2 more until a short rest."], "English is unchanged");
for (const locale of LOCALES) {
  const resource = resourceDisplayName("ki", locale) ?? "Ki Points";
  assert.equal(paid(tFor(locale)).line, `2 ${resource}`);
  assert.equal(paid(tFor(locale)).note, lineOf(locale, "No slot: {cost} {resource} a cast, {left} more until a short rest.", { cost: 2, resource, left: 2 }));
}

for (const locale of LOCALES) lineOf(locale, "No slot: {cost} {resource} a cast, {left} more until a long rest.");

const reader = hero({ class: "wizard", features: [feature(freeCastFeatureName("Detect Magic", "Eldritch Adept", "at will"))] });
const willing = (t) => freeUseOf(reader, "Detect Magic", bundledSpellFacts("Detect Magic"), t).line;
assert.equal(willing(undefined), "Free · at will");
for (const locale of LOCALES) assert.equal(willing(tFor(locale)), lineOf(locale, "Free · at will"));

const SWING = "Extra Attack: this cantrip can take the place of one attack of your Attack action.";
const singer = hero({ class: "wizard", subclass: "Bladesinging", classes: [{ id: "wizard", class: "wizard", name: "wizard", level: 6, subclass: "Bladesinging" }], features: [feature("Extra Attack")], spells: [{ name: "Fire Bolt", level: 0, prepared: true }], spellcasting: { ability: "int", saveDc: 14, attackBonus: 6, slots: {}, known: ["Fire Bolt"], prepared: ["Fire Bolt"], cantrips: ["Fire Bolt"] } });
const bolt = (locale) => JSON.stringify(deriveHand(singer, { ...FRESH_TURN, mine: true }, {}, locale ? tFor(locale) : undefined, locale ?? "en").find((card) => card.id === "spell:fire bolt"));
assert.ok(bolt(null)?.includes(SWING), "the English card carries the note");
for (const locale of LOCALES) {
  assert.ok(bolt(locale).includes(lineOf(locale, SWING)), `${locale} reads the note`);
  assert.ok(!bolt(locale).includes(SWING), `${locale} no longer shows it in English`);
}

console.log("hand-spell-notes-words: passed");
