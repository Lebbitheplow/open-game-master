import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { createRequire, register } from "node:module";
import { translatePublishedTrait } from "./lib/localization-published-traits.mjs";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const hash = text => createHash("sha256").update(text).digest("hex");
const review = read("docs/localization/upgrades/v0.44.1/supplemental-published-traits-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
assert.equal(review.entries.length, 780);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 641);
assert.equal(new Set(review.entries.map(row => row.document)).size, 7);
assert.deepEqual(review.counts.byRule, { "nature-needs": 218, "false-appearance": 106, "incorporeal-movement": 45, "pack-tactics": 67, "magic-resistance": 64, "keen-senses": 24, flyby: 29, "blood-frenzy": 19, "magic-weapons": 6, "amorphous-opening": 39, "undead-fortitude": 17, "monstrosity-resilience": 38, "bfrd-resilience": 108 });
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
let liveFields = 0;
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(row.russian.match(/\b\d*d\d+\b/gi), row.english.match(/\b\d*d\d+\b/gi));
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ""), /[A-Za-z]{3,}/);
  assert.deepEqual(translatePublishedTrait({ name: row.ability, desc: row.english }, row.name, row.slug, row.document), { russianName: row.russianName, russian: row.russian, parameters: row.parameters });
  const record = registry[row.registryKey];
  assert.equal(record.sourceName, row.name);
  assert.equal(record.sourceDocument, row.sourceTitle);
  assert.ok(["Open Gaming License", "ORC License"].includes(row.license));
  assert.deepEqual(record.abilities[`${row.ability}\0${row.english}`], { name: row.russianName, desc: row.russian });
  const original = { name: row.ability, desc: row.english, engine: { kind: "source-rule", uses: 3 } };
  const block = { source: { name: row.name, document: row.sourceTitle }, traits: [original], actions: [], reactions: [], legendary: [] };
  const frozen = JSON.stringify(block);
  const shown = printedBlockDisplay(block, "ru");
  assert.equal(shown.traits[0].name, row.russianName);
  assert.equal(shown.traits[0].desc, row.russian);
  assert.equal(shown.traits[0].engine, original.engine);
  assert.equal(JSON.stringify(block), frozen);
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(printedBlockDisplay(block, locale), block);
  const edited = { ...block, traits: [{ ...original, desc: `${original.desc} My own rule.` }] };
  assert.equal(printedBlockDisplay(edited, "ru").traits[0], edited.traits[0]);
  const custom = { ...block, source: { name: row.name, document: "My own book", rulebook: row.registryKey } };
  assert.equal(printedBlockDisplay(custom, "ru"), custom);
  if (getEntryDetail) {
    const entry = getEntryDetail("monsters", row.slug);
    assert.equal(entry.name, row.name);
    assert.equal(entry.document, row.sourceTitle);
    const actual = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    const index = Number(/^printed\.traits\[(\d+)\]$/.exec(row.field)[1]);
    assert.equal(actual.traits[index].name, row.ability);
    assert.equal(actual.traits[index].desc, row.english);
    actual.source = { name: entry.name, document: entry.document };
    assert.equal(printedBlockDisplay(actual, "ru").traits.filter(item => item.name === row.russianName && item.desc === row.russian).length, 1, "A restored sidebar cannot change which complete source trait is asserted");
    liveFields++;
  }
}
const prepare = (name, desc, creature = "Ghost") => translatePublishedTrait({ name, desc }, creature);
const special = slug => review.entries.find(row => row.slug === slug && row.ability === "False Appearance").russian;
assert.match(special("blood-flurry"), /если поглощало кровь за последние 24 часа/);
assert.match(special("swarm-ice-borers"), /за последние 2 часа рой наносил урон существу, у которого есть кровь/);
assert.match(special("earth-dragon-wyrmling-a5e"), /неподвижным в связанной с ним области/);
assert.match(special("zaratan"), /на поверхности океана, не считая дрейфа/);
assert.doesNotMatch(special("stryx"), /неподвиж/);
assert.match(special("stryx-tob1-2023"), /клюв закрытым и не говорит/);
assert.match(special("caltrop-golem"), /обычной кучи калтропов/);
assert.equal(review.entries.find(row => row.slug === "invisible_stalker_bf").russian, "Существо не нуждается в воздухе, еде, питье и сне.", "A source actor's name does not add the invisible condition to its needs trait");
assert.equal(prepare("Ooze Nature", "The ghost doesn't require sleep.").russian, "Существо не нуждается во сне.");
assert.doesNotMatch(prepare("Ooze Nature", "The ghost doesn't require sleep.").russian, /воздух|пище|еде|питье/);
assert.equal(prepare("Elemental Nature", "The ghost doesn't require air, sustenance, or sleep.").russian, "Существо не нуждается в воздухе, пище и сне.");
assert.equal(prepare("Amorphous", "The ghost can move through a space as narrow as 1 foot wide without squeezing.").parameters.unit, "foot");
assert.match(prepare("Amorphous", "The ghost can move through a space as narrow as 1 inch wide without squeezing.").russian, /1 дюйм/);
const incorporeal = prepare("Incorporeal Movement", "The ghost can move through creatures and objects. It takes 11 (2d10) force damage if it ends its turn inside an object.");
assert.doesNotMatch(incorporeal.russian, /труднопроходим/);
assert.match(incorporeal.russian, /11 \(2d10\) урона силовым полем/);
const resilience = (slug, ability) => review.entries.find(row => row.slug === slug && row.parameters.rule === "bfrd-resilience" && (!ability || row.ability === ability));
const bfrd = review.entries.filter(row => row.parameters.rule === "bfrd-resilience");
assert.equal(bfrd.length, 108);
assert.equal(new Set(bfrd.map(row => row.parameters.sourceBody)).size, 24);
assert.equal(new Set(bfrd.map(row => row.ability)).size, 17);
assert.match(resilience("camel_bf").russian, /половина.*воды/);
assert.doesNotMatch(resilience("camel_bf").russian, /иммунитет/);
assert.match(resilience("insatiable_brood_bf", "Aberrant Resilience").russian, /с преимуществом.*изменяют его форму/);
assert.doesNotMatch(resilience("insatiable_brood_bf", "Aberrant Resilience").russian, /иммунитет|Очарованный|Ошеломлённый/);
assert.match(resilience("aboleth_bf").russian, /устойчивость к состояниям.*Ошеломлённый/);
assert.doesNotMatch(resilience("aboleth_bf").russian, /иммунитет|половин/);
assert.match(resilience("rat_swarm_of_rats_bf").russian, /сопротивление дробящему, колющему и рубящему урону, а также иммунитет/);
assert.doesNotMatch(resilience("rat_swarm_of_rats_bf").russian, /немагических/);
assert.match(resilience("flesh_golem_bf").russian, /иммунитет к урону ядом, а также к дробящему, колющему и рубящему урону от немагических атак/);
assert.doesNotMatch(resilience("flesh_golem_bf").russian, /психической/);
assert.match(resilience("stone_golem_bf").russian, /психической энергией/);
assert.match(resilience("lemure_bf").russian, /сопротивление урону холодом\./);
assert.doesNotMatch(resilience("lemure_bf").russian, /электричеств/);
assert.equal(resilience("vampire_bf").russian, "У существа есть иммунитет к истощению.");
assert.match(resilience("gray_ooze_bf").russian, /устойчивость к состояниям «Схваченный» и «Опутанный»/);
assert.doesNotMatch(resilience("black_pudding_bf").russian, /Схваченный/);
assert.doesNotMatch(resilience("pegasus_bf").russian, /немагических/);
assert.match(resilience("couatl_bf").russian, /немагических атак/);
for (const row of bfrd) {
  const ability = { name: row.ability, desc: row.english };
  for (const document of ["wotc-srd", "my-own-book", ""]) assert.equal(translatePublishedTrait(ability, row.name, row.slug, document), null);
  assert.equal(translatePublishedTrait({ ...ability, desc: `${row.english} Only in moonlight.` }, row.name, row.slug, "blackflag"), null);
  assert.equal(translatePublishedTrait(ability, "My own beast", "homebrew:my-own-beast", "blackflag"), null);
}
assert.equal(prepare("Keen Hearing and Smell", "The ghost has advantage on Perception checks that rely on hearing and smell.").parameters.senses, "hearing and smell");
assert.equal(prepare("Keen Hearing and Smell", "The ghost has advantage on Wisdom (Perception) checks that rely on hearing or smell.").parameters.explicitWisdom, true);
for (const [name, desc] of [
  ["Magic Resistance", "The ghost has advantage on saving throws against spells and other magical effects. This ends in sunlight."],
  ["Magic Resistance", "The ghost has advantage on saving throws against spells and other magical effects while invisible."],
  ["Magic Weapons", "The ghost's weapon attacks are made with magical (+1) weapons."],
  ["Blood Frenzy", "The ghost can take 3 legendary actions instead of 1."],
  ["Pack Tactics", "The ghost has advantage on attack rolls against a creature if at least one of the ghost's allies is within 5 feet of the creature."],
  ["Incorporeal Movement", "The ghost can move through other creatures and objects as if they were difficult terrain. It takes no damage."],
  ["Undead Nature", "The ghost doesn't require air or sleep while in darkness."],
  ["Magic Resistance", "The dragon has advantage on saving throws against spells and other magical effects."],
  ["False Appearance", "While the ghost remains motionless in bright light, it is indistinguishable from an ordinary object."],
  ["False Appearance", "While the ghost remains motionless, it is indistinguishable from an unknown object."],
  ["False Appearance", "While the ghost remains motionless, it is indistinguishable from an ordinary object. It can still attack."],
]) assert.equal(prepare(name, desc), null, "Unknown conditions, altered mechanics and another actor need separate whole-field review");
let allFalseAppearanceFields = 0;
if (fixture) {
  const require = createRequire(import.meta.url);
  const db = new (require("better-sqlite3-multiple-ciphers"))(fixture, { readonly: true, fileMustExist: true });
  const seen = new Set();
  for (const raw of db.prepare("SELECT slug FROM monsters").all()) {
    const entry = getEntryDetail("monsters", raw.slug);
    if (!entry || seen.has(entry.slug) || !review.documents[entry.documentSlug]) continue;
    seen.add(entry.slug);
    const block = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    if (!block) continue;
    block.source = { name: entry.name, document: entry.document };
    const shown = printedBlockDisplay(block, "ru");
    for (const [index, trait] of block.traits.entries()) if (trait.name === "False Appearance") {
      assert.equal(shown.traits[index].name, "Ложная внешность", `${entry.slug}: every existing published variant, including prior translations`);
      assert.notEqual(shown.traits[index].desc, trait.desc, `${entry.slug}: no remaining complete English False Appearance field`);
      allFalseAppearanceFields++;
    }
  }
  db.close();
  assert.ok(allFalseAppearanceFields >= 106, "The completeness check covers every new variant and existing translated variants");
}
console.log(`Supplemental published traits: 780 complete fields, 641 creatures, seven publications, thirteen strict rules; source mechanics, author edits and foreign locales unchanged. Actual public fields checked: ${liveFields}; all published False Appearance fields: ${allFalseAppearanceFields}.`);
