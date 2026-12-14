import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const review = read("docs/localization/upgrades/v0.44.1/additional-breaths-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 22);
assert.equal(review.entries.filter(row => row.ability.includes("Breath")).length, 19);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 19);
assert.equal(new Set(review.entries.map(row => row.document)).size, 5);
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
const bySlug = new Map();
let liveFields = 0;
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(ruleQuantities(row.russianName), ruleQuantities(row.ability));
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ""), /[A-Za-z]{3,}/);
  const record = registry[row.registryKey];
  assert.equal(record.sourceName, row.name);
  assert.equal(record.sourceDocument, row.sourceTitle);
  assert.deepEqual(record.abilities[`${row.ability}\0${row.english}`], { name: row.russianName, desc: row.russian });
  const field = /^printed\.(\w+)\[(\d+)\]$/.exec(row.field);
  assert.ok(field);
  const block = { source: { name: row.name, document: row.sourceTitle, rulebook: "aboleth" }, traits: [], actions: [], bonus: [], reactions: [], legendary: [] };
  const original = { name: row.ability, desc: row.english, engine: { kind: "unchanged", id: "canonical-action", counter: 3 } };
  block[field[1]].push(original);
  const frozen = JSON.stringify(block);
  const result = printedBlockDisplay(block, "ru")[field[1]][0];
  assert.equal(result.name, row.russianName);
  assert.equal(result.desc, row.russian);
  assert.strictEqual(result.engine, original.engine);
  assert.equal(JSON.stringify(block), frozen);
  for (const locale of ["en", "fr", "es", "de"]) assert.strictEqual(printedBlockDisplay(block, locale), block);
  const authored = { ...block, [field[1]]: [{ ...original, desc: `${row.english} My own rule.` }] };
  assert.equal(printedBlockDisplay(authored, "ru")[field[1]][0].desc, authored[field[1]][0].desc);
  const renamed = { ...block, [field[1]]: [{ ...original, name: "My custom ability" }] };
  assert.equal(printedBlockDisplay(renamed, "ru")[field[1]][0].name, "My custom ability");
  if (getEntryDetail) {
    const entry = getEntryDetail("monsters", row.slug);
    const before = JSON.stringify(entry);
    assert.equal(entry.documentSlug, row.document);
    const actual = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    assert.equal(actual[field[1]][Number(field[2])].name, row.ability);
    assert.equal(actual[field[1]][Number(field[2])].desc, row.english);
    actual.source = { name: entry.name, document: entry.document };
    assert.equal(printedBlockDisplay(actual, "ru")[field[1]][Number(field[2])].desc, row.russian);
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
const action = slug => review.entries.find(row => row.slug === slug && row.ability.includes("Breath"));
const related = (slug, ability) => review.entries.find(row => row.slug === slug && row.ability === ability);
for (const slug of ["dragon-eel", "dragoneel-tob1-2023"]) {
 assert.match(action(slug).russian, /Каждая цель в этой линии/);
 assert.doesNotMatch(action(slug).russian, /Каждое существо/);
}
assert.match(action("ouroban").russian, /спасбросок Телосложения Сл 13/);
for (const slug of ["edjet", "elementalist", "heavy-cavalry", "light-cavalry", "ouroban"]) assert.match(action(slug).russianName, /после короткого или продолжительного отдыха/);
for (const slug of ["lanterndragonette-tob1-2023", "salamander-noble-a5e"]) assert.equal(action(slug).russianName, "Огненное дыхание");
assert.match(action("three-headed-clockwork-dragon").russian, /тремя отдельными 60-футовыми конусами.*с помехой.*только от одного дыхания/);
assert.match(action("elementalist").russian, /10 \(3d6\) урона того типа.*Стихийная специализация/);
assert.doesNotMatch(action("elementalist").russian, /10 \(3d6\) урона огнём/);
const focus = related("elementalist", "Elemental Focus");
assert.match(focus.russian, /Харизма.*заклинаний 13, \+5.*Пещера \(Земля\).*сопротивление урону ядом/s);
assert.equal((focus.russian.match(/три раза в день/g) ?? []).length, 4);
assert.doesNotMatch(focus.russian, /каждое.*три раза|без материальных|без концентрации/);
assert.equal(focus.spellReferences.length, 12);
const { contentName } = await import("../src/lib/content/names.ts");
for (const ref of focus.spellReferences) {
 assert.ok(focus.english.toLowerCase().includes(ref.english.toLowerCase()));
 assert.ok(focus.russian.includes(`«${ref.russian}»`));
 assert.equal(ref.labelOnly, true, "The label binding does not claim another publication's spell body is this source's definition");
 assert.equal(contentName("spells", ref.english, "ru"), ref.russian);
 if (getEntryDetail) {
  const spell = getEntryDetail("spells", ref.slug);
  assert.equal(spell.name, ref.english);
  assert.equal(spell.documentSlug, ref.catalogDocument);
  assert.equal(contentName("spells", spell, "ru"), ref.russian);
 }
}
const spores = related("mindrot-thrall", "Mindrot Spores");
assert.match(spores.russian, /вдыхании или проглатывании.*конце каждого продолжительного отдыха.*9 \(2d8\) урона кислотой.*максимум хитов.*двух продолжительных отдыхов подряд.*24 часа.*труп не уничтожен/s);
assert.doesNotMatch(spores.russian, /немедленно восстанавливает|восстанавливается максимум/);
assert.match(related("mindrot-thrall", "Fungal Aura").russian, /начинающее свой ход.*5 футов.*спасброске Телосложения Сл 13/);
assert.match(action("mindrot-thrall").russian, /При провале спасброска.*заражается спорами гниения разума/);
console.log(`Additional breaths:19 full variants +3 full references, five publications,12 canonical spell-name labels; exact rest/recharge timing, target kinds, flexible damage and spore disease distinctions passed. Actual source fields: ${liveFields}.`);
