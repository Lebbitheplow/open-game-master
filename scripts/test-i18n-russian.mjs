import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-routes.mjs", import.meta.url);
const { translate, translatePlural, catalogInstalled } = await import("../src/lib/i18n/translate.ts");
const { parseLocale, localeFromAcceptLanguage, localeOfServerLanguage, resolveLocale } = await import("../src/lib/i18n/locale.ts");
const { localeTag, pluralCategory } = await import("../src/lib/messages-logic.ts");

assert.equal(catalogInstalled("ru"), false);
assert.equal(translate("ru", "Loading…"), "Loading…");
await import("../src/lib/i18n/ru-catalog.ts");
assert.equal(catalogInstalled("ru"), true);
assert.equal(translate("ru", "Loading…"), "Загрузка…");
assert.equal(translate("ru", "On", { context: "workshop.homebrew.spellMore.on" }), "Цель");
assert.equal(translate("en", "Loading…"), "Loading…");
assert.equal(parseLocale("ru"), "ru");
assert.equal(parseLocale("ru-RU"), null);
assert.equal(localeTag("ru"), "ru-RU");
assert.equal(localeFromAcceptLanguage("ru-RU,ru;q=0.9,en;q=0.8"), "ru");
assert.equal(localeFromAcceptLanguage("ru;q=0,en;q=1"), "en");
assert.equal(localeFromAcceptLanguage("en;q=0.4,ru;q=0.9"), "ru");
assert.equal(localeOfServerLanguage("russian"), "ru");
assert.equal(resolveLocale({ savedLocale: "ru", cookieHeader: "odm_locale=fr", acceptLanguage: "en" }), "ru");
assert.equal(resolveLocale({ cookieHeader: "odm_locale=ru", acceptLanguage: "en" }), "ru");
assert.equal(resolveLocale({ serverLocale: "ru", acceptLanguage: "fr" }), "ru");

for (const [count, category, ending] of [
  [0, "many", "раундов"], [1, "one", "раунд"], [2, "few", "раунда"],
  [5, "many", "раундов"], [11, "many", "раундов"], [12, "many", "раундов"],
  [21, "one", "раунд"], [22, "few", "раунда"], [25, "many", "раундов"],
  [101, "one", "раунд"], [1.5, "other", "раунда"], [-2, "few", "раунда"],
  [3, "few", "раунда"], [4, "few", "раунда"], [14, "many", "раундов"], [111, "many", "раундов"],
]) {
  assert.equal(pluralCategory("ru", count), category);
  assert.equal(translatePlural("ru", "{count} round", "{count} rounds", { count }), `${count} ${ending}`);
}

