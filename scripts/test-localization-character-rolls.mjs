import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
await import("../src/lib/i18n/fr-catalog.ts");
const { translate, translatePlural } = await import("../src/lib/i18n/translate.ts");
// The selected upstream catalog has no bare level/levels pair. Preserve
// its literal fallback and test the actual contextual pair it supplies;
// Russian work must not add foreign translations to satisfy this suite.
assert.equal(translatePlural("fr", "level", "levels", { count: 1 }), "level");
assert.equal(translatePlural("fr", "level", "levels", { count: 2 }), "levels");
for (const count of [1, 2]) assert.equal(translatePlural("fr", "{name}, {level} level", "{name}, {level} levels", { count, name: "Mira", level: count }), `Mira, niveau ${count}`);
const { personaSuggestionLabel } = await import("../src/lib/backgrounds/persona-display.ts");
const { BUNDLED_PERSONA, GENERAL_PERSONA } = await import("../src/lib/backgrounds/persona-data.ts");
const { PERSONA_LABELS, PERSONA_HINTS } = await import("../src/lib/backgrounds/persona-logic.ts");
const { rollDetailLabel, rollCardLabel, rollToastLead, rollChronicleLead } = await import("../src/lib/roll-labels.ts");
const { afterRollDisplay } = await import("../src/lib/i18n/after-roll-display-logic.ts");
const { AFTER_ROLL_ROWS, rowWords, WATCH_ROWS, STOP_POWERS, watchWords } = await import("../src/lib/dm/after-roll-table.ts");
const { DM_STATUS_PHRASES, dmStatusPhrase } = await import("../src/app/campaigns/[campaignId]/dmStatusPhrases.ts");
const t = Object.assign((key, vars) => translate("ru", key, vars), { locale: "ru" });
const labels = ["Черта характера", "Идеал", "Привязанность", "Слабость"];
const hints = ["Привычка или особенность поведения, которую замечают окружающие.", "То, во что персонаж верит и к чему стремится.", "Человек, место или обещание, которыми персонаж дорожит.", "Слабость, которой могут воспользоваться другие."];
Object.values(PERSONA_LABELS).forEach((key, i) => assert.equal(t(key, { context: "character.persona" }), labels[i]));
Object.values(PERSONA_HINTS).forEach((key, i) => assert.equal(t(key, { context: "character.persona" }), hints[i]));
const suggestions = [...new Set([...Object.values(BUNDLED_PERSONA), GENERAL_PERSONA].flatMap(lists => Object.values(lists).flat()))];
const original = JSON.stringify(BUNDLED_PERSONA);
for (const english of suggestions) {
  assert.match(personaSuggestionLabel(english, "ru"), /[А-Яа-яЁё]/);
  assert.equal(personaSuggestionLabel(english, "en"), english);
  assert.equal(personaSuggestionLabel(english, "fr"), english);
}
assert.equal(personaSuggestionLabel("My own promise to Greening", "ru"), "My own promise to Greening");
assert.equal(JSON.stringify(BUNDLED_PERSONA), original);
const skills = JSON.parse(fs.readFileSync(new URL("../src/lib/srd/skills.json", import.meta.url), "utf8"));
for (const name of [...skills.skills.map(skill => skill.id), "str", "dex", "con", "int", "wis", "cha", "death", "initiative", "passive perception", "DEX save", "group wisdom check", "Strength (Athletics)"]) {
  assert.match(rollDetailLabel(t, "skill_check", name.replaceAll("_", " ")), /[А-Яа-яЁё]/, name);
}
assert.equal(rollDetailLabel(t, "custom", "Strength check"), "Strength check");
assert.equal(rollDetailLabel(t, "saving_throw", "Old Hero: DEX save vs Green Witch"), "Old Hero: Спасбросок: Ловкость против Green Witch");
assert.match(rollDetailLabel(t, "skill_check", "perception (physical)"), /Внимательность.*настоящие кости/);
for (const build of [rollCardLabel, rollToastLead, rollChronicleLead]) {
  const roll = { kind: "skill_check", detail: "sleight_of_hand", attacker: null, requestedBy: "dm" };
  assert.doesNotMatch(build(t, roll, "Hero"), /sleight|hand/);
}
for (const row of AFTER_ROLL_ROWS) {
  for (const other of [false, true]) {
    const option = { id: row.id, ...rowWords(row.id, { kind: row.kinds[0], amount: "d8", name: "Green Witch", other }) };
    const before = JSON.stringify(option);
    const ru = afterRollDisplay(option, "ru");
    assert.ok(ru, row.id);
    assert.match(ru.label, /[А-Яа-яЁё]/, row.id);
    assert.match(ru.note, /[А-Яа-яЁё]/, row.id);
    if (option.label.includes("Green Witch")) assert.ok(ru.label.includes("Green Witch"));
    assert.doesNotMatch(ru.label + ru.note, /\{\w+\}/);
    assert.equal(afterRollDisplay(option, "en"), null);
    assert.equal(afterRollDisplay(option, "fr"), null);
    assert.equal(JSON.stringify(option), before);
  }
}
for (const power of [...WATCH_ROWS, ...STOP_POWERS]) {
  const words = watchWords(power.id);
  for (const english of Object.values(power.words ?? {})) assert.match(t(english), /[А-Яа-яЁё]/, `${power.id}: translated stop controls`);
  for (const template of [words.button, words.title]) {
    if (!template || template === "{amount}") continue;
    assert.match(t(template, { amount: "+3", when: "при провале", pick: "Green Witch", context: "afterRoll.watch" }), /[А-Яа-яЁё]/, power.id);
  }
}
for (const when of ["if it goes against you", "if it hits", "if it succeeds", "if it misses", "if it fails"]) {
  assert.match(t(when), /[А-Яа-яЁё]/, when);
  assert.doesNotMatch(t("Roll it again {when}", { when: t(when), context: "afterRoll.watch" }), /\b(?:if|fails|succeeds|hits|misses)\b/);
}
assert.equal(t("{left}s", { left: 15 }), "15 с");
for (const [status, pool] of Object.entries(DM_STATUS_PHRASES)) {
  const seen = new Set();
  for (let index = 0; index < 3000; index++) {
    const english = dmStatusPhrase("en", status, String(index));
    const russian = dmStatusPhrase("ru", status, String(index));
    assert.match(russian, /[А-Яа-яЁё]/);
    assert.equal(russian, t(english));
    assert.ok(dmStatusPhrase("fr", status, String(index)));
    seen.add(english);
  }
  assert.equal(seen.size, pool.length, `All alternating ${status} variants are covered`);
}
console.log(`${suggestions.length} persona suggestions, exact personality copy, skills/abilities and legacy roll labels, ${AFTER_ROLL_ROWS.length} after-roll options, watched-roll templates and every GM phrase pass.`);
