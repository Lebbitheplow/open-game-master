// Surviving source text can be translated without approving missing rules.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
await import("../src/lib/i18n/fr-catalog.ts");
const { displayRulesText } = await import("../src/lib/i18n/rules-display-logic.ts");
const { describeContentEntry } = await import("../src/lib/help/index.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const issues = read("docs/localization/open5e-source-issues-review.json").issues.filter(row => row.status === "needs-source-reconciliation");
const complete = read("docs/localization/open5e-prose-review.json").entries;
const review = read("docs/localization/open5e-incomplete-source-translations.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.deepEqual(review.entries.map(row => row.issueId).sort(), issues.map(row => row.id).sort(), "Every known incomplete source needs an explicitly qualified translation");
for (const row of review.entries) {
  const issue = issues.find(value => value.id === row.issueId);
  assert.equal(row.reviewStatus, "translation-of-incomplete-source");
  assert.equal(row.mechanicsApproved, false, "Translating supplied prose cannot approve missing rules");
  assert.equal(hash(row.english), row.englishSha256);
  assert.ok(row.license && row.licensedSource && row.rationale);
  assert.match(row.sourceNotice, /В исходни|В исходном/);
  const rendered = `${row.russian}\n\n*${row.sourceNotice}*`;
  assert.doesNotMatch(rendered, /[A-Za-z]{2,}/);
  assert.deepEqual(ruleQuantities(rendered), ruleQuantities(row.english), "Editorial notices must not add or repair numbers, dice or units");
  assert.equal(row.sources.length, issue.sources.length);
  for (const source of row.sources) {
    assert.ok(issue.sources.some(value => value.file === source.file && value.id === source.id && value.field === row.field && value.englishSha256 === row.englishSha256));
    assert.ok(!complete.some(value => value.field === row.field && value.sources.some(ref => ref.file === source.file && ref.id === source.id)), "No incomplete source receives a complete-field mechanics approval");
  }
  const data = { [row.field]: row.english };
  const snapshot = JSON.stringify(data);
  const described = describeContentEntry(data);
  for (const locale of ["ru", "en", "fr"]) {
    assert.equal(displayRulesText(locale, row.english), locale === "ru" ? rendered : row.english);
    const combined = `Метаданные\n\n${described}\n\nЗаметка автора`;
    const actual = displayRulesText(locale, combined);
    assert.ok(actual.includes(locale === "ru" ? rendered : described), `Qualified whole field in InfoDialog: ${row.issueId}/${locale}`);
    assert.ok(actual.endsWith("Заметка автора"));
  }
  assert.equal(JSON.stringify(data), snapshot, "Historical source fields are never rewritten");
}
const field = id => review.entries.find(row => row.issueId === id);
for (const term of read("docs/localization/rpg-glossary-ru.json").entries.filter(row => row.incompleteSourceField)) {
  const source = term.incompleteSourceField;
  const row = field(source.issueId);
  assert.ok(row.sources.some(value => value.file === source.file && value.id === source.id && value.englishSha256 === source.englishSha256));
  assert.ok(row.english.toLowerCase().includes(term.english.toLowerCase()));
  assert.ok(row.russian.toLowerCase().includes(term.russianProseForm.toLowerCase()));
}
assert.match(field("immolating-gibbet-missing-distance-unit").russian, /высоту до 60\./);
assert.doesNotMatch(field("immolating-gibbet-missing-distance-unit").russian, /60 фут|60 метр/, "A missing distance unit is not repaired by translation");
assert.match(field("draining-bolt-inconsistent-cantrip-die").russian, /на 1к8.*5-го уровня \(2к6\)/);
assert.match(field("a5e-teleport-missing-familiarity-table-and-example-conflict").russian, /выпали 2 и 4.*6 процентов.*60 милях/);
assert.match(field("greater-reanimation-copied-scaling-and-level").russian, /Шаблон упыря/);
assert.match(field("scattered-images-truncated-source").russian, /Рассеянные отражения/);
assert.match(field("ley-storm-truncated-source").russian, /Мудрости \(Внимательность\)/);
for (const id of ["a5e-color-spray-missing-hit-point-budget", "a5e-sleep-missing-initial-hit-point-pool"]) assert.doesNotMatch(field(id).russian, /к\d+/, "An absent initial HP budget is not imported from another source");
const authored = "Моё заклинание: этот текст оставлен автором. A custom phrase.";
assert.equal(displayRulesText("ru", authored), authored, "Only exact known system definitions receive these translations");
console.log(`Incomplete-source translations: ${review.entries.length} fields / ${review.entries.reduce((count, row) => count + row.sources.length, 0)} versioned fields; ru/en/fr, source notices, original quantities and pending mechanics preserved`);