const catalog = JSON.parse(fs.readFileSync(new URL("../src/lib/i18n/ru.json", import.meta.url), "utf8"));
const placeholders = (s) => [...s.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map(m => m[1]).filter(v => v !== "context").sort();
for (const [english, russian] of Object.entries(catalog.messages)) {
  assert.ok(russian.trim().length || !english.trim().length, `Empty translation: ${english}`);
  assert.deepEqual(placeholders(russian), placeholders(english), `Changed placeholders: ${english}`);
}
for (const [english, contexts] of Object.entries(catalog.contexts)) {
  for (const russian of Object.values(contexts)) {
    assert.deepEqual(placeholders(russian), placeholders(english), `Context placeholders: ${english}`);
  }
}
// Older workshop messages use opaque ids; their count variable is declared
// by countWord's call, rather than by an English placeholder in the id.
const workshopSource = fs.readFileSync(new URL("../src/app/workshop/[workshopId]/systems.ts", import.meta.url), "utf8");
const countedSourceKeys = new Set([...workshopSource.matchAll(/countWord\(t,\s*"(workshop\.system\.[^"]+)"/g)].map(match => match[1]));
for (const key of countedSourceKeys) assert.ok(catalog.plurals[`${key}\0${key}`], `Counted UI key has four forms: ${key}`);
for (const [key, forms] of Object.entries(catalog.plurals)) {
  assert.deepEqual(Object.keys(forms).sort(), ["few", "many", "one", "other"], `Russian needs one/few/many/other: ${key}`);
  for (const form of Object.values(forms)) {
    assert.ok(typeof form === "string" && form.length);
    const allowed = new Set(key.split("\0").flatMap(placeholders));
    const [one, other] = key.split("\0");
    // An opaque source id declares its count through the registered plural
    // pair. Old ids remain usable after the upstream UI replaces its labels.
    if (one === other && /^[A-Za-z][A-Za-z0-9_.-]*$/.test(one)) {
      allowed.add("count");
      assert.ok(translate("ru", one, { count: 21 }).includes("21"), `Legacy counted id loses its quantity: ${one}`);
    }
    for (const variable of placeholders(form)) assert.ok(allowed.has(variable), `Unknown plural placeholder ${variable}: ${key}`);
    if (allowed.has("count")) assert.ok(form.includes("{count}"), `A plural must display the actual count, including 21/101: ${key}`);
  }
}

const { damageWords, damageTypeWord } = await import("../src/lib/dm/damage-logic.ts");
assert.equal(damageTypeWord("thunder", "ru"), "Звук");
assert.equal(damageTypeWord("lightning", "ru"), "Электричество");
assert.equal(damageTypeWord("force", "ru"), "Силовое поле");
assert.equal(damageWords("2d6 slashing + 1d4 fire", "ru"), "2d6 рубящий + 1d4 огонь");
const { skillLabel } = await import("../src/lib/srd/index.ts");
assert.equal(skillLabel("investigation", "ru"), "Анализ");
assert.equal(skillLabel("perception", "ru"), "Внимательность");
assert.equal(skillLabel("acrobatics", "ru"), "Акробатика");
assert.equal(translate("ru", "Ki"), "Ци");
for (const [count, expected] of [[0, "0 авторских материалов"], [1, "1 авторский материал"], [2, "2 авторских материала"], [5, "5 авторских материалов"], [11, "11 авторских материалов"], [21, "21 авторский материал"], [1.5, "1.5 авторского материала"]]) {
  assert.equal(translate("ru", "workshop.system.homebrew.count", { count }), expected, "Legacy UI counters use Russian plural forms");
}
assert.equal(translate("ru", "Spells", { context: "homebrew.kind.search" }), "заклинаниям");
assert.equal(translate("ru", "light", { context: "weapon.property" }), "Лёгкое");
assert.equal(translate("ru", "loading", { context: "weapon.property" }), "Перезарядка");
assert.equal(translate("ru", "Light"), "Освещение");
assert.equal(translate("ru", "Turn", { context: "companion.conscience.turn" }), "Предательство");
assert.equal(translate("ru", "Turn"), "Ход");
assert.equal(translate("ru", "Ready"), "Готово");
assert.equal(translate("ru", "Ready", { context: "table.hand.basic.name" }), "Подготовка");
assert.equal(translate("ru", "Ready", { context: "table.hand.basic.ready" }), "Подготовка");
assert.equal(translate("ru", "Utility", { context: "character.class-role" }), "Полезные умения");
assert.equal(translate("ru", "Utility model"), "Вспомогательная модель");
assert.equal(translate("ru", "Thunder"), "Звук");
assert.equal(translate("ru", "Force"), "Силовое поле");
assert.equal(translate("ru", "Radiant"), "Излучение");
assert.equal(translate("ru", "Save"), "Сохранить");
assert.equal(translate("ru", "Save", { context: "workshop.bestiary.attack.save" }), "Спасбросок");
assert.equal(translate("ru", "Giant", { context: "monster.creature-type" }), "Великан");
assert.equal(translate("ru", "Giant"), "Великаний", "Creature type and language have distinct labels");
assert.equal(translate("ru", "Gargantuan"), "Громадный");
assert.equal(translate("ru", "gold", { context: "monster.dragon-color" }), "Золотой");
const { genderLabel } = await import("../src/lib/gender.ts");
assert.equal(genderLabel("Female", "ru"), "Женский");
console.log("Russian locale, plural forms, interpolation and distinct game terms pass.");

const { contentName, classFeatureName, speciesTraitName, subclassName, backgroundFeatureName, backgroundFeatureLabel } = await import("../src/lib/content/names.ts");
assert.equal(contentName("spells", "Fireball", "ru"), "Огненный шар");
assert.equal(contentName("spells", { name: "Fireball", source: "homebrew" }, "ru"), "Fireball");
assert.equal(contentName("spells", { name: "Fireball", source: "srd" }, "ru"), "Огненный шар");
assert.equal(contentName("spells", { name: "Fireball", source: "bundled" }, "ru"), "Огненный шар");
assert.equal(contentName("spells", { name: "Fireball", source: "bundled" }, "fr"), "Fireball");
assert.equal(contentName("weapons", "Hand Crossbow", "ru"), "Ручной арбалет");
assert.equal(contentName("species", "Hill Dwarf", "ru"), "Дварф (холмовой)");
assert.equal(classFeatureName("bard", "Bardic Inspiration (d10)", "ru"), "Вдохновение барда (d10)");
assert.equal(classFeatureName("sorcerer", "Metamagic: Heightened Spell", "ru"), "Метамагия: Непреодолимое заклинание");
assert.equal(classFeatureName("fighter", "Second Wind", "ru"), "Второе дыхание");
assert.equal(speciesTraitName("dragonborn", "Breath Weapon", "ru"), "Оружие дыхания");
assert.equal(speciesTraitName("high_elf", "Perception proficiency (Keen Senses)", "ru"), "Владение Внимательностью (Обострённые чувства)");
assert.match(backgroundFeatureLabel("Corpo Dropout", "Severance Package", "ru"), /[А-Яа-яЁё]/);
assert.doesNotMatch(backgroundFeatureName("Severance Package (Corpo Dropout)", "ru"), /Severance|Corpo/);
assert.equal(subclassName("paladin", "devotion", "ru"), "Клятва преданности");
await import("../src/lib/i18n/fr-catalog.ts");
assert.equal(contentName("spells", "Fireball", "fr"), "Boule de feu");
assert.equal(contentName("spells", "Fireball", "en"), "Fireball");
assert.equal(translatePlural("fr", "{count} round", "{count} rounds", { count: 0 }), "0 round");
assert.equal(new Intl.NumberFormat(localeTag("ru")).format(1234.5), "1\u00a0234,5");

const { RESOURCE_DEFS } = await import("../src/lib/srd/class-resources.ts");
const unchangedResources = JSON.stringify(RESOURCE_DEFS);
const { resourceDisplayName, resourceGuidance } = await import("../src/lib/srd/class-resources-fr.ts");
assert.equal(resourceDisplayName("ki", "ru"), "Очки ци");
assert.match(resourceGuidance("ki", "ru"), /ци/);
assert.equal(JSON.stringify(RESOURCE_DEFS), unchangedResources, "Display localization cannot mutate engine definitions");

const { parseBook } = await import("../src/lib/rulebook/markdown.ts");
const { bookLocaleOf, rulebookPage } = await import("../src/lib/rulebook/book.ts");
const { srdDisplayPageId } = await import("../src/lib/rulebook/display-logic.ts");
assert.equal(bookLocaleOf(new Request("http://localhost", { headers: { "accept-language": "fr", "x-odm-locale": "ru" } })), "ru");
assert.equal(rulebookPage("fireball", "ru").page.title, "Огненный шар");
assert.equal(rulebookPage("fireball", "fr").page.title, "Boule de feu");
assert.equal(srdDisplayPageId({ source: "homebrew", documentSlug: "wotc-srd", name: "Fireball" }), null);
assert.equal(srdDisplayPageId({ documentSlug: "third-party", name: "Fireball" }), null);
assert.equal(srdDisplayPageId({ documentSlug: "wotc-srd", name: "Fireball" }), "fireball");
assert.equal(srdDisplayPageId({ documentSlug: "wotc-srd", name: "Copper Dragon Wyrmling" }), "copper-dragon-wyrmling-metallic");
const englishBook = JSON.parse(fs.readFileSync(new URL("../src/lib/rulebook/srd-5.1.json", import.meta.url)));
const russianBook = JSON.parse(fs.readFileSync(new URL("../src/lib/rulebook/srd-5.1-ru.json", import.meta.url)));
assert.equal(russianBook.pages.length, englishBook.pages.length);
assert.equal(russianBook.pages[932].md, englishBook.pages[932].md, "Legal body stays verbatim");
const anchors = blocks => blocks.flatMap(block => block.kind === "heading" ? [block.anchor] : block.kind === "sidebar" ? [...(block.anchor ? [block.anchor] : []), ...anchors(block.blocks)] : []);
const numericTokens = text => text.replace(/\{#[^}]+\}/g, "").replace(/\]\([^)]*\)/g, "]").replace(/(\d),(?=\d{3}\b)/g, "$1").match(/\d+(?:\.\d+)?/g)?.sort() ?? [];
for (const [i, page] of englishBook.pages.entries()) {
  const ru = russianBook.pages[i];
  for (const key of ["id", "chapter", "kind"]) assert.equal(ru[key], page[key], `${page.id}: stable ${key}`);
  assert.deepEqual(anchors(parseBook(ru.md)), anchors(parseBook(page.md)), `${page.id}: stable anchors`);
  const links = s => [...s.matchAll(/\]\((page:[^)]+)\)/g)].map(m => m[1]).sort();
  assert.deepEqual(links(ru.md), links(page.md), `${page.id}: stable page links`);
  assert.deepEqual(numericTokens(ru.md), numericTokens(page.md), `${page.id}: stable numeric rule values`);
}
console.log("Russian names, resources, source boundaries and all rulebook anchors/links pass.");

// Approved citations distinguish spells such as Raise Dead/Resurrection and
// Heal/Cure Wounds even when the Russian sentence inflects their names.
const spellReferences = JSON.parse(fs.readFileSync(new URL("../docs/localization/book-spell-reference-review.json", import.meta.url)));
const italicTerms = text => [...text.matchAll(/(?<!\*)\*(?!\*)([^*\n]+)\*(?!\*)/g)].map(match => match[1]);
for (const reference of spellReferences.checkedReferences) {
  const englishPage = englishBook.pages.find(page => page.id === reference.page);
  const russianPage = russianBook.pages.find(page => page.id === reference.page);
  assert.equal(italicTerms(englishPage.md)[reference.ordinal], reference.english, `${reference.page}: English spell citation`);
  assert.equal(italicTerms(russianPage.md)[reference.ordinal], reference.russian, `${reference.page}: reviewed Russian spell citation`);
}
console.log(`${spellReferences.checkedReferences.length} reviewed spell citations retain their distinct names.`);

const { displayText, displaySpellSchool } = await import("../src/lib/i18n/display.ts");
assert.equal(displayText("ru", " Save "), " Сохранить ");
const { describeFeature } = await import("../src/lib/help/index.ts");
const help = JSON.parse(fs.readFileSync(new URL("../src/lib/help/srd-features.json", import.meta.url)));
for (const english of [...Object.values(help.features), ...Object.values(help.byClass).flatMap(Object.values)]) {
  assert.notEqual(displayText("ru", english), english, "A bundled feature has Russian help");
  assert.equal(displayText("en", english), english, "English engine wording unchanged");
  assert.equal(displayText("fr", english), english, "French overlay unchanged");
}
assert.match(describeFeature("fighter", "", "Extra Attack", "ru"), /дважды/);
assert.notEqual(describeFeature("druid", "", "Timeless Body", "ru"), describeFeature("monk", "", "Timeless Body", "ru"));
const React = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { LocalizedText } = await import("../src/components/ui/LocalizedText.tsx");
const leaf = renderToStaticMarkup(React.createElement(LocalizedText, null, "&ldquo;SRD&rdquo; &amp; &#8595;"));
assert.equal(leaf, "“SRD” &amp; ↓", "Literal JSX entities keep their original rendered meaning");
console.log("All 148 feature summaries and JSX entity rendering pass.");

const { crosswalkWhere, crosswalkTemplate } = await import("../src/lib/rulebook/crosswalk-display.ts");
const walk = { page: "fireball", kind: "spell", support: "engine", editor: "spell", where: "The cast tools roll it (save or attack, damage, condition, area); Workshop: Spells for a copy that runs the same" };
const originalWalk = JSON.stringify(walk);
assert.match(crosswalkWhere(walk, "ru"), /спасбросок или атака/);
assert.equal(crosswalkWhere(walk, "en"), walk.where);
assert.equal(crosswalkWhere(walk, "fr"), walk.where);
assert.equal(JSON.stringify(walk), originalWalk, "Reader guidance leaves the canonical response untouched");
assert.match(crosswalkWhere({ ...walk, page: "conditions", kind: "rules" }, "ru"), /состояний/);
assert.match(crosswalkTemplate({ ...walk, page: "armor-1-2-or-3", template: "English template" }, "ru"), /\+1, \+2, \+3/);

// Homonyms must retain their mechanical category at actual UI boundaries.
const { spellSummary } = await import("../src/lib/help/index.ts");
const { schoolLabel, spellFilterPickers } = await import("../src/components/sheet/spellFilters.ts");
assert.equal(displaySpellSchool("ru", "Divination"), "Прорицание");
assert.equal(contentName("spells", "Divination", "ru"), "Предсказание");
assert.equal(contentName("spells", "Light", "ru"), "Свет");
assert.equal(schoolLabel("divination", "ru"), "Прорицание");
assert.equal(schoolLabel("divination", "fr"), "Divination", "Existing French filter label is preserved");
assert.equal(displaySpellSchool("ru", "Custom School"), "Custom School");
const spellData = { level: 2, school: "divination", casting_time: "1 action", range: "60 feet", ritual: true };
assert.equal(spellSummary(spellData), "level 2 divination · 1 action · 60 feet · ritual");
assert.equal(spellSummary(spellData, "fr"), spellSummary(spellData));
assert.equal(spellSummary(spellData, "ru"), "2-й уровень · Прорицание · 1 действие · 60 футов · ритуал");
assert.deepEqual(spellData, { level: 2, school: "divination", casting_time: "1 action", range: "60 feet", ritual: true });
const schoolPicker = spellFilterPickers({ schools: ["divination", "evocation"], castingTimes: [], anyConcentration: false, anyRitual: false }, "ru")[0];
assert.equal(schoolPicker.options[1].value, "divination");
assert.match(schoolPicker.options[1].label, /Прорицание/);
assert.equal(contentName("weapons", "Greatclub", "ru"), "Палица");
assert.equal(contentName("weapons", "War Pick", "ru"), "Боевая кирка");
assert.equal(contentName("magicitems", "Wand of Fireballs", "ru"), "Волшебная палочка огненных шаров");
assert.equal(speciesTraitName("high_elf", "Elf Weapon Training (longsword, shortsword, shortbow, longbow)", "ru"), "Владение эльфийским оружием (длинный меч, короткий меч, короткий лук, длинный лук)");
assert.equal(speciesTraitName("hill_dwarf", "Dwarven Resilience (adv. vs poison)", "ru"), "Дварфийская устойчивость (преимущество против яда)");
assert.match(rulebookPage("dwarf", "ru").page.md, /Дварфийская боевая тренировка/);
assert.match(rulebookPage("using-ability-scores", "ru").page.md, /\*\*\*Анализ\*\*\*/);
console.log("Context-specific schools, spell summaries, equipment and racial terminology pass.");

assert.match(resourceGuidance("sub_third_eye", "ru"), /Недееспособный/);
assert.doesNotMatch(resourceGuidance("sub_third_eye", "ru"), /потери сознания/);
assert.match(resourceGuidance("mystery_hypnotic_induction", "ru"), /опутанное/);
assert.match(displayText("ru", "Advantage on saving throws against being paralyzed or stunned."), /Ошеломлённый/);
