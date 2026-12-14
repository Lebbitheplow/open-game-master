// A cross-section check of mechanical vocabulary, alongside the separate
// manual name, resource, spell and feat review records. No services needed.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import {hasOpportunityAttackCalque} from "./lib/localization-opportunity-attack-terminology.mjs";

const root = path.resolve(import.meta.dirname, "..");
const read = file => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
const rules = read("docs/localization/terminology-scan-rules.json");
const display = read("src/lib/i18n/ru-display.json");
const catalog = read("src/lib/i18n/ru.json");
const englishBook = read("src/lib/rulebook/srd-5.1.json");
const russianBook = read("src/lib/rulebook/srd-5.1-ru.json");
const pairs = Object.entries(display).map(([key, russian]) => ({ scope: "display", key, english: key, russian }));
for (const [key, russian] of Object.entries(catalog.messages)) pairs.push({ scope: "messages", key, english: key, russian });
for (const [english, entries] of Object.entries(catalog.contexts)) {
  for (const [context, russian] of Object.entries(entries)) pairs.push({ scope: "contexts", key: `${context}:${english}`, english, russian });
}
for (const [key, forms] of Object.entries(catalog.plurals)) {
  Object.entries(forms).forEach(([form, russian]) => pairs.push({ scope: "plurals", key: `${key}:${form}`, english: key, russian }));
}
// Whole source-qualified printed traits use the same terminology contract
// as interface and book prose. They are display data, outside ru-display.
const checkedPrinted = new Set();
for (const [file, scope] of [["complete-trait-projection-review", "printed-v0441"], ["reused-published-ability-bindings", "printed-reused-v0441"], ["additional-creature-traits-review", "printed-additional-v0441"], ["multiattack-projection-review", "printed-multiattack-v0441"], ["supplemental-published-traits-review", "printed-supplemental-v0441"], ["innate-spellcasting-review", "printed-innate-v0441"], ["senses-movement-swarm-review", "printed-senses-v0441"], ["qualified-innate-spellcasting-review", "printed-qualified-innate-v0441"], ["published-spellcasting-review", "printed-spellcasting-v0441"], ["legendary-resistance-review", "printed-legendary-v0441"], ["regeneration-review", "printed-regeneration-v0441"], ["pack-tactics-variants-review", "printed-pack-tactics-v0441"], ["senses-motion-light-review", "printed-motion-light-v0441"], ["evasion-escape-review", "printed-evasion-escape-v0441"], ["senses-intrinsic-review", "printed-senses-intrinsic-v0441"], ["complete-attack-additions-review", "printed-attacks-additional-v0441"], ["conditional-attack-review", "printed-attacks-conditional-v0441"], ["multiattack-additions-review", "printed-multiattack-additional-v0441"], ["frightful-wings-review", "printed-frightful-wings-v0441"]]) {
  for (const row of read(`docs/localization/upgrades/v0.44.1/${file}.json`).entries) {
    const key = `${row.registryKey}:${row.ability}:${row.sourceSha256}`;
    pairs.push({ scope, key, english: row.english, russian: row.russian });
    checkedPrinted.add(key);
  }
}
// Every new binding is audited automatically. A manually maintained list
// of review files must not leave later full creature translations unchecked.
// Historical scopes remain stable for their exact reviewed exceptions.
let printedBindings = 0, legendaryIntroductions = 0;
for (const [registryKey, owner] of Object.entries(read("src/lib/i18n/printed-abilities-ru.json"))) {
  for (const [binding, translated] of Object.entries(owner.abilities)) {
    const separator = binding.indexOf("\0");
    assert.ok(separator > 0, `${registryKey}: a complete printed source binding`);
    printedBindings++;
    const ability = binding.slice(0, separator), english = binding.slice(separator + 1);
    const sourceHash = createHash("sha256").update(english).digest("hex");
    const key = `${registryKey}:${ability}:${sourceHash}`;
    if (!checkedPrinted.has(key)) pairs.push({ scope: "printed-registry", key, english, russian: translated.desc });
  }
}
// Legendary introductions are separate published paragraphs, not named actions.
for (const [registryKey, owner] of Object.entries(read("src/lib/i18n/printed-abilities-ru.json"))) {
  for (const [english, russian] of Object.entries(owner.legendary)) {
    legendaryIntroductions++;
    const sourceHash = createHash("sha256").update(english).digest("hex");
    pairs.push({ scope: "printed-legendary-introduction", key: `${registryKey}:${sourceHash}`, english, russian });
  }
}
let creatureDescriptions = 0;
const sourceRepairs = read("docs/localization/upgrades/v0.45.0/printed-source-repairs-review.json").entries;
for (const row of sourceRepairs) pairs.push({ scope: "printed-source-repair", key: row.id, english: row.english, russian: row.russian });
for (const row of read("docs/localization/upgrades/v0.45.0/printed-source-sidebars-review.json").entries) pairs.push({scope:"printed-source-sidebar",key:row.id,english:row.english,russian:row.russian});
for (const row of read("docs/localization/upgrades/v0.45.0/printed-source-tables-review.json").entries) pairs.push({scope:"printed-source-table",key:row.id,english:row.english,russian:row.russian});
for (const [key, row] of Object.entries(read("src/lib/i18n/published-creature-descriptions-ru.json"))) {
  creatureDescriptions++;
  pairs.push({ scope: "published-creature-description", key, english: row.english, russian: row.russian });
}
for (const row of read("docs/localization/upgrades/v0.44.1/feat-benefits-review.json").entries) {
  pairs.push({ scope: "feat-benefits-v0441", key: `${row.document}:${row.slug}:${row.sourceSha256}`, english: row.english, russian: row.russian });
}
for(const row of read("docs/localization/upgrades/v0.45.1/cave-troll-source-table-review.json").entries)pairs.push({scope:"printed-source-table",key:row.id,english:row.english,russian:row.russian});
let pairedBookParagraphs = 0;
for (const [index, english] of englishBook.pages.entries()) {
  if (index === 932) continue; // Verbatim English license, checked separately.
  const russian = russianBook.pages[index];
  const before = english.md.split(/\n\s*\n/), after = russian.md.split(/\n\s*\n/);
  if (before.length === after.length) {
    before.forEach((text, paragraph) => pairs.push({ scope: "book", key: `${english.id}:${paragraph}`, english: text, russian: after[paragraph] }));
    pairedBookParagraphs += before.length;
  } else {
    pairs.push({ scope: "book", key: english.id, english: english.md, russian: russian.md });
  }
}
const counts = {}, failures = [], exceptionsSeen = new Set();
for (const pair of pairs) {
  for (const rule of rules.patterns) {
    // Capitalised skill names are mechanical labels; ordinary "perception"
    // can describe senses or an illusion without naming a skill check.
    const sourceFlags = rule.caseSensitive ? "" : "i";
    if (!new RegExp(rule.english, sourceFlags).test(pair.english)) continue;
    counts[rule.term] = (counts[rule.term] ?? 0) + 1;
    // These grammatical variants were inspected in context during review.
    if (rule.term === "incapacitated" && /(?:not|isn't|aren't|isn’t|aren’t)\s+incapacitated/i.test(pair.english) && /дееспособ/i.test(pair.russian)) continue;
    // A proper ability name is not an assertion of mechanical advantage.
    if (rule.term === "advantage" && pair.english.includes("Martial Advantage") && !/\badvantage\b/i.test(pair.english.replaceAll("Martial Advantage", ""))) continue;
    // Charmed Curiosity is a published reroll feature, not the charmed
    // condition. Other occurrences in the same definition remain checked.
    if (rule.term === "charmed" && pair.english.includes("Charmed Curiosity") && !new RegExp(rule.english, sourceFlags).test(pair.english.replaceAll("Charmed Curiosity", ""))) continue;
    // The established spell title is «Слово силы: оглушение»; its condition
    // remains «ошеломлён». Spell titles have their own reference audit.
    if (rule.term === "stunned" && /power word stun/i.test(pair.english) && !new RegExp(rule.english, "i").test(pair.english.replace(/power word stun/gi, ""))) continue;
    if (rule.term === "opportunity attack" && hasOpportunityAttackCalque(pair.english,pair.russian)) {
      failures.push({scope:pair.scope,key:pair.key,term:rule.term,reason:"Unapproved literal calque; glossary requires Провоцированная атака"});
      continue;
    }
    if (new RegExp(rule.russian, "i").test(pair.russian)) continue;
    const exception = rules.reviewedExceptions.find(entry => entry.scope === pair.scope && entry.key === pair.key && entry.kind === rule.term);
    if (exception) {
      assert.equal(pair.english, exception.english, `${pair.key}: reviewed source unchanged`);
      assert.equal(pair.russian, exception.russian, `${pair.key}: reviewed translation unchanged`);
      assert.ok(exception.reason);
      exceptionsSeen.add(exception);
    } else failures.push({ scope: pair.scope, key: pair.key, term: rule.term });
  }
}
assert.equal(exceptionsSeen.size, rules.reviewedExceptions.length, "No stale exception approvals");
assert.deepEqual(failures, [], "Unreviewed mechanical terminology mismatch");

