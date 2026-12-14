import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { parseAttack } = await import("../src/lib/bestiary/attack-parse.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const review = read("docs/localization/upgrades/v0.44.1/approved-attack-multiattacks-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
const qorgethReview = read("docs/localization/upgrades/v0.44.1/qorgeth-bite-integrity-review.json");
const sourceRepairs = read("src/lib/i18n/printed-source-repairs-ru.json");
const { assertQorgethBiteIntegrity } = await import("./lib/localization-qorgeth-bite-integrity.mjs");
assertQorgethBiteIntegrity(qorgethReview, sourceRepairs, registry);
const ownAttackProof = read("docs/localization/upgrades/v0.45.0/own-attack-reference-consistency-review.json");
const ownAttackReviews = new Map(ownAttackProof.reviews.map(row => [row.file, read(row.file)]));
const { assertOwnAttackReferences } = await import("./lib/localization-own-attack-references.mjs");
assertOwnAttackReferences(ownAttackProof, registry, ownAttackReviews);
let ownReferenceNegativeCases = 0;
for (const mutate of [x => x.entries.pop(), x => x.promoted.pop(), x => x.entries[0].sourceName = "My creature", x => x.entries[0].russian += " My text", x => x.entries[0].english += " Another rule", x => x.promoted[0].russianName = "My attack", x => x.promoted[0].partIndex = 99, x => x.previousRegistrySha256 = "changed", x => x.reviews[0].previousReviewSha256 = "changed"]) {
  const changed = structuredClone(ownAttackProof); mutate(changed);
  assert.throws(() => assertOwnAttackReferences(changed, registry, ownAttackReviews)); ownReferenceNegativeCases++;
}
assert.equal(ownReferenceNegativeCases, 9);

assert.equal(review.entries.length, 39);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 39);
assert.equal(new Set(review.entries.map(row => row.document)).size, 6);
assert.equal(review.entries.filter(row => row.total).length, 5);
assert.equal(review.entries.flatMap(row => row.parts).filter(part => part.reference).length, 68);
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
const englishNumbers = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, a: 1 };
const russianNumbers = { одну: 1, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10, одиннадцать: 11, двенадцать: 12, тринадцать: 13, четырнадцать: 14, пятнадцать: 15, шестнадцать: 16, семнадцать: 17, восемнадцать: 18, девятнадцать: 19, двадцать: 20 };
let liveFields = 0, liveReferences = 0, recoveredReferences = 0;
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.equal(row.russianName, "Мультиатака");
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.doesNotMatch(row.russian, /[A-Za-z]{3,}/);
  if (row.sourceActor) assert.ok(row.english.startsWith(row.sourceActor));
  let sourceCounts = row.sourceActor ? row.english.slice(row.sourceActor.length) : row.english, displayedCounts = row.russian;
  const record = registry[row.registryKey];
  assert.ok(record, `${row.slug}: exact source owner has a reviewed full translation`);
  assert.equal(record.sourceName, row.name);
  assert.equal(record.sourceDocument, row.sourceTitle);
  assert.deepEqual(record.abilities[`Multiattack\0${row.english}`], { name: row.russianName, desc: row.russian });
  for (const part of row.parts) {
    assert.equal(part.count, englishNumbers[part.sourceNumber.toLowerCase()] ?? Number(part.sourceNumber));
    if (part.reference) {
      const ref = part.reference;
      assert.equal(hash(ref.english), ref.sourceSha256);
      // Retain every original donor witness even when a complete own-source
      // definition supersedes its formerly inferred short title.
      if (ref.titleWitness) {
        const witness = ref.titleWitness;
        assert.equal(witness.ability, ref.ability);
        assert.equal(hash(witness.english), witness.sourceSha256);
        assert.ok(parseAttack({ name: witness.ability, desc: witness.english }));
        assert.equal(registry[witness.registryKey].abilities[`${witness.ability}\0${witness.english}`].name, ref.priorInferredRussianName ?? ref.russianName);
      }
      if (ref.approval === "same-owner-full-definition") {
        assert.equal(record.abilities[`${ref.ability}\0${ref.english}`].name, ref.russianName);
      } else {
        assert.equal(ref.approval, "same-owner-exact-action-with-approved-title");
        assert.ok(!["Claw", "Gore"].includes(ref.ability), "Ambiguous anatomy is never inferred");
        const witness = ref.titleWitness;
        assert.equal(witness.ability, ref.ability);
        assert.doesNotMatch(witness.ability, /[()]/);
        assert.doesNotMatch(ref.russianName, /[()]|только|лишь/i, "No donor-only form or use restriction is imported into a short title");
        const approvedNames = new Set(Object.values(registry).flatMap(owner => Object.entries(owner.abilities).filter(([key]) => key.startsWith(`${ref.ability}\0`)).map(([, value]) => value.name)));
        assert.deepEqual([...approvedNames], [ref.russianName], "Every inferred short title is globally unambiguous in the approved complete fields");
        assert.equal(hash(witness.english), witness.sourceSha256);
        assert.ok(parseAttack({ name: witness.ability, desc: witness.english }), "An attack title must be witnessed by a complete published attack, not a same-named reaction or trait");
        assert.equal(registry[witness.registryKey].abilities[`${witness.ability}\0${witness.english}`].name, ref.russianName);
        assert.ok(parseAttack({ name: ref.ability, desc: ref.english }), "The exact referenced source is a parsed attack");
        if(record.abilities[`${ref.ability}\0${ref.english}`]) assert.equal(record.abilities[`${ref.ability}\0${ref.english}`].name,ref.russianName);
      }
      assert.ok(row.english.includes(part.sourceLabel));
      assert.ok(row.russian.includes(`«${ref.russianName}»`));
      sourceCounts = sourceCounts.replaceAll(part.sourceLabel, "");
      displayedCounts = displayedCounts.replaceAll(`«${ref.russianName}»`, "");
    }
  }
  const before = (sourceCounts.match(/\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|a|\d+)\b/gi) ?? []).map(token => englishNumbers[token.toLowerCase()] ?? Number(token));
  const after = (displayedCounts.match(/(?<!\p{L})(?:одну|две|три|четыре|пять|шесть|семь|восемь|девять|десять|одиннадцать|двенадцать|тринадцать|четырнадцать|пятнадцать|шестнадцать|семнадцать|восемнадцать|девятнадцать|двадцать|\d+)(?!\p{L})/gu) ?? []).map(token => russianNumbers[token] ?? Number(token));
  assert.deepEqual(after, before, `${row.slug}: textual attack counts and their order remain exact`);
  assert.deepEqual(before, [...(row.total ? [row.total.count] : []), ...row.parts.map(part => part.count)]);
  if (row.total) for (const choice of row.choices) assert.equal(row.total.count, choice.reduce((sum, part) => sum + part.count, 0), "Each complete alternative preserves its declared total");
  assert.deepEqual(row.choices.flat(), row.parts);
  assert.equal((row.english.match(/\bor\b/gi) ?? []).length, (row.russian.match(/(?<!\p{L})или(?!\p{L})/gu) ?? []).length, "Alternative conjunctions stay in the same complete statement");
  for (const [source, russian] of [["melee", /рукопашн\p{L}*/gu], ["ranged", /дальнобойн\p{L}*/gu], ["weapon", /оружием/gu], ["spell", /заклинанием/gu]]) {
    assert.equal((displayedCounts.match(russian) ?? []).length, [...row.parts, ...(row.total ? [row.total] : [])].filter(part => part.kind?.includes(source)).length, `${row.slug}: the kind of attack is preserved`);
  }
  const original = { name: "Multiattack", desc: row.english, engine: { kind: "source-rule", count: 3 } };
  const block = { source: { name: row.name, document: row.sourceTitle }, traits: [], actions: [original], reactions: [], legendary: [] };
  const frozen = JSON.stringify(block), shown = printedBlockDisplay(block, "ru");
  assert.equal(shown.actions[0].name, row.russianName);
  assert.equal(shown.actions[0].desc, row.russian);
  assert.equal(shown.actions[0].engine, original.engine);
  assert.equal(JSON.stringify(block), frozen);
  for (const locale of ["en", "fr", "es", "de", "zh"]) assert.equal(printedBlockDisplay(block, locale), block);
  const edited = { ...block, actions: [{ ...original, desc: `${original.desc} If a creature is wounded, it makes another attack.` }] };
  assert.equal(printedBlockDisplay(edited, "ru").actions[0], edited.actions[0], "No partial translation or removal of an added condition");
  const own = { ...block, source: { name: row.name, document: "My own book", rulebook: row.registryKey } };
  assert.equal(printedBlockDisplay(own, "ru"), own);
  if (getEntryDetail) {
    const entry = getEntryDetail("monsters", row.slug);
    assert.equal(entry.name, row.name);
    assert.equal(entry.document, row.sourceTitle);
    const actual = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    actual.source = { name: entry.name, document: entry.document };
    const index = Number(/^printed\.actions\[(\d+)\]$/.exec(row.field)[1]);
    assert.equal(actual.actions[index].name, "Multiattack");
    assert.equal(actual.actions[index].desc, row.english);
    const displayed = printedBlockDisplay(actual, "ru");
    assert.equal(displayed.actions[index].desc, row.russian);
    for (const { reference } of row.parts) if (reference) {
      const action = actual.actions.findIndex(value => value.name === reference.ability && value.desc === reference.english);
      assert.ok(action >= 0);
      if (registry[row.registryKey].abilities[`${reference.ability}\0${reference.english}`]) assert.equal(displayed.actions[action].name, reference.russianName);
      else {
        const repairs = qorgethReview.repairs.filter(repair => repair.sourceName === row.name && repair.sourceDocument === row.sourceTitle && repair.section === "actions" && repair.fragments.some(fragment => fragment.name === reference.ability && fragment.desc === reference.english));
        if (repairs.length) {
          assert.equal(repairs.length, 1); assert.equal(row.slug, "qorgeth-tob1-2023");
          assert.equal(displayed.actions[action].name, reference.russianName);
          assert.equal(displayed.actions[action].desc, repairs[0].translation.desc);
          assert.equal(displayed.actions[action].engine, actual.actions[action].engine);
          recoveredReferences++;
        } else assert.strictEqual(displayed.actions[action], actual.actions[action], "A title reference alone cannot fabricate a separate action body");
      }
      liveReferences++;
    }
    liveFields++;
  }
}
assert.equal(recoveredReferences, getEntryDetail ? 1 : 0);
assert.equal(review.entries.flatMap(row=>row.parts).filter(part=>part.reference?.titleWitness).length,45);
console.log(`Approved-attack Multiattack:39complete fields/39creatures/6publications,5explicit totals,8alternative lists,68same-owner exact action references including45independently approved short-title witnesses. Actual fields:${liveFields};actual references:${liveReferences}.`);
