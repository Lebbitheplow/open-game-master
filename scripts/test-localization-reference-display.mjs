import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { NEEDS } = await import("../src/lib/content/needs-logic.ts");
const { needsLabel, needsNote, offeredInPlay } = await import("../src/lib/content/levelup-logic.ts");
const { needDisplayName, needsDisplayLabel, needsDisplayNote } = await import("../src/lib/i18n/needs-display-logic.ts");
const { referenceBadgeText, referenceDescriptionText } = await import("../src/lib/i18n/reference-display-logic.ts");
const { CREATURE_TYPES } = await import("../src/lib/bestiary/creature-type.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { describeContentEntry } = await import("../src/lib/help/index.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const hash = text => createHash("sha256").update(text).digest("hex");
const review = read("docs/localization/upgrades/v0.44.1/reference-display-review.json");
assert.deepEqual(review.canonicalNeeds, NEEDS);
assert.equal(NEEDS.length, 8);
let offered = 0;
for (let mask = 0; mask < 256; mask++) {
  const needs = NEEDS.filter((_, index) => mask & (1 << index));
  const before = JSON.stringify(needs);
  const available = offeredInPlay(needs);
  if (available) offered++;
  for (const locale of ["ru", "en", "fr", "es", "de"]) {
    const label = needsDisplayLabel(needs, locale), note = needsDisplayNote(needs, locale);
    if (locale === "ru" && needs.length) {
      assert.match(label, /[а-яё]/i);
      assert.doesNotMatch(label, /[a-z]{3,}/i);
      assert.doesNotMatch(note.replaceAll("Level Up Advanced 5e", "").replaceAll("Deep Magic", ""), /[a-z]{3,}/i);
      for (const need of needs) assert.ok(label.includes(needDisplayName(need, locale)));
      assert.equal(note.includes("недоступна для использования"), !available);
      assert.equal(note.includes("Эту часть правил применяет мастер."), available);
    } else {
      assert.equal(label, needsLabel(needs));
      assert.equal(note, needsNote(needs));
    }
    assert.equal(offeredInPlay(needs), available);
    assert.equal(JSON.stringify(needs), before);
  }
}
assert.equal(offered, 4, "Only empty/bloodied/ley-lines/both remain offered, exactly as upstream");
assert.equal(needDisplayName("strife", "ru"), "Душевное истощение");
assert.equal(contentName("monsters", { slug: "strife", name: "Strife", source: "open5e" }, "ru"), "Раздор", "A creature name is a different domain from the A5E rule");
assert.match(needsDisplayLabel(["bloodied"], "ru"), /отметке «Окровавлен»/);
assert.equal(referenceBadgeText("school", "divination", "ru"), "Прорицание", "A school is not the like-named spell");
assert.equal(referenceBadgeText("school", "Custom School", "ru"), "Custom School");
assert.equal(referenceBadgeText("rarity", "common", "ru"), "Обычный");
assert.equal(referenceBadgeText("rarity", "my unique rarity", "ru"), "my unique rarity");
assert.equal(referenceBadgeText("level", "level 2", "ru"), "уровень 2");
assert.equal(referenceBadgeText("level", "cantrip", "ru"), "заговор");
assert.equal(referenceBadgeText("cost", "15 gp", "ru"), "15 зм");
for (const value of CREATURE_TYPES) assert.doesNotMatch(referenceBadgeText("type", value, "ru"), /[a-z]/i);
for (const [key, value] of [["ritual", "ritual"], ["conc", "concentration"], ["kind", "Weapon"], ["kind", "Armor"], ["kind", "Gear"], ["kind", "Magic item"], ["source", "homebrew"]]) {
  assert.doesNotMatch(referenceBadgeText(key, value, "ru"), /[a-z]/i);
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(referenceBadgeText(key, value, locale), value);
}
for (const source of ["a5e", "tob-2023", "My personal book"]) assert.equal(referenceBadgeText("source", source, "ru"), source);
assert.equal(referenceBadgeText("type", "My own creature type", "ru"), "My own creature type");
assert.equal(referenceBadgeText("unknown", "My own text", "ru"), "My own text");
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
assert.equal(review.bindings.length, 408);
assert.equal(new Set(review.bindings.map(row => row.slug)).size, 408);
const recoveredCarrion = read("docs/localization/upgrades/v0.45.0/carrion-beetle-lore-recovery-review.json").entries[0];
let actual = 0, recoveredDescriptions = 0;
for (const row of review.bindings) {
  assert.equal(hash("False"), row.sourceSha256);
  const entry = getEntryDetail ? getEntryDetail(row.kind, row.slug) : { name: row.name, slug: row.slug, documentSlug: row.document, source: "open5e", data: { desc: "False" } };
  assert.equal(entry.name, row.name);
  assert.equal(entry.documentSlug, row.document);
  assert.equal(entry.data.desc, "False");
  const frozen = JSON.stringify(entry);
  const english = describeContentEntry(entry.data);
  const recovered = getEntryDetail && entry.slug === recoveredCarrion.slug && entry.documentSlug === recoveredCarrion.document;
  if (recovered) {
    assert.deepEqual(entry, recoveredCarrion.canonicalEntry, "Only this complete pinned Carrion source qualifies for recovered prose");
    assert.equal(hash(recoveredCarrion.russian), recoveredCarrion.russianSha256);
    recoveredDescriptions++;
  }
  assert.equal(referenceDescriptionText("monsters", entry, english, "ru"), recovered ? recoveredCarrion.russian : "В источнике нет описания.");
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(referenceDescriptionText("monsters", entry, english, locale), english);
  for (const changed of [{ source: "homebrew" }, { documentSlug: "My book" }, { slug: "my-creature" }, { name: "My own name" }, { data: { desc: "An actual new paragraph." } }]) {
    assert.equal(referenceDescriptionText("monsters", { ...entry, ...changed }, english, "ru"), english);
  }
  assert.equal(referenceDescriptionText("items", entry, english, "ru"), english);
  assert.equal(referenceDescriptionText("monsters", entry, "A real replacement paragraph.", "ru"), "A real replacement paragraph.");
  assert.equal(JSON.stringify(entry), frozen);
  if (getEntryDetail) actual++;
}
assert.equal(recoveredDescriptions, getEntryDetail ? 1 : 0);
assert.equal(review.bindings.length - recoveredDescriptions, getEntryDetail ? 407 : 408);
assert.equal(referenceDescriptionText("monsters", undefined, "False", "ru"), "False");
assert.ok(!Object.hasOwn(read("src/lib/i18n/ru.json").messages, "False"));
const root = new URL("../", import.meta.url);
for (const file of ["src/lib/content/levelup-logic.ts", "src/lib/content/needs-logic.ts", "src/lib/reference/desk.ts"]) {
  assert.equal(hash(fs.readFileSync(new URL(file, root))), read("docs/localization/upgrades/v0.46.1/upstream-fingerprints.json").files[file], "Model material, need detection and availability remain exact upstream code");
}
for (const file of review.displayCallers) {
  const source = fs.readFileSync(new URL(file.split(":")[0], root), "utf8");
  assert.match(source, /needsDisplayLabel|needsDisplayNote|referenceBadgeText/);
}
console.log(`Reference display: all 256 need combinations, 408 exact missing-source markers (${actual} actual public fields), typed badges, author boundaries, unchanged availability and canonical English model paths; ru/en/fr/es/de passed.`);