// Manual prose approvals are pinned to the exact bundled English text.
const reviewedDescriptions = {};
for (const [table, source] of [["spells", "authored-spells"], ["feats", "authored-feats"], ["options", "options"]]) {
  const original = read(`src/lib/srd/${source}.json`)[table];
  const review = read(`docs/localization/${table}-description-review.json`);
  assert.equal(review.checkedDescriptions.length, original.length, `${table}: every bundled description reviewed`);
  for (const checked of review.checkedDescriptions) {
    const row = original[checked.index];
    assert.equal(checked.name, row.name ?? row.n);
    assert.equal(checked.english, row.desc ?? row.d);
    assert.equal(display[checked.english], checked.russian, `${checked.name}: approved Russian description`);
  }
  reviewedDescriptions[table] = review.checkedDescriptions.length;
}
const scaling = read("docs/localization/spell-scaling-and-prerequisites-review.json");
for (const checked of [...scaling.checkedHigherLevelStrings, ...scaling.checkedRequirements]) {
  assert.equal(display[checked.english], checked.russian, "Approved slot scaling/prerequisite");
}
const subclasses = read("src/lib/srd/subclasses.json");
const subclassReview = read("docs/localization/subclass-descriptions-review.json");
const subclassParagraphs = [];
for (const [className, rows] of Object.entries(subclasses.classes)) {
  for (const row of rows) {
    subclassParagraphs.push({ className, subclass: row.name, english: row.desc });
    for (const features of Object.values(row.levels)) {
      for (const feature of features) subclassParagraphs.push({ className, subclass: row.name, english: feature.d });
    }
  }
}
assert.equal(subclassReview.checkedDescriptions.length, subclassParagraphs.length, "Every bundled subclass paragraph reviewed");
for (const checked of subclassReview.checkedDescriptions) {
  const original = subclassParagraphs[checked.index];
  assert.equal(checked.class, original.className);
  assert.equal(checked.subclass, original.subclass);
  assert.equal(checked.english, original.english);
  assert.equal(display[checked.english], checked.russian, `${checked.subclass}: approved subclass paragraph`);
}
reviewedDescriptions.subclasses = subclassParagraphs.length;
for (const file of ["help-definitions-review", "race-trait-summaries-review", "engine-summary-translations-review", "background-blurbs-review", "option-help-review"]) {
  const review = read(`docs/localization/${file}.json`);
  for (const checked of review.checkedDescriptions) assert.equal(display[checked.english], checked.russian, `${file}: approved translation`);
  reviewedDescriptions[file] = review.checkedDescriptions.length;
}
const damageTraits = read("docs/localization/damage-traits-review.json");
let damageTraitLines = 0;
for (const page of englishBook.pages) damageTraitLines += (page.md.match(/^\*\*Damage (?:Resistances|Immunities|Vulnerabilities)\*\*/gm) ?? []).length;
assert.equal(damageTraits.checkedTraits.length, damageTraitLines, "Every damage trait has a review");
for (const checked of damageTraits.checkedTraits) {
  const english = englishBook.pages.find(page => page.id === checked.pageId);
  const russian = russianBook.pages.find(page => page.id === checked.pageId);
  assert.ok(english.md.includes(`**${checked.kind}**${checked.english}`), `${checked.pageId}: reviewed source trait`);
  assert.ok(russian.md.split("\n").some(line => line.endsWith(`**${checked.russian}`)), `${checked.pageId}: reviewed damage trait`);
}
reviewedDescriptions.damageTraits = damageTraitLines;
const report = { termRules: rules.patterns.length, printedBindings, legendaryIntroductions, creatureDescriptions, comparisons: Object.values(counts).reduce((a, b) => a + b, 0), pairedBookParagraphs, reviewedExceptions: exceptionsSeen.size, reviewedDescriptions, higherLevelStrings: scaling.checkedHigherLevelStrings.length, prerequisites: scaling.checkedRequirements.length, counts, unresolved: failures };
fs.writeFileSync(path.join(root, "docs/localization/terminology-scan-results.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
