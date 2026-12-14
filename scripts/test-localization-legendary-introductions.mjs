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
const review = read("docs/localization/upgrades/v0.45.0/legendary-introductions-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 157);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 157);
assert.equal(new Set(review.entries.map(row => row.document)).size, 6);
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
let liveFields = 0;
for (const row of review.entries) {
  assert.equal(row.field, "printed.legendaryDesc");
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.doesNotMatch(row.russian, /[A-Za-z]{3,}/);
  const owner = registry[row.registryKey];
  assert.equal(owner.sourceName, row.name);
  assert.equal(owner.sourceDocument, row.sourceTitle);
  assert.equal(owner.legendary[row.english], row.russian);
  const action = { name: "My private action", desc: "My private rule", engine: { kind: "canonical", count: 3 } };
  const block = { source: { name: row.name, document: row.sourceTitle }, traits: [], actions: [], reactions: [], legendary: [action], legendaryDesc: row.english };
  const frozen = JSON.stringify(block);
  const shown = printedBlockDisplay(block, "ru");
  assert.equal(shown.legendaryDesc, row.russian);
  assert.strictEqual(shown.legendary[0], action);
  assert.equal(JSON.stringify(block), frozen);
  for (const locale of ["en", "fr", "es", "de", "zh"]) assert.strictEqual(printedBlockDisplay(block, locale), block);
  for (const changed of [
    { ...block, legendaryDesc: row.english + " My own rule." },
    { ...block, source: { name: row.name, document: "My own book" } },
    { ...block, source: undefined },
  ]) assert.equal(printedBlockDisplay(changed, "ru").legendaryDesc, changed.legendaryDesc);
  const p = row.parameters;
  if (p.rule === "complete-legendary-introduction") {
    assert.match(row.russian, /в конце хода другого существа/);
    assert.equal(row.russian.includes("только в конце хода другого существа"), p.onlyEndOtherTurn);
    assert.equal(row.russian.includes("на каждую голову"), p.perHead);
    assert.equal(row.russian.includes("За раз можно использовать только один вариант"), p.oneAtATime);
    assert.equal(row.russian.includes("в начале своего хода"), p.regainAtOwnTurnStart);
    assert.equal(row.russian.includes("в начале каждого хода"), p.regainAtEveryTurnStart === true);
    assert.equal(row.russian.includes("из приведённых ниже вариантов"), p.optionsBelow);
    const count = p.sourceCount === "one" ? "одно" : String(p.count);
    assert.ok(row.russian.includes(`совершить ${count} легендарн`));
    assert.doesNotMatch(row.russian, /недееспособ|бонусное действие|ячейк|сложност/i);
  } else {
    assert.equal(row.slug, "vampire-warlock-variant");
    assert.equal(row.russian, "Туманный шаг. Существо использует «Туманный шаг».");
    assert.doesNotMatch(row.russian, /легендарн|ячейк|восстанавл/);
  }
  if (getEntryDetail) {
    const entry = getEntryDetail("monsters", row.slug), before = JSON.stringify(entry);
    assert.equal(entry.documentSlug, row.document);
    const actual = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    assert.ok(actual.legendary.length);
    assert.equal(actual.legendaryDesc, row.english);
    actual.source = { name: entry.name, document: entry.document };
    assert.equal(printedBlockDisplay(actual, "ru").legendaryDesc, row.russian);
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
}
const moth = review.entries.find(row => row.slug === "derendian-moth-abomination");
assert.match(moth.russian, /в начале каждого хода/);
assert.doesNotMatch(moth.russian, /своего/);
assert.equal(review.entries.filter(row => row.parameters.perHead).length, 1);
console.log(`Legendary introductions:157 complete source-qualified paragraphs,6 publications,per-head scaling,1/2/3 actions,own/every-turn timing,custom prose and five foreign locales unchanged. Actual fields:${liveFields}.`);
