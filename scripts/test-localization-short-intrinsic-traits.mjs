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
const review = read("docs/localization/upgrades/v0.44.1/short-intrinsic-traits-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 271);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 32);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 257);
assert.equal(new Set(review.entries.map(row => row.document)).size, 7);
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
const selected = index => review.entries.find(row => row.selectionIndex === index);
const family = name => review.entries.filter(row => row.ability === name);
assert.equal(selected(11), undefined, "Unexplained trailing source token is not silently discarded");
for (const row of family("Giant Attributes")) {
 assert.equal(row.document, "blackflag");
 assert.match(row.russian, /устойчивость к состоянию «Ошеломлённый»/);
 assert.equal(row.russian.includes("уязвимость к состоянию «Сбитый с ног»"), row.english.includes("prone"));
 assert.doesNotMatch(row.russian, /сопротивление урону|иммунитет/);
}
for (const row of [...family("Heightened Hearing"), ...family("Heightened Sight")]) {
 const score = /Perception is (\d+)/.exec(row.english)[1];
 assert.ok(row.russian.includes(`равно ${score}`));
 assert.doesNotMatch(row.russian, /преимущество|пассивн|Мудрость/);
}
assert.match(selected(260).russian, /Скрытности.*равно 18/);
assert.doesNotMatch(selected(260).russian, /преимуществ/);
for (const row of family("Heated Body")) {
 assert.match(row.russian, /касается.*или попадает.*рукопашной атакой/);
 assert.match(row.russian, /в пределах 5 футов.*урона огнём/);
 assert.deepEqual(row.russian.match(/\d+d\d+/g), row.english.match(/\d+d\d+/g));
}
for (const row of family("Slippery")) {
 assert.match(row.russian, /с преимуществом/);
 assert.match(row.russian, /спасброски/);
 assert.match(row.russian, /проверки характеристик/);
 assert.match(row.russian, /выбраться из захвата/);
 assert.doesNotMatch(row.russian, /избежать|Опутан/);
}
for (const row of family("Sunlight Weakness")) assert.match(row.russian, /с помехой броски атаки, проверки характеристик и спасброски/);
for (const row of family("Sunlight Hypersensitivity")) {
 assert.doesNotMatch(row.russian, /спасброск/);
 if (row.selectionIndex === 36) { assert.match(row.russian, /каждую минуту/); assert.doesNotMatch(row.russian, /ход/); }
 else assert.match(row.russian, /начинает свой ход/);
 assert.equal(/вне клетки/.test(row.russian), row.selectionIndex === 93);
 assert.equal(/с помехой/.test(row.russian), row.selectionIndex !== 93);
}
assert.match(selected(86).russian, /окровавлено.*3 легендарных действия вместо 1/);
assert.doesNotMatch(selected(86).russian, /преимуществ/);
for (const row of family("Blood Frenzy").filter(row => row.selectionIndex !== 86)) {
 assert.equal(/рукопашных/.test(row.russian), /melee/.test(row.english));
 assert.match(row.russian, /меньше хитов, чем их максимум/);
}
for (const row of family("Limited Amphibiousness")) {
 assert.match(row.russian, /дышать воздухом и водой/);
 assert.match(row.russian, /погружаться в воду.*чтобы не задохнуться/);
 const hours = /every (six|\d+)/.exec(row.english)[1];
 assert.ok(row.russian.includes(hours === "six" ? "шесть часов" : `${hours} час`));
}
for (const row of family("Tunneler")) {
 assert.equal(/половиной/.test(row.russian), /half/.test(row.english));
 assert.equal(/диаметром/.test(row.russian), /diameter/.test(row.english));
 if (/wide/.test(row.english)) assert.match(row.russian, /шириной.*высотой/);
 assert.equal(/кораллы/.test(row.russian), /coral/.test(row.english));
 assert.equal(/вечную мерзлоту/.test(row.russian), /permafrost/.test(row.english));
}
for (const row of [...family("Keen Senses"), ...family("Keen Sight and Smell")]) {
 assert.equal(/Мудрости/.test(row.russian), /\b(?:Wis|Wisdom)\b/.test(row.english));
 for (const [en,ru] of [["sight","зрение"],["hearing","слух"],["smell","нюх"]]) assert.equal(row.russian.includes(ru), row.english.includes(en));
}
for (const row of family("Sense Magic")) {
 const distance = /within (\d+)/.exec(row.english)[1];
 assert.ok(row.russian.includes(`${distance} футов`));
 if (row.selectionIndex === 45) { assert.match(row.russian, /точно определить.*видит.*слабую ауру/); assert.doesNotMatch(row.russian, /Обнаружение магии/); }
 else assert.match(row.russian, /Обнаружение магии.*сама не является магической/);
}
assert.match(selected(147).russian, /общее направление.*1 мили/);
assert.match(selected(37).russian, /попадает копытами/);
assert.match(selected(38).russian, /попадает любым оружием/);
assert.doesNotMatch(selected(87).russian, /считаются магическими/);
assert.match(selected(87).russian, /сущностью убитых врагов/);
assert.doesNotMatch(selected(257).russian, /магическими|учтено/);
assert.match(selected(257).russian, /попадает по существу рукопашной атакой/);
assert.match(selected(95).russian, /пока.*в облике орла/);
assert.match(selected(168).russian, /посеребрёнными/);
assert.match(selected(30).russian, /\(\+1\)/);
assert.match(selected(152).russian, /14 \(4d6\)/);
assert.match(selected(193).russian, /Ударом/);
assert.match(selected(207).russian, /боданием/);
assert.match(selected(254).russian, /^Как у \*\*вампира\*\*\.$/);
console.log(`Short intrinsic traits:271 complete fields/257creatures/32families/sevenpublications; fixed BFRD scores and condition resilience, A5E bloodied/auras, sunlight timings, grapple escape, sense lists, weapon scopes, tunnels and all canonical/custom/locale boundaries passed. Actual fields:${liveFields}.`);
