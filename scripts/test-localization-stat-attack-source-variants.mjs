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
const review = read("docs/localization/upgrades/v0.44.1/stat-attack-source-variants-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 14);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 10);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 14);
assert.equal(new Set(review.entries.map(row => row.document)).size, 3);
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
  for (const locale of ["en", "fr", "es", "de", "zh"]) assert.strictEqual(printedBlockDisplay(block, locale), block);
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
const { parseAttack } = await import("../src/lib/bestiary/attack-parse.ts");
const rows = new Set(review.entries.map(row => `${row.registryKey}\0${row.ability}\0${row.english}`));
const damages = { acid: "урона кислотой", bludgeoning: "дробящего урона", cold: "урона холодом", fire: "урона огнём", force: "урона силовым полем", lightning: "урона электричеством", necrotic: "урона некротической энергией", piercing: "колющего урона", poison: "урона ядом", psychic: "урона психической энергией", radiant: "урона излучением", slashing: "рубящего урона", thunder: "урона звуком" };
let independentlyParsed = 0;
for (const row of review.entries) {
 const p = row.parameters, witness = row.nameWitness;
 if (witness) {
 assert.equal(witness.ability, row.ability);
 assert.equal(hash(witness.english), witness.sourceSha256);
 assert.equal(registry[witness.registryKey].abilities[`${witness.ability}\0${witness.english}`].name, row.russianName);
 assert.ok(!rows.has(`${witness.registryKey}\0${witness.ability}\0${witness.english}`), "The name witness predates this new group; it is not circular");
 } else { assert.ok(row.nameDecision.rationale.length > 50); assert.ok(row.nameDecision.sources.length); }
 assert.match(row.english.replaceAll("_", ""), /^(?:Melee|Ranged)(?: or Ranged)? (?:Weapon|Spell) Attack[.:]/);
 assert.ok(row.sourceCaveat.includes("Canonical") || row.sourceCaveat.includes("canonical"));
 const header = { Melee: "Рукопашная", Ranged: "Дальнобойная", "Melee or Ranged": "Рукопашная или дальнобойная" }[p.style];
 assert.ok(row.russian.startsWith(`${header} атака ${p.kind === "Weapon" ? "оружием" : "заклинанием"}:`));
 const bonus = /([+−-]\d+) к попаданию/.exec(row.russian);
 assert.equal(Number(bonus[1].replace("−", "-")), p.toHit);
 if (p.mixedRangeFeet) {
  assert.match(row.russian, /досягаемость.*или дистанция/);
  const range = p.mixedRangeFeet[0] + (p.mixedRangeFeet[1] === null ? "" : `/${p.mixedRangeFeet[1]}`);
  assert.ok(row.russian.includes(`дистанция ${range} футов`));
 } else if (p.sourceExtentLabel === "reach" || (p.sourceExtentLabel === null && p.style === "Melee")) assert.match(row.russian, /досягаемость/);
 else assert.match(row.russian, /дистанция/);
 assert.ok(row.russian.includes({ target: "одна цель", creature: "одно существо", "prone creature": "одно лежащее ничком существо" }[p.target]));
 const sourceTypes = row.english.match(/\b(?:acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)\b/g) ?? [];
 assert.deepEqual(p.damage.map(value => value.type), sourceTypes);
 for (const d of p.damage) assert.ok(row.russian.includes(`${d.average}${d.dice ? ` (${d.dice})` : ""} ${damages[d.type]}`));
 const parsed = parseAttack({ name: row.ability, desc: row.english });
 if (parsed) { assert.equal(Number(bonus[1]), parsed.toHit); independentlyParsed++; }
}
assert.equal(review.entries.filter(row => row.parameters.kind === "Spell").length, 1);
assert.equal(review.entries.filter(row => row.parameters.style === "Melee or Ranged").length, 0);
assert.equal(new Set(review.entries.flatMap(row => row.parameters.damage.map(d => d.type))).size, 6);
assert.ok(independentlyParsed > 0);
console.log(`Source stat variants:14 full fields/14creatures/10source names/threepublications;source punctuation, unchanged source rules andsix damage types, name provenance and full canonical/custom/locale boundaries passed. Actual source fields:${liveFields}; independent engine-parser checks:${independentlyParsed}.`);
