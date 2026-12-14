// Every engine support note is player-facing in the spell book, but also
// travels in an English cast result. The display must keep those apart.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
await import("../src/lib/i18n/fr-catalog.ts");
const { spellSupportFor, spellSupportWord, spellSupportLine } = await import("../src/lib/srd/spell-support.ts");
const { spellSupportLabel, spellSupportNote } = await import("../src/lib/i18n/spell-display-logic.ts");
const { ruleQuantities } = await import("./lib/localization-rule-quantities.mjs");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const review = read("docs/localization/spell-support-display-review.json");
const source = fs.readFileSync(new URL(`../${review.source}`, import.meta.url), "utf8");
const rows = [...source.matchAll(/^\s*(?:"([^"]+)"|(\w+)):\s*(PARTIAL|NARRATED)\(("(?:[^"\\]|\\.)*")\)/gm)]
  .map(match => ({ spell: match[1] ?? match[2], kind: match[3].toLowerCase(), english: JSON.parse(match[4]) }));
assert.equal(rows.length, [...source.matchAll(/\b(?:PARTIAL|NARRATED)\(/g)].length, "Every source note must enter the localization inventory");
assert.equal(review.entries.length, rows.length, "New English engine notes require a reviewed translation");
assert.equal(new Set(review.entries.map(row => row.spell)).size, rows.length);
for (const row of rows) {
  const approved = review.entries.find(entry => entry.spell === row.spell);
  assert.ok(approved, `Untranslated spell support note: ${row.spell}`);
  assert.equal(approved.english, row.english);
  assert.equal(approved.kind, row.kind);
  assert.equal(approved.englishSha256, createHash("sha256").update(row.english).digest("hex"));
  assert.deepEqual(ruleQuantities(approved.russian), ruleQuantities(row.english));
  assert.doesNotMatch(approved.russian.replace(/\b\d*d\d+\b/g, ""), /[A-Za-z]{2,}/);
  const support = spellSupportFor(row.spell);
  assert.deepEqual(support, { kind: row.kind, manual: row.english });
  const frozen = JSON.stringify(support);
  const rawLine = spellSupportLine(row.spell);
  const originalNote = `**${row.kind === "partial" ? "Partly by hand" : "Narrated"}.** ${row.english}`;
  assert.equal(spellSupportLabel(support, "ru"), row.kind === "partial" ? "частично вручную" : "решает мастер");
  assert.equal(spellSupportNote(support, "ru"), `**${row.kind === "partial" ? "Частично вручную" : "Решает мастер"}.** ${approved.russian}`);
  for (const locale of ["en", "fr"]) {
    assert.equal(spellSupportLabel(support, locale), spellSupportWord(support));
    assert.equal(spellSupportNote(support, locale), originalNote);
  }
  assert.equal(JSON.stringify(support), frozen, "No support kind or machine text changes on locale switches");
  assert.equal(spellSupportLine(row.spell), rawLine, "English instructions in the cast result remain unchanged");
  assert.ok(rawLine.includes(row.english));
}
assert.equal(spellSupportFor("An author's own spell"), null);
assert.equal(spellSupportLine("An author's own spell"), null);
const component = fs.readFileSync(new URL("../src/components/sheet/SpellBook.tsx", import.meta.url), "utf8");
assert.match(component, /spellSupportLabel\(support, locale\)/);
assert.match(component, /spellSupportNote\(support, locale\)/);
assert.doesNotMatch(component, /\$\{support\.manual\}/, "The info note must not bypass the locale formatter");
console.log(`Spell support localization: ${rows.length} full notes, both status kinds, ru/en/fr and unchanged English protocol`);
