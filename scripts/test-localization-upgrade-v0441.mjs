import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { translate, translatePlural } = await import("../src/lib/i18n/translate.ts");
const { dialogueFallback } = await import("../src/lib/dm/direct-npc-question.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { mostlyEnglishNarration } = await import("../src/lib/language/text-logic.ts");
const { SRD_SKILLS, skillLabel, storedSkillLabel } = await import("../src/lib/srd/skill-labels.ts");
const { DIE_WORDS } = await import("../src/lib/roll-words.ts");
const { clockWords, dateWords } = await import("../src/lib/dm/calendar-words.ts");
const { displayInstant, displayDate } = await import("../src/lib/i18n/calendar-display-logic.ts");
const { CALENDAR_PRESETS, describeInstant } = await import("../src/lib/dm/calendar.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const hash = text => createHash("sha256").update(text).digest("hex");
const review = read("docs/localization/upgrades/v0.44.1/ui-additions.json");
for (const row of read("docs/localization/upgrades/v0.44.1/inventory-source-review.json").entries) {
  const file = row.site.split("#")[0];
  assert.equal(hash(fs.readFileSync(new URL(`../src/${file}`, import.meta.url))), row.sourceSha256, `${file}: scanner decisions belong to the exact reviewed source`);
}
assert.equal(review.entries.length, 212);
for (const row of review.entries) {
  assert.equal(hash(row.english), row.englishSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(translate("ru", row.english), row.russian);
  assert.deepEqual([...row.english.matchAll(/\{\w+\}/g)].map(match => match[0]).sort(), [...row.russian.matchAll(/\{\w+\}/g)].map(match => match[0]).sort());
}
for (const row of review.contextEntries) assert.equal(translate("ru", row.english, { context: row.context }), row.russian);
for (const row of review.existingContextCorrections) assert.equal(translate("ru", row.english, { context: row.context }), row.russian);
assert.equal(translate("ru", "About"), "О приложении", "The unrelated software About label is preserved");
for (const row of review.pluralEntries) for (const count of [0, 1, 2, 5, 11, 21, 22, 25]) {
  const text = translatePlural("ru", row.one, row.other, { count, heroes: "Mira, Искра", name: "O'Neil" });
  assert.doesNotMatch(text, /leave|table|heroes|elapsed/);
  if (row.one.startsWith("{count}")) assert.ok(text.includes(String(count)));
}
assert.equal(translatePlural("ru", "{count} minute elapsed", "{count} minutes elapsed", { count: 21 }), "Прошла 21 минута");
assert.equal(translatePlural("ru", "{count} minute elapsed", "{count} minutes elapsed", { count: 22 }), "Прошло 22 минуты");
assert.equal(translatePlural("ru", "{count} minute elapsed", "{count} minutes elapsed", { count: 25 }), "Прошло 25 минут");
assert.equal(dialogueFallback("russian"), "Не могу сказать наверняка.");
assert.equal(translate("ru", "Divination"), "Прорицание", "The UI school retains its mechanical meaning");
assert.equal(contentName("spells", { name: "Divination", slug: "a5e-ag_divination", source: "open5e" }, "ru"), "Предсказание", "The like-named A5E spell retains its approved source-qualified name");
for (const row of SRD_SKILLS) {
  assert.equal(skillLabel(row.id, "ru"), translate("ru", row.name));
  assert.equal(storedSkillLabel(row.name, "ru"), translate("ru", row.name));
  assert.equal(skillLabel(row.id, "en"), row.name);
}
assert.equal(storedSkillLabel("Persuasion is my author's character name", "ru"), "Persuasion is my author's character name");
let dice = 0;
for (const [id, source] of Object.entries(DIE_WORDS)) {
  if (!/[A-Za-z]{3,}/.test(source.replace(/\{[^}]+\}|\d+d\d+/g, ""))) continue;
  assert.notEqual(translate("ru", source), source, `${id}: every whole system die template has a Russian translation`);
  dice++;
}
const t = locale => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const calendar = CALENDAR_PRESETS[0];
const before = JSON.stringify(calendar);
assert.equal(clockWords(t("ru"), { calendar, instant: 480 }), displayInstant("ru", calendar, 480));
assert.equal(dateWords(t("ru"), calendar, 480), displayDate("ru", calendar, 480));
assert.equal(clockWords(t("en"), { calendar, instant: 480 }), describeInstant(calendar, 480));
assert.equal(JSON.stringify(calendar), before);
const english = "A cold shadow peels away from Vesper and settles on the cleric. A black mark blooms on his tunic, and for a minute nothing he does will escape it. The candles gutter in the cold chapel as the cleric stares at the mark with growing dread and the warlock smiles at him.";
assert.equal(mostlyEnglishNarration(english, "russian"), true);
assert.equal(mostlyEnglishNarration(english, "english"), false);
assert.equal(mostlyEnglishNarration("The cleric waits.", "russian"), false, "A short reply does not trigger a retry");
const russian = "Он смотрит на дверь, и вы замечаете тёмный знак. Когда они входят в зал, она снова спрашивает о письме. На столе лежат свитки Fireball, Shield и Counterspell, но их пока никто не трогает. После этого вы можете решить, что делать дальше.";
assert.equal(mostlyEnglishNarration(russian, "russian"), false, "Natural Russian and canonical English spell names do not trigger a retry");
for (const locale of ["fr", "es", "de"]) {
  const bytes = fs.readFileSync(new URL(`../src/lib/i18n/${locale}.json`, import.meta.url));
  assert.equal(hash(bytes), read(`docs/localization/upgrades/${read("docs/localization/upgrades/v0.45.0/validation-progress.json").upstreamTag}/source-selection.json`).foreignCatalogHashes[locale]);
}
console.log(`v0.44.1 RU: 212 messages, 3 plural groups, 2 contexts, 18 shared skills, ${dice} typed die templates, calendar/source invariance, narrative language boundary and exact upstream foreign catalogs passed.`);
