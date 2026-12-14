import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const { parseAttack } = await import("../src/lib/bestiary/attack-parse.ts");
const { ruleQuantities } = await import("./lib/localization-rule-quantities.mjs");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const review = read("docs/localization/upgrades/v0.44.1/conditional-attack-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 127);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 120);
const typeWords = { acid: "кислотой", bludgeoning: "дробящего", cold: "холодом", fire: "огнём", force: "силовым полем", lightning: "электричеством", necrotic: "некротической энергией", piercing: "колющего", poison: "ядом", psychic: "психической энергией", radiant: "излучением", slashing: "рубящего", thunder: "звуком" };
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.deepEqual(ruleQuantities(row.russianName), ruleQuantities(row.ability), "All source title counts, recharge limits and spell levels survive");
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(row.russian.match(/\d+/g), row.english.match(/\d+/g), "Each number remains in the same source-clause order");
  assert.deepEqual(row.russian.match(/\d+d\d+(?:\s*[+−-]\s*\d+(?:d\d+)?)?/g), row.english.match(/\d+d\d+(?:\s*[+−-]\s*\d+(?:d\d+)?)?/g), "Dice and signed modifiers are unchanged");
  const attackKind = /^[_*]*(Melee or Ranged|Melee|Ranged) (Weapon|Spell) Attack:/.exec(row.english);
  assert.ok(attackKind);
  assert.ok(row.russian.startsWith(attackKind[1] === "Melee or Ranged" ? "Рукопашная или дальнобойная" : attackKind[1] === "Melee" ? "Рукопашная" : "Дальнобойная"));
  assert.ok(row.russian.includes(attackKind[2] === "Weapon" ? "атака оружием:" : "атака заклинанием:"));
  for (const [english, russian] of Object.entries(typeWords)) assert.equal((row.english.match(new RegExp(`\\b${english} damage`, "g")) ?? []).length, (row.russian.match(new RegExp(russian, "g")) ?? []).length, `${row.slug}: ${english} damage clauses are neither replaced nor dropped`);
  assert.doesNotMatch(row.russian.replace(/\d+d\d+/g, ""), /[A-Za-z]{3,}/);
  const record = registry[row.registryKey];
  assert.equal(record.sourceName, row.name);
  assert.equal(record.sourceDocument, row.sourceTitle);
  const original = { name: row.ability, desc: row.english, engine: { dice: "1d8+4" } };
  const block = { source: { name: row.name, document: row.sourceTitle, rulebook: "aboleth" }, traits: [], actions: [original], reactions: [], legendary: [] };
  const before = JSON.stringify(block);
  const shown = printedBlockDisplay(block, "ru");
  assert.equal(shown.actions[0].name, row.russianName);
  assert.equal(shown.actions[0].desc, row.russian);
  assert.equal(shown.actions[0].engine, original.engine);
  assert.equal(JSON.stringify(block), before);
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(printedBlockDisplay(block, locale), block);
  const edited = { ...block, actions: [{ ...original, desc: `${original.desc} My own addition.` }] };
  assert.equal(printedBlockDisplay(edited, "ru").actions[0], edited.actions[0], "Edited author prose is never partially replaced");
  const own = { ...block, source: { ...block.source, document: "My own book" } };
  assert.equal(printedBlockDisplay(own, "ru"), own, "A copied page link cannot impersonate the source publication");
  const parsed = parseAttack({ name: row.ability, desc: row.english });
  if (parsed) assert.equal(Number(/([+−-]\d+) к попаданию/.exec(row.russian)[1].replace("−", "-")), parsed.toHit, "The displayed attack bonus agrees with the independent engine parser");
}
const titles = new Map(review.entries.map(row => [row.ability, row.russianName]));
assert.equal(titles.size, 49);
assert.equal(review.entries.filter(row => row.sourceCaveat).length, 3);
const byRule = Object.fromEntries([...new Set(review.entries.map(row => row.parameters.rule))].map(rule => [rule, review.entries.filter(row => row.parameters.rule === rule).length]));
assert.deepEqual(byRule, review.counts.byRule);
assert.equal(Object.keys(byRule).length, 12);
const from = (slug, ability) => review.entries.find(row => row.slug === slug && row.ability === ability).russian;
const rule = (slug, ability) => review.entries.find(row => row.slug === slug && row.ability === ability).parameters;
assert.match(from("arx-tob1-2023", "Spear"), /досягаемость 5 фт.*20\/60 фт.*12 \(2d6 \+ 5\).*14 \(2d8 \+ 5\).*двумя руками для рукопашной атаки/);
assert.equal(rule("arx-tob1-2023", "Spear").meleeOnly, true);
assert.match(from("azer_bf", "Warhammer"), /7 \(1d8\+3\).*8 \(1d10\+3\).*двумя руками.*3 \(1d6\) урона огнём/);
assert.match(from("darakhul-captain", "Longsword"), /8 \(1d8 \+ 4\).*9 \(1d10 \+ 4\).*7 \(2d6\) урона некротической энергией/);
assert.match(from("elder-vampire-a5e", "Grab (Vampire Form Only)"), /схваченной \(Сл высвобождения 17\).*опутанной, пока схвачена/);
assert.doesNotMatch(from("berstuc", "Slam"), /опутан/);
assert.match(from("cave-ogre-a5e", "Greatclub"), /Среднего или меньшего размера.*Силы Сл 14.*провале падает ничком/);
assert.equal(rule("cave-ogre-a5e", "Greatclub").maximumSize, "Medium");
assert.match(from("clockworkbeetle-tob1-2023", "Bite"), /6 \(1d6 \+ 3\) колющего.*Телосложения Сл 10.*5 \(2d4\) урона ядом.*половину.*при успехе/);
assert.doesNotMatch(from("clockworkbeetle-tob1-2023", "Bite"), /становится отравленной/);
assert.match(from("dust-goblin-chieftain", "Light Crossbow"), /Телосложения Сл 13.*отравленной на 1 минуту.*В конце каждого своего хода.*при успехе/);
for (const row of review.entries.filter(row => row.parameters.rule === "blood-required-poisoned-next-turn")) {
  assert.match(row.russian, /существо, у которого есть кровь.*Телосложения.*отравленной до конца своего следующего хода/);
}
for (const row of review.entries.filter(row => row.parameters.rule === "speed-reduction-unit-unspecified")) {
  assert.equal(row.parameters.sourceUnitSpecified, false);
  assert.match(row.russian, /скорость цели уменьшается на 10 до конца её следующего хода/);
  assert.doesNotMatch(row.russian, /на 10 футов/);
}
for (const row of review.entries.filter(row => row.parameters.rule === "hit-point-maximum-drain-save")) {
  assert.match(row.russian, /Телосложения.*максимум её хитов уменьшается на количество полученного урона.*продолжительный отдых.*максимум её хитов до 0, цель умирает/);
  assert.doesNotMatch(row.russian, /временн.*хит|восстанавливает.*хит/);
}
for (const row of review.entries.filter(row => row.parameters.rule === "unconditional-push")) {
  assert.equal(row.parameters.optional, false);
  assert.doesNotMatch(row.russian, /может оттолкнуть|спасбросок/);
}
assert.match(from("greed-swarm", "Coin Barrage"), /7 \(2d6\).*3 \(1d6\).*не больше половины хитов/);
assert.equal(titles.get("Bill Hook"), "Боевой секач");
assert.equal(titles.get("Assegai"), "Ассегай");
assert.match(titles.get("Longsword (Humanoid or Hybrid Form Only)"), /гуманоида или гибридном/);
let liveFields = 0;
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), "f5538c67290b5b63dba2ace3d3de4b9f7776446aa917228785cd471c541c756c", "Only the pinned public fixture is permitted");
  const { getEntryDetail } = await import("../src/lib/content/index.ts");
  const cached = new Map();
  for (const row of review.entries) {
    let block = cached.get(row.slug);
    if (!block) {
      const entry = getEntryDetail("monsters", row.slug);
      assert.equal(entry.name, row.name);
      assert.equal(entry.document, row.sourceTitle);
      const data = entry.data;
      block = printedBlockOf(data, data.actions ?? [], data.special_abilities ?? [], data.bonus_actions ?? []);
      assert.ok(block);
      block.source = { name: entry.name, document: entry.document };
      cached.set(row.slug, block);
    }
    const [, field, index] = /^printed\.(\w+)\[(\d+)\]$/.exec(row.field);
    assert.equal(block[field][index].name, row.ability);
    assert.equal(block[field][index].desc, row.english);
    assert.equal(printedBlockDisplay(block, "ru")[field][index].desc, row.russian);
    liveFields++;
  }
}
console.log(`Conditional source-qualified attacks: 127 complete fields, 120 creatures, 12 complete Hit-clause families, 49 source-qualified titles, 6 publications; ru projection, other-locale identity, numeric/dice/type integrity and author negatives passed. Actual pinned public fields checked: ${liveFields}.`);
