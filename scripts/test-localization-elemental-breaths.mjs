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
const review = read("docs/localization/upgrades/v0.44.1/elemental-breaths-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 78);
for (const [name, count] of [["Fire Breath (Recharge 5-6)", 37], ["Cold Breath (Recharge 5-6)", 11], ["Lightning Breath (Recharge 5-6)", 16], ["Acid Breath (Recharge 5-6)", 14]]) assert.equal(review.entries.filter(row => row.ability === name).length, count);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 78);
assert.equal(new Set(review.entries.map(row => row.document)).size, 6);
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
const action = slug => review.entries.find(row => row.slug === slug);
for (const row of review.entries) {
  const p = row.parameters;
  assert.deepEqual(p.recharge, [5, 6]);
  if (p.saveAbility === "constitution") assert.match(row.russian, /спасбросок Телосложения/);
  if (p.saveAbility === "dexterity") assert.match(row.russian, /спасбросок Ловкости/);
  if (p.shape === "line") {
    assert.match(row.russian, /линией/);
    assert.ok(row.russian.includes(`${p.widthFeet} футов`));
  }
}
assert.equal(action("young_black_dragon_bf").parameters.rangeFeet, 3);
assert.match(action("young_black_dragon_bf").russian, /длиной 3 футов и шириной 5 футов/);
assert.ok(action("young_black_dragon_bf").sourceCaveat);
assert.equal(action("drakon").parameters.saveAbility, "constitution");
assert.equal(action("winter_wolf_bf").parameters.saveAbility, "dexterity");
assert.deepEqual(action("adult-black-dragon-lich-a5e").parameters.damage.map(x => x.type), ["acid", "necrotic"]);
assert.match(action("adult-black-dragon-lich-a5e").russian, /кислоту или некротическую энергию.*31 \(7d8\) урона кислотой и 31 \(7d8\) урона некротической энергией/s);
assert.ok(action("adult-black-dragon-lich-a5e").sourceCaveat);
assert.match(action("great-wyrm-blue-dragon-a5e").russian, /не может совершать реакции до конца своего следующего хода/);
assert.doesNotMatch(action("great-wyrm-blue-dragon-a5e").russian, /ошеломлён|недееспособ/);
assert.match(action("great-wyrm-white-dragon-a5e").russian, /скорость уменьшается до 0 до конца его следующего хода/);
assert.equal(action("pyrohydra-a5e").parameters.minHeads, 4);
assert.equal(action("pyrohydra-a5e").parameters.shape, "radius");
assert.match(action("pyrohydra-a5e").russian, /как минимум 4 головы.*в пределах 30 футов/s);
for (const slug of ["great-wyrm-red-dragon-a5e", "young-red-dragon-zombie-a5e"]) {
 assert.match(action(slug).russian, /периодического урона.*испугано драконом.*Любое существо может действием/s);
 assert.doesNotMatch(action(slug).russian, /в начале каждого|в конце каждого|проверку/);
}
assert.match(action("adult-flame-dragon").russian, /ближайшее живое существо.*предмет меньше себя.*существо повторяет спасбросок/s);
assert.doesNotMatch(action("adult-flame-dragon").russian, /кроме дракона|может повторять/);
assert.match(action("adultflamedragon-tob1-2023").russian, /ближайшее существо, кроме дракона.*случайном направлении.*может повторять спасбросок Мудрости/s);
assert.match(action("eala-tob1-2023").russian, /плавит мягкие металлы.*золото и свинец.*никто не носит и не несёт/);
assert.match(action("scorch_drake_bf").russian, /30-футовым конусом.*3 \(1d6\).*в начале каждого своего хода.*предметы в линии/s);
assert.ok(action("scorch_drake_bf").sourceCaveat);
assert.equal(action("zmey").parameters.maxCones, 3);
assert.equal(action("zmey").parameters.overlapDamageAdds, true);
assert.match(action("zmey").russian, /до трёх 60-футовых.*урон складывается.*лишь один спасбросок/s);
assert.doesNotMatch(action("zmey").russian, /спасбросок с помехой/);
assert.equal(action("zmey-tob1-2023").parameters.overlapDamageAdds, false);
assert.match(action("zmey-tob1-2023").russian, /30-футовый.*один спасбросок с помехой против только одного/s);
assert.match(action("ursa-polaris").russian, /18 \(4d8\) урона холодом и 14 \(4d6\) колющего урона/);
console.log(`Elemental breaths:78 full fields, six source publications; shapes, save abilities, combined damage, riders, old/new rampage and overlapping cones, canonical boundaries and three exact source caveats passed. Actual source fields: ${liveFields}.`);
