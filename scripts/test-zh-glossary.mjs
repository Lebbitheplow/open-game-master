// Loading a Chinese catalog must not change help or source data for other readers.
import assert from "node:assert/strict";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);

const { loadCatalog } = await import("../src/lib/i18n/catalog-loader.ts");
const { translate, translateContext } = await import("../src/lib/i18n/translate.ts");
const { damageWords } = await import("../src/lib/dm/damage-logic.ts");
const { presetTheme } = await import("../src/app/create-campaign/portals.ts");
const { describeRace, glossaryTerms, spellSummary } = await import("../src/lib/help/index.ts");
const { SRD_RACES } = await import("../src/lib/srd/index.ts");
const terms = await import("../src/lib/help/terms.ts");
const blurbs = [
  ...Object.values(terms.CONDITION_BLURBS),
  ...Object.values(terms.SPELL_SCHOOL_BLURBS),
  ...Object.values(terms.WEAPON_PROPERTY_BLURBS),
  ...Object.values(terms.DAMAGE_TYPE_BLURBS),
];

const texts = [...glossaryTerms().flatMap(({ short, long }) => long ? [short, long] : [short]), ...blurbs];
const sample = (locale) => [
  ...texts.map((text) => translate(locale, text)),
  ...SRD_RACES.map(({ id }) => describeRace(id, locale)),
  damageWords("1d8 slashing", locale),
  translateContext(locale, "normal", "campaign.difficulty"),
  presetTheme(draft, locale).theme,
  spellSummary(spell, Object.assign((key, vars) => translate(locale, key, vars), { locale })),
  translateContext(locale, "5e Core Rules", "builder.book"),
  translate(locale, "Cover", { context: "rulebook.quick" }),
];
const spell = { level: 0, school: "evocation", range: "60 feet", casting_time: "1 action" };
const draft = { genre: "high_fantasy", theme: "", worldPack: "", themeTouched: false };
const before = new Map();
for (const locale of ["en", "de", "fr", "es", "ru", "tr"]) {
  await loadCatalog(locale);
  before.set(locale, sample(locale));
}
await loadCatalog("zh");
assert.equal(translateContext("zh", "normal", "campaign.difficulty"), "普通");
assert.equal(damageWords("1d8 slashing", "zh"), "1d8 挥砍");
assert.equal(damageWords("1d8 slashing", "en"), "1d8 slashing");
assert.match(presetTheme(draft, "zh").theme, /传奇大陆/);
assert.equal(presetTheme({ ...draft, theme: "Attack", themeTouched: true }, "zh").theme, "Attack");
assert.equal(presetTheme({ ...draft, theme: "Attack", worldPack: "my-pack" }, "zh").theme, "Attack");
assert.match(spellSummary(spell, Object.assign((key, vars) => translate("zh", key, vars), { locale: "zh" })), /塑能系戏法 · 1 个动作 · 60 尺/);
for (const source of texts) assert.match(translate("zh", source), /\p{Script=Han}/u, source);
for (const { term } of glossaryTerms()) {
  assert.match(translate("zh", term, { context: "rulebook.quick" }), /\p{Script=Han}/u, term);
}
assert.equal(translate("zh", "Cover", { context: "rulebook.quick" }), "掩护");
assert.equal(translateContext("zh", "5e Core Rules", "builder.book"), "5e 核心规则");
assert.equal(translateContext("zh", "Attack", "builder.book"), "Attack");
for (const { id, traits } of SRD_RACES) {
  assert.equal(describeRace(id), traits.join(". ") + ".");
  assert.match(describeRace(id, "zh"), /\p{Script=Han}/u, id);
}
assert.equal(describeRace("homebrew:custom", "zh"), null);
for (const [locale, original] of before) assert.deepEqual(sample(locale), original, locale);
console.log("Chinese glossary, option explanations, lineage help and language isolation passed");
