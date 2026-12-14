import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ruleQuantities as quantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
await import("../src/lib/i18n/fr-catalog.ts");
const { displayRulesText } = await import("../src/lib/i18n/rules-display-logic.ts");
const { describeContentEntry } = await import("../src/lib/help/index.ts");
const { contentName, classFeatureName } = await import("../src/lib/content/names.ts");
const { ALL_CLASSES } = await import("../src/lib/srd/index.ts");
const { displayText } = await import("../src/lib/i18n/display.ts");
const { renderRules } = await import("../src/components/ui/InfoDialog.tsx");
const { languageName } = await import("../src/lib/i18n/game-terms-logic.ts");
const { spellDisplayTitle } = await import("../src/lib/i18n/spell-display-logic.ts");
const { translateContext } = await import("../src/lib/i18n/translate.ts");
const { servedSpellRow } = await import("../src/lib/content/spell-overrides.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const review = read("docs/localization/open5e-prose-review.json");
const uiMessages = read("src/lib/i18n/ru.json").messages;
const monsterNames = read("src/lib/content/names-ru.json").monsters;
const hash = text => createHash("sha256").update(text).digest("hex");
assert.deepEqual(quantities('<h5 class="level-5">Temperature</h5><table><tr><td>1</td><td>DC 10, 2d6</td></tr></table>'), ["1", "10", "2", "6"], "HTML formatting does not add game quantities, but all table-cell values remain checked");
assert.deepEqual(quantities("5-foot radius, 1,000 feet, 1/4 inch, +2 AC"), ["1", "1000", "2", "4", "5"]);
assert.deepEqual(quantities("1, 000 miles; 1 000 feet; 1\u00a0000 gp; 1\u202f000 hours"), ["1000", "1000", "1000", "1000"]);
assert.deepEqual(quantities("1.5, 2, 3"), ["1.5", "2", "3"], "Decimal quantities and lists remain separate numbers");
const seen = new Set();
for (const row of review.entries) {
  assert.equal(hash(row.english), row.englishSha256, "Reviewed source text has not drifted");
  assert.ok(!seen.has(`${row.field}\0${row.english}`), "Each complete source field is reviewed once");
  seen.add(`${row.field}\0${row.english}`);
  assert.ok(row.sources.length && row.licensedSource && row.license);
  assert.equal(displayRulesText("ru", row.english), row.russian, row.sources[0].name);
  const data = { [row.field]: row.english };
  const unchanged = JSON.stringify(data);
  // The actual info dialog joins metadata, description and scaling before
  // rendering. A whole-field dictionary hit alone does not exercise it.
  const description = describeContentEntry(data);
  const combined = `Служебные поля\n\n${description}\n\nАвторская заметка`;
  const displayed = displayRulesText("ru", combined);
  assert.ok(displayed.includes(row.russian), `Complete definition inside an info dialog: ${row.sources[0].name}`);
  assert.ok(displayed.endsWith("Авторская заметка"));
  assert.equal(JSON.stringify(data), unchanged, "Display never changes source fields");
  let prose = row.russian;
  for (const literal of row.preservedLiterals ?? []) {
    assert.ok(row.english.includes(literal) && prose.includes(literal), "A canonical literal is preserved in both languages");
    prose = prose.replaceAll(literal, "");
  }
  assert.deepEqual([...row.russian.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)].map(match => match[1]), [...row.english.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)].map(match => match[1]), "Source link destinations remain exact canonical values");
  for (const match of row.english.matchAll(/\]\((https:\/\/api\.open5e\.com\/(?:v1\/)?monsters\/[^)\s]+)\)/g)) {
    const slug = new URL(match[1]).pathname.split("/").filter(Boolean).at(-1);
    assert.match(monsterNames[slug] ?? "", /[А-Яа-яЁё]/, `Linked creature ${slug} needs one shared Russian name, not a spell-only label`);
  }
  assert.doesNotMatch(prose.replace(/\]\(https?:\/\/[^)\s]+\)/g, "]()"), /[A-Za-z]{2,}/, "No unreviewed English prose or table headings");
  let source = row.english;
  if (row.sourceDuplicateForQuantityReview) {
    const { text, singleOccurrence } = row.sourceDuplicateForQuantityReview;
    assert.equal(text, "roll a d20 to determine  roll a d20");
    assert.equal(singleOccurrence, "roll a d20");
    assert.equal(source.split(text).length, 2, "Only the exact upstream duplicated phrase is collapsed");
    source = source.replace(text, singleOccurrence);
  }
  assert.deepEqual(quantities(row.russian), quantities(source), `Every supplied quantity and dice term is retained: ${row.sources[0].name}`);
  for (const locale of ["en", "fr"]) assert.equal(displayRulesText(locale, row.english), row.english);
}
const engineReview = read("docs/localization/open5e-engine-prose-review.json");
assert.ok(engineReview.entries.length);
for (const original of review.entries) for (const source of original.sources) {
  const entry = { slug: source.id, name: source.name, documentSlug: source.file.split("/").at(-2), level: 0, school: "", classes: [], ritual: false, concentration: false, aliases: [], data: { [original.field]: original.english } };
  const transformed = servedSpellRow(entry).data[original.field];
  if (transformed === original.english) continue;
  assert.ok(engineReview.entries.some(row => row.sourceEnglishSha256 === original.englishSha256 && row.field === original.field && row.english === transformed), `An existing engine conversion needs its own complete reviewed display: ${source.name}/${original.field}`);
}
for (const row of engineReview.entries) {
  const original = review.entries.find(source => source.field === row.field && source.englishSha256 === row.sourceEnglishSha256);
  assert.ok(original, "Engine display translation must bind to an independently reviewed full raw field");
  assert.equal(hash(row.english), row.englishSha256);
  assert.deepEqual(quantities(row.russian), quantities(row.english), "Existing engine formulas and explanatory dice remain intact");
  assert.doesNotMatch(row.russian, /[A-Za-z]{2,}/);
  assert.ok(row.license && row.licensedSource);
  for (const source of row.sources) {
    assert.ok(original.sources.some(ref => ref.file === source.file && ref.id === source.id));
    const entry = { slug: source.id, name: source.name, documentSlug: source.file.split("/").at(-2), level: 0, school: "", classes: [], ritual: false, concentration: false, aliases: [], data: { [row.field]: original.english } };
    const snapshot = JSON.stringify(entry);
    const served = servedSpellRow(entry);
    assert.equal(served.data[row.field], row.english, "A changed engine conversion requires a new exact translation review");
    for (const locale of ["ru", "en", "fr"]) {
      assert.equal(displayRulesText(locale, served.data[row.field]), locale === "ru" ? row.russian : row.english);
      const described = describeContentEntry(served.data);
      const combined = `Метаданные\n\n${described}\n\nАвторская заметка`;
      // InfoDialog normalizes Markdown emphasis for every language.
      assert.ok(displayRulesText(locale, combined).includes(locale === "ru" ? row.russian : described));
    }
    assert.equal(JSON.stringify(entry), snapshot, "Localization and the existing conversion must not mutate the source");
    assert.equal(displayRulesText("ru", original.english), original.russian, "The separate raw A5E text keeps its own rules and translation");
  }
}
for (const row of read("docs/localization/open5e-spell-names-review.json").entries) {
  const generic = displayText("ru", row.english);
  const uiLabel = uiMessages[row.english];
  if (uiLabel && uiLabel !== row.russian) assert.equal(row.genericDisplay, false, "A spell/UI homonym needs a typed name, not a competing global label");
  if (row.genericDisplay !== false && generic !== row.english) for (const cls of ALL_CLASSES) {
    const feature = classFeatureName(cls.id, row.english, "ru");
    assert.equal(feature.toLowerCase(), generic.toLowerCase(), `Different class/spell meanings need a typed context, not a competing generic label: ${cls.id}/${row.english}`);
  }
  for (const source of row.sources) {
    const ref = { name: row.english, slug: source.id, source: "open5e" };
    const unchanged = JSON.stringify(ref);
    assert.equal(contentName("spells", ref, "ru"), source.russian ?? row.russian);
    assert.equal(contentName("spells", ref, "en"), row.english);
    assert.equal(JSON.stringify(ref), unchanged);
  }
  if (row.nameOnlyRussian) assert.equal(contentName("spells", row.english, "ru"), row.nameOnlyRussian, "A name without a source id must not invent source-specific lore");
  assert.equal(contentName("spells", { name: row.english, source: "homebrew" }, "ru"), row.english);
}
const resetReference = { kind: "spells", slug: "deepm_reset", name: "Reset" };
assert.equal(spellDisplayTitle("ru", "Reset", resetReference), "Сброс инициативы");
assert.equal(displayText("ru", "Reset"), "Сбросить", "A canonical spell title must not replace the unrelated Reset UI control");
assert.equal(spellDisplayTitle("ru", "Reset"), "Сбросить");
assert.equal(spellDisplayTitle("ru", "Reset", { ...resetReference, slug: "homebrew:reset" }), "Reset");
assert.equal(spellDisplayTitle("ru", "Reset", resetReference, true), "Reset");
assert.equal(spellDisplayTitle("ru", "Авторский заголовок", resetReference), "Авторский заголовок");
for (const locale of ["en", "fr"]) assert.equal(spellDisplayTitle(locale, "Reset", resetReference), "Reset");
const spell = name => review.entries.find(row => row.field === "desc" && row.sources.some(source => source.name === name));
for (const row of read("docs/localization/open5e-linked-creature-names-review.json").entries) {
  for (const locale of ["ru", "en", "fr"]) {
    const ref = { name: row.english, slug: row.slug, source: "open5e" };
    assert.equal(contentName("monsters", ref, locale), locale === "ru" ? row.russian : row.english);
    assert.equal(contentName("monsters", { ...ref, source: "homebrew" }, locale), row.english);
  }
  for (const field of row.spellFields) {
    const exact = review.entries.find(value => value.field === field.field && value.englishSha256 === field.englishSha256);
    assert.ok(exact, "A creature label must be tied to an exact reviewed source field");
    for (const label of field.russianLabels) assert.ok(exact.russian.includes(`[${label}](${row.referenceUrl})`));
    for (const label of field.russianProseMentions ?? []) assert.ok(exact.russian.includes(label), "An unlinked source reference still shares the canonical creature name");
  }
}
// Like-named source versions must not silently acquire rules from the book.
assert.doesNotMatch(spell("Acid Splash").russian, /видим/);
assert.match(spell("Call Lightning").russian, /100 футов прямо над вами/);
assert.match(spell("Color Spray").russian, /ослепляется до окончания заклинания/);
assert.doesNotMatch(spell("Contagion").russian, /отравлен/);
assert.match(spell("Phantasmal Killer").russian, /В начале каждого своего хода/);
assert.match(spell("Weird").russian, /В начале каждого своего хода/);
assert.doesNotMatch(spell("Simulacrum").russian, /конструкт/);
assert.doesNotMatch(spell("Sanctuary").russian, /или наносит урон другому существу/);
assert.match(spell("Prismatic Wall").russian, /Жезл отмены/);
assert.doesNotMatch(spell("Prismatic Wall").russian, /В описании заклинания больше нет/);
assert.match(spell("Legend Lore").russian, /Rudnogg/);
const awakened = spell("Awaken Object");
const tableRows = text => text.split("\n").filter(line => /^\|/.test(line)).slice(2).map(line => line.split("|").slice(1, -1).map(cell => cell.trim())).filter(cells => cells.some(Boolean));
const originalRows = tableRows(awakened.english);
const displayedRows = tableRows(awakened.russian);
assert.equal(displayedRows.length, 4);
const sizes = { T: "Крошечный", S: "Маленький", M: "Средний", L: "Большой" };
for (let n = 0; n < originalRows.length; n++) {
  assert.equal(displayedRows[n][0], sizes[originalRows[n][0]]);
  assert.equal(displayedRows[n].length, originalRows[n].length);
  for (let column = 1; column < originalRows[n].length; column++) {
    assert.deepEqual(quantities(displayedRows[n][column]), quantities(originalRows[n][column]), "Each size keeps its own HP, AC, attack and six ability scores");
    assert.deepEqual(displayedRows[n][column].match(/[+]\d+/g), originalRows[n][column].match(/[+]\d+/g), "Signed attack bonuses remain unchanged");
  }
}
const breath = spell("Dragon Breath");
const sourceBreaths = tableRows(breath.english), russianBreaths = tableRows(breath.russian);
assert.equal(sourceBreaths.length, 5);
assert.equal(russianBreaths.length, sourceBreaths.length);
const dragonColors = { Black: "Чёрный", Blue: "Синий", Green: "Зелёный", Red: "Красный", White: "Белый" };
const breathDamage = { acid: "кислотой", lightning: "электричеством", poison: "ядом", fire: "огнём", cold: "холодом" };
for (let n = 0; n < sourceBreaths.length; n++) {
  const original = sourceBreaths[n], russian = russianBreaths[n];
  assert.equal(russian[0], dragonColors[original[0]], "Each dragon color keeps its own row");
  assert.deepEqual(quantities(russian[1]), quantities(original[1]), "Each breath keeps its own area dimensions");
  assert.equal(russian[1].includes("Конус"), original[1].includes("cone"));
  const damage = original[2].match(/\b(acid|lightning|poison|fire|cold)\b/)?.[1];
  assert.ok(damage);
  assert.ok(russian[2].includes(breathDamage[damage]), "Breath damage types cannot be swapped between colors");
  assert.deepEqual(quantities(russian[2]), quantities(original[2]));
}
// A complete numeric multiset does not catch swapped table outcomes.
const alignment = spell("Fluctuating Alignment");
const originalAlignments = tableRows(alignment.english), russianAlignments = tableRows(alignment.russian);
const alignmentMessages = uiMessages;
assert.equal(originalAlignments.length, 9);
assert.equal(russianAlignments.length, originalAlignments.length);
for (let n = 0; n < originalAlignments.length; n++) {
  assert.equal(russianAlignments[n][0], originalAlignments[n][0], "Alignment roll intervals stay in their source rows");
  const name = originalAlignments[n][1];
  const label = name === "Neutral" ? "True Neutral" : name.replace(/\b\w/g, letter => letter.toUpperCase());
  assert.equal(russianAlignments[n][1], alignmentMessages[label], "Table and builder use the same alignment labels");
}
const randomDamage = review.entries.find(row => row.field === "higher_level" && row.sources.some(source => source.name === "Frenzied Bolt"));
const originalDamage = tableRows(randomDamage.english), russianDamage = tableRows(randomDamage.russian);
const damageTypes = { Acid: "Кислота", Cold: "Холод", Fire: "Огонь", Force: "Силовое поле", Lightning: "Электричество", Necrotic: "Некротическая энергия", Poision: "Яд", Psychic: "Психическая энергия", Radiant: "Излучение", Thunder: "Звук" };
assert.equal(originalDamage.length, 10);
assert.equal(russianDamage.length, originalDamage.length);
for (let n = 0; n < originalDamage.length; n++) {
  assert.equal(russianDamage[n][0], originalDamage[n][0]);
  assert.equal(russianDamage[n][1], damageTypes[originalDamage[n][1]], "Each d10 result keeps its own damage type, including the source's Poision typo");
}
const ray = spell("Prismatic Ray");
const rayRows = tableRows(ray.russian);
assert.equal(rayRows.length, 8);
const rayOutcomes = [
  ["1", "Красный", "8d10 урона огнём", "Ловкость"],
  ["2", "Оранжевый", "8d10 урона кислотой", "Ловкость"],
  ["3", "Жёлтый", "8d10 урона электричеством", "Ловкость"],
  ["4", "Зелёный", "Цель отравлена", "Телосложение"],
  ["5", "Синий", "Цель оглохла", "Телосложение"],
  ["6", "Индиго", "Цель испугана", "Мудрость"],
  ["7", "Фиолетовый", "Цель ошеломлена", "Телосложение"],
  ["8", "Переменчивый луч", "Цель ослеплена", "Телосложение"],
];
assert.deepEqual(rayRows, rayOutcomes, "Prismatic Ray keeps its own colors, damage, conditions and saves; Prismatic Spray rules do not replace it");
assert.match(ray.russian, /не причиняет дополнительного урона/);
const lovesick = spell("Lovesick");
const behaviorRows = tableRows(lovesick.russian);
assert.deepEqual(behaviorRows.map(row => row[0]), tableRows(lovesick.english).map(row => row[0]), "All six random behavior intervals remain in order");
assert.match(behaviorRows[1][1], /Рывок/);
assert.match(behaviorRows[1][1], /d8/);
assert.match(behaviorRows[2][1], /КД на 1/);
assert.match(behaviorRows[3][1], /захвата.*действием Атака/);
assert.match(behaviorRows[4][1], /рукопашную атаку/);
assert.match(spell("Pendulum").russian, /20, 1, 19, 2, 18, 3, 17, 4/, "The replacement d20 sequence cannot be reordered");
assert.match(spell("Pitfall").russian, /не имеет скорости полёта/);
assert.match(spell("Power Word Pain").russian, /4d10 урона силовым полем/);
assert.match(spell("Poisoned Volley").russian, /отравленными/);
const bookRu = read("src/lib/rulebook/srd-5.1-ru.json");
for (const [page, name] of [["shadow", "Strength Drain"], ["specter", "Life Drain"]]) {
  const title = displayText("ru", name);
  assert.ok(bookRu.pages.find(row => row.id === page).md.includes(`***${title}***`), "Stat block and compact ability label agree");
}
assert.match(spell("Gird the Spirit").russian, /не предотвращает урон/);
assert.match(spell("Gird the Spirit").russian, /Вытягиванию Силы/);
assert.match(spell("Gird the Spirit").russian, /Вытягиванию жизни/);
assert.match(spell("Frostbite").russian, /4d8/);
assert.match(spell("Frostbite").russian, /в третий раз/);
assert.doesNotMatch(spell("Frostbite").russian, /1d6/, "The level-five definition must not acquire the like-named cantrip's damage");
assert.match(spell("Exsanguinating Cloud").russian, /в начале вашего хода/);
assert.match(spell("Earworm Melody").russian, /провер/);
const benedictionSources = [
  ["deepm_benediction", "Благословение ангела"],
  ["spells-that-dont-suck_benediction", "Благословенное напутствие"],
];
for (const [slug, russian] of benedictionSources) {
  const ref = { name: "Benediction", slug, source: "open5e" };
  assert.equal(contentName("spells", ref, "ru"), russian);
  assert.notEqual(contentName("spells", ref, "ru"), contentName("spells", "Bless", "ru"));
  assert.equal(spellDisplayTitle("ru", "Benediction", { kind: "spells", slug, name: "Benediction" }), russian);
  for (const locale of ["en", "fr"]) assert.equal(contentName("spells", ref, locale), "Benediction");
}
assert.equal(contentName("spells", "Benediction", "ru"), "Благословение", "A historical name without its source retains a neutral label");
assert.notEqual(contentName("spells", "Accelerate", "ru"), contentName("spells", "Haste", "ru"));
assert.equal(contentName("spells", "Animate Ghoul", "ru"), "Оживление упыря");
assert.equal(contentName("monsters", "Ghoul", "ru"), "Упырь");
assert.equal(contentName("monsters", "Ghast", "ru"), "Вурдалак");
assert.equal(languageName("Void Speech", "ru"), "Речь Пустоты");
assert.notEqual(languageName("Void Speech", "ru"), languageName("Deep Speech", "ru"));
for (const locale of ["en", "fr"]) assert.equal(languageName("Void Speech", locale), "Void Speech");
assert.match(spell("Animate Ghoul").russian, /блоком характеристик упыря/);
const ghoulScaling = review.entries.find(row => row.field === "higher_level" && row.sources.some(source => source.name === "Animate Ghoul"));
assert.match(ghoulScaling.russian, /создаёт вурдалака/);
for (const row of read("docs/localization/undead-terminology-harmonization-review.json").entries) assert.doesNotMatch(row.russian, /\b(?:гуль|гуля|гулей|гули|гаст|гаста|гастов)\b/iu);
const spray = spell("Prismatic Spray").russian;
for (let n = 1; n <= 8; n++) assert.ok(spray.includes(`**${n}. `), "All eight numbered ray outcomes remain available");
assert.equal(displayRulesText("ru", "A player wrote this new spell themselves; it is not a catalog definition."), "A player wrote this new spell themselves; it is not a catalog definition.");
const mastiff = spell("Call Shadow Mastiff");
const linkedHtml = renderToStaticMarkup(createElement("div", null, renderRules(mastiff.english, "ru")));
assert.match(linkedHtml, /href="https:\/\/api\.open5e\.com\/monsters\/shadow-mastiff"/);
assert.match(linkedHtml, />теневого мастиффа<\/a>/);
assert.doesNotMatch(linkedHtml, /\[теневого мастиффа\]/, "A source reference displays its Russian label rather than raw Markdown and URL");
const unsafeHtml = renderToStaticMarkup(createElement("div", null, renderRules("[Авторская заметка](javascript:alert(1))", "ru")));
assert.doesNotMatch(unsafeHtml, /<a\b/, "Only HTTP/HTTPS source references become links");

// A numeric multiset alone cannot detect a reordered size/damage table,
// a changed action cost, or an ability score mistaken for its modifier.
const snowRows = tableRows(spell("Snow Boulder").russian);
assert.deepEqual(snowRows, [
  ["1", "Маленький", "1d6 дробящего"],
  ["2", "Средний", "2d6 дробящего"],
  ["3", "Большой", "4d6 дробящего"],
  ["4", "Огромный", "6d6 дробящего"],
]);
assert.match(spell("Snow Boulder").russian, /При попадании.*спасброске Ловкости/s);
assert.doesNotMatch(spell("Snow Boulder").russian, /половин/, "This source does not grant half damage on a successful save");
assert.match(spell("Shadow Puppets").russian, /Бонусным действием при наложении.*действием в последующие/s);
assert.match(spell("Shadow Blindness").russian, /врождённым тёмным зрением/);
assert.match(spell("Shadow Blindness").russian, /не действует на тёмное зрение, полученное от заклинания или магического предмета/);
assert.doesNotMatch(spell("Shadow Blindness").russian, /ослепл[её]н/, "Loss of innate darkvision is not the blinded condition");
assert.match(spell("Silhouette").russian, /Число существ.*значению вашего Интеллекта/);
assert.match(spell("Silhouette").russian, /фигуры в количестве, равном модификатору вашего Интеллекта/);
assert.match(spell("Storm of Wings").russian, /теряя действие, но сохраняя ячейку/);
assert.match(spell("Rune of Imprisonment").russian, /действие перемещения/, "The source's nonstandard move action is documented, not silently rewritten");
const violetStaff = spell("Staff of Violet Fire");
assert.match(violetStaff.russian, /один из трёх эффектов/);
assert.equal(violetStaff.russian.split("\n").filter(line => line.startsWith("* ")).length, 2);
assert.match(violetStaff.rationale, /missing third effect is not invented/, "The incomplete source is disclosed rather than completed with new rules");

const temporalRows = tableRows(spell("Time Vortex").russian);
assert.deepEqual(temporalRows.map(row => row[0]), ["1–2", "3–5", "6–8", "9–10"]);
assert.match(temporalRows[0][1], /Замедление/);
assert.match(temporalRows[1][1], /ошеломлённым/);
assert.match(temporalRows[2][1], /инициативы.*на 5.*в следующем раунде.*суммируются/s);
assert.match(temporalRows[3][1], /вдвое.*вверх.*5 футам/s);
assert.deepEqual(tableRows(spell("Timely Distraction").russian), [
  ["1", "Ослеплённый"], ["2", "Ошеломлённый"], ["3", "Оглохший"], ["4", "Сбитый с ног"],
]);
const transformation = review.entries.find(row => row.field === "higher_level" && row.sources.some(source => source.name === "Uncontrollable Transformation"));
const [mutationText, mutationDamage] = transformation.russian.split("## Вид урона");
const mutations = tableRows(mutationText), mutationTypes = tableRows(mutationDamage);
assert.equal(mutations.length, 10);
assert.deepEqual(mutations.map(row => row[0]), Array.from({ length: 10 }, (_, n) => String(n + 1)));
assert.match(mutations[2][1], /должны приземлиться/);
assert.match(mutations[5][1], /значению вашей Силы, умноженному на 20/);
assert.doesNotMatch(mutations[5][1], /модификатор/);
assert.match(mutations[9][1], /способность парить/);
assert.deepEqual(mutationTypes, ["Кислота", "Холод", "Огонь", "Силовое поле", "Электричество", "Некротическая энергия", "Яд", "Психическая энергия", "Излучение", "Звук"].map((type, n) => [String(n + 1), type]));
assert.match(spell("Tongue Tied").russian, /спасброске Мудрости/);
assert.match(spell("Tongue Tied").russian, /проверке Телосложения/);
assert.match(spell("Tongue Tied").russian, /действие существа тратится, но ячейка заклинания не расходуется/);
assert.match(spell("Thunderous Wave").russian, /Сама эта сила не причиняет урона/);
assert.match(spell("Thunderous Wave").russian, /5d6 дробящего.*15 футов.*2d6 дробящего/s);
assert.doesNotMatch(spell("Thunderous Wave").russian, /урона звуком/);
assert.notEqual(contentName("spells", "Thunderous Wave", "ru"), contentName("spells", "Thunderwave", "ru"));
assert.match(spell("Targeting Foreknowledge").russian, /Дополнительный урон.*не увеличивается при критическом попадании/);
assert.doesNotMatch(spell("Targeting Foreknowledge").russian, /натуральн/, "The source says attack roll, not natural d20 result");
const linkedCreatures = read("docs/localization/open5e-linked-creature-names-review.json").entries;
for (const [slug, type] of [["ghast-of-leng", "Aberration"], ["hound-of-tindalos", "Aberration"], ["nightgaunt", "Aberration"], ["shantak", "Monstrosity"]]) {
  const creature = linkedCreatures.find(row => row.slug === slug);
  assert.equal(creature.sourceIdentity.type, type);
  assert.equal(creature.sourceIdentity.file, "data/v1/cc/Monster.json");
}
assert.equal(monsterNames["ghast-of-leng"], "Гаст Ленга");
assert.notEqual(monsterNames["ghast-of-leng"], monsterNames.ghast, "The Creature Codex aberration is not the SRD undead Ghast");
for (const row of review.entries) {
  if (/\bPerception\b/.test(row.english)) {
    assert.doesNotMatch(row.russian, /Восприяти/, "Use the project's approved skill name consistently in every complete field");
    assert.match(row.russian, /Внимательност/);
  }
  if (/\bInvestigation\b/.test(row.english)) {
    assert.doesNotMatch(row.russian, /Расследован/, "The approved skill name is Анализ");
    assert.match(row.russian, /Анализ/);
  }
  if (/Ritual Focus/i.test(row.english)) {
    assert.match(row.russian, /[Рр]итуальное сосредоточение/);
    assert.doesNotMatch(row.russian, /[Рр]итуальный фокус/, "A spent ritual resource is distinct from a spellcasting focus item");
  }
}
const ghastPage = bookRu.pages.find(page => page.id === "ghast-ghoul");
assert.match(ghastPage.md, /\*\*\*Неподвластность изгнанию\*\*\*/);
assert.match(spell("Unholy Defiance").russian, /особенностью «Неподвластность изгнанию»/);
assert.equal(contentName("spells", { name: "Anchoring Rope (Reaction)", slug: "deepm_anchoring-rope-reaction", source: "open5e" }, "ru"), "Якорная верёвка (реакция)");

// Extended is a separate source, including flattened tables and mechanics
// that are absent or different in the compilation/SRD.
assert.deepEqual(tableRows(spell("Animate Construct").russian), [
  ["Крошечный", "15", "12", "+3, 1d4+4", "4", "16", "1-й"],
  ["Маленький", "25", "13", "+4, 1d8+2", "6", "14", "2-й"],
  ["Средний", "40", "14", "+5, 2d6+1", "10", "12", "3-й"],
  ["Большой", "50", "15", "+6, 2d10+2", "14", "10", "4-й"],
  ["Огромный", "80", "16", "+8, 2d12+4", "18", "8", "5-й"],
  ["Громадный", "100", "17", "+10, 4d8+6", "20", "6", "6-й"],
]);
assert.match(spell("Greater Ley Pulse").russian, /теряет иммунитет/);
assert.doesNotMatch(spell("Greater Ley Pulse").russian, /сопротивление/);
assert.match(spell("Lesser Ley Pulse").russian, /теряет сопротивление/);
assert.doesNotMatch(spell("Lesser Ley Pulse").russian, /иммунитет/);
assert.match(spell("Ley Energy Bolt").russian, /5d8 урона силовым полем/);
assert.doesNotMatch(spell("Ley Energy Bolt").russian, /урона электричеством/);
assert.match(spell("Mechanical Union").russian, /показатель опасности.*уровню в классе/s);
assert.match(spell("Imbue Spell").russian, /мгновенное время накладывания/);
assert.match(spell("Imbue Spell").rationale, /upstream anomaly is retained/);
assert.match(spell("Overclock").russian, /Атака \(только одна атака оружием\), Рывок, Отход, Скрыться или Использование предмета/);
assert.doesNotMatch(spell("Overclock").russian, /Засад|Свернуть карты/);
assert.match(spell("Power Word Restore").russian, /реакцией встать/);
assert.match(spell("Soothsayer's Shield").russian, /бонус \+4 к КД/);
assert.doesNotMatch(spell("Soothsayer's Shield").russian, /\+5/, "Do not substitute the SRD Shield rule");
assert.match(spell("Hellforging").rationale, /internally inconsistent/);
assert.match(spell("Summon Old One's Avatar").russian, /Каждый раунд.*спасброске Мудрости со Сл 15/s);
assert.match(spell("Summon Old One's Avatar").russian, /превышает значение вашей Мудрости/);
assert.match(spell("Summon Old One's Avatar").russian, /исчезает лишь через 1d6 раундов/);
assert.equal(languageName("Machine Speech", "ru"), "Машинная речь");
assert.equal(contentName("spells", "Machine Speech", "ru"), languageName("Machine Speech", "ru"));
for (const locale of ["en", "fr"]) assert.equal(languageName("Machine Speech", locale), "Machine Speech");
assert.equal(languageName("My world's own language", "ru"), "My world's own language");

// Compilation and Warlock are independent definitions. These checks protect
// the mechanics that a matching bag of numbers cannot distinguish.
const scalingFor = name => review.entries.find(row => row.field === "higher_level" && row.sources.some(source => source.name === name));
assert.equal(contentName("spells", { name: "Ambush", slug: "kp_ambush", source: "open5e" }, "ru"), "Засада");
assert.equal(uiMessages.Hide, "Скрыться", "The legacy action label remains separate from contextual interface controls");
const hideContexts = read("src/lib/i18n/ru.json").contexts.Hide;
assert.equal(hideContexts["table.hand.basic.name"], "Скрыться");
assert.equal(hideContexts["table.hand.hide.foldHide"], "Свернуть карты");
assert.match(spell("Curse of Formlessness").russian, /действием повторяет спасбросок.*отменяет штрафы.*до начала своего следующего хода/s);
assert.doesNotMatch(spell("Curse of Formlessness").russian, /при успехе.*проклятие оканчивается/s);
assert.match(spell("Jeweled Fissure").russian, /2d8 урона звуком и 2d8 колющего урона.*спасбросок Ловкости отменяет колющий урон/s);
assert.match(spell("Jeweled Fissure").russian, /проверке Силы со Сл 13.*При успехе.*1d8 колющего урона/s);
assert.match(spell("Lesser Ley Protection").russian, /10-футовый куб/);
assert.match(spell("Greater Ley Protection").russian, /20-футовый куб/);
assert.match(spell("Moon's Respite").russian, /При провале.*2d10 урона излучением за каждую степень теневой порчи.*снимает 1 степень.*при успехе.*половину.*снимает 2 степени/s);
assert.doesNotMatch(spell("Moon's Respite").russian, /истощен|скверн[аыу] Пустоты/i);
assert.match(spell("Reset Red Portal").russian, /Одиннадцат/);
assert.doesNotMatch(spell("Reset Red Portal").russian, /Девят/);
const selfishWishVariants = read("docs/localization/open5e-source-issues-review.json").issues.find(row => row.english === "Selfish Wish");
assert.deepEqual(selfishWishVariants.sources.map(row => row.file), ["v1/kp/Spell.json"]);
assert.ok(spell("Selfish Wish").sources.every(row => row.file === "v2/kobold-press/kp/Spell.json"), "A complete v2 field cannot approve the truncated v1 source");
assert.match(spell("Bombardment of Stings").russian, /спасбросок Ловкости/);
assert.match(spell("Bombardment of Stings").russian, /спасбросок Телосложения/);
assert.match(spell("Bombardment of Stings").russian, /колющего урона/);
assert.doesNotMatch(spell("Bombardment of Stings").russian, /урона ядом/);
assert.match(spell("Mind Maze").russian, /недееспособн/);
assert.doesNotMatch(spell("Mind Maze").russian, /ошеломлённ/, "A confused appearance is not the Stunned condition");
const hypnagogia = spell("Hypnagogia").russian;
assert.equal((hypnagogia.match(/^\*\*\*/gm) ?? []).length, 3);
assert.doesNotMatch(hypnagogia, /становится парализованным|состояние «парализованный»/, "Sleep Paralysis is an option title, not the Paralyzed condition");
assert.deepEqual(tableRows(hypnagogia).map(row => row[0]), ["1", "2", "3", "4"]);
assert.match(tableRows(hypnagogia)[0][1], /Рывок.*случайном направлении.*d8/s);
assert.match(tableRows(hypnagogia)[2][1], /одну рукопашную атаку/);
assert.match(hypnagogia.split("***Ложное пробуждение.***")[1], /Каждый раз, когда цель получает урон.*спасбросок Интеллекта/s);
const pratfall = spell("Pratfall").russian;
assert.equal((pratfall.match(/^- /gm) ?? []).length, 5);
assert.match(pratfall, /пассивная Внимательность уменьшается вдвое/);
assert.match(pratfall, /только один из этих эффектов/);
assert.doesNotMatch(pratfall, /сбито с ног|сбивается с ног|сбитым с ног/);
assert.match(spell("March of the Dead").russian, /конструкт/);
assert.match(spell("March of the Dead").rationale, /internally inconsistent/);
assert.match(spell("Mirror Realm").russian, /квадратных футов/);
assert.match(spell("Mirror Realm").russian, /куб/);
assert.match(spell("Mirror Realm").rationale, /square feet/i);
assert.match(spell("Putrescent Faerie Circle").russian, /диаметром 20 футов/);
assert.match(spell("Putrescent Faerie Circle").russian, /В начале каждого вашего хода.*4d8 урона некротической энергией/s);
assert.match(spell("Putrescent Faerie Circle").russian, /8d8 урона ядом/);
assert.match(spell("Putrescent Faerie Circle").russian, /окончить состояние «парализованный», но не состояние «отравленный»/);
assert.match(spell("Remove Insulation").russian, /спасброске Стойкости/);
assert.doesNotMatch(spell("Remove Insulation").russian, /Телосложения/);
assert.match(spell("Remove Insulation").rationale, /Fortitude/);
assert.match(spell("Rive").russian, /не родом с того плана.*3d6 урона психической энергией.*спасброске Телосложения/s);
assert.match(spell("Shadow Adaptation").russian, /значение Силы/);
assert.match(spell("Shadow Adaptation").russian, /максимум.*хитов/s);
assert.match(spell("Subliminal Aversion").russian, /попадают рукопашной атакой.*5 футов.*1d4 урона психической энергией/s);
assert.match(spell("Suppress Regeneration").russian, /по-прежнему может получать магическое лечение/);
assert.match(spell("Suppress Regeneration").russian, /В конце каждого своего хода.*спасбросок Телосложения/s);
assert.match(spell("Toxic Pollen").russian, /радиусом 10 футов/);
assert.match(spell("Toxic Pollen").russian, /каждое растение.*только один раз/);
assert.doesNotMatch(spell("Toxic Pollen").russian, /урона ядом/);
assert.match(spell("Who Goes There?").russian, /проверку Мудрости \(Внимательность\) против значения Мудрости.*Сл 10/s);
assert.match(spell("Zymurgic Aura").russian, /Максимум её хитов уменьшается на величину полученного урона/);
assert.match(spell("Shadow Tree").russian, /Повышенной чувствительностью к солнечному свету/);
assert.equal(monsterNames["shadow-beast"], "Теневой зверь");
assert.equal(monsterNames["manabane-scarab-swarm"], "Рой скарабеев — пожирателей магии");
assert.equal(linkedCreatures.find(row => row.slug === "shadow-beast").sourceIdentity.type, "Fey", "Beast in this proper name does not change the source creature type");
assert.equal(languageName("Umbral", "ru"), "Теневой язык");
for (const locale of ["en", "fr"]) assert.equal(languageName("Umbral", locale), "Umbral");
// These Open5e originals keep their own attribution and pre-2024 save rules.
assert.equal(contentName("spells", { name: "Eye bite", slug: "open5e_eye-bite", source: "open5e" }, "ru"), "Разящее око");
assert.match(spell("Eye bite").russian, /щёки покрываются прожилками тёмной энергии/);
assert.match(spell("Eye bite").russian, /Сон:.*бессознательной.*Паника:.*испугана.*Дурнота:.*с помехой/s);
assert.match(spell("Ray of Sickness").russian, /При попадании.*2d8 урона ядом.*спасбросок Телосложения.*При провале.*отравленной/s);
assert.match(scalingFor("Ray of Sickness").russian, /1d8/);

// Tome of Heroes adds formation, poison, terrain and transport rules; it
// does not replace similar SRD spells or ordinary equipment names.
assert.match(spell("Armored Formation").russian, /непрерывную группу/);
assert.match(spell("Armored Formation").russian, /Два существа.*\+2.*Четыре существа.*\+2.*1d6.*Шесть существ.*\+3.*2d6/s);
assert.match(spell("Battle Mind").russian, /видеть или слышать вас/);
assert.match(spell("Battle Mind").russian, /Три союзника.*видят и слышат вас/s);
assert.match(spell("Beast Within").russian, /безоружных ударов.*когти.*рубящий урон.*1d4.*укус.*колющий урон.*1d6/s);
assert.match(spell("Beast Within").russian, /не заражает ликантропией/);
assert.match(spell("Bloodlust").russian, /временных хитов/);
assert.match(spell("Bloodlust").russian, /одну степень истощения на 1 минуту/);
assert.match(spell("Blunted Edge").russian, /дважды бросить кости урона оружия и использовать меньшую сумму/);
assert.match(spell("Bolster Fortifications").russian, /порог урона 5.*уже есть порог урона.*увеличивается на 5/s);
assert.match(spell("Bolster Fortifications").russian, /не укрепляет.*мебель/s);
assert.match(scalingFor("Bound Haze").russian, /не требует концентрации/);
const butterflies = tableRows(spell("Butterfly Effect").russian);
assert.deepEqual(butterflies.map(row => row[0]), ["1", "2–6", "7–8", "9–10"]);
assert.match(butterflies[1][1], /не совершает действие/);
assert.doesNotMatch(butterflies[1][1], /ничего не делает|не перемещается/);
assert.match(spell("Butterfly Effect").russian, /спасброске Харизмы/);
assert.match(spell("Conjure Construct").russian, /показателем опасности 5/);
assert.match(spell("Conjure Construct").russian, /концентрация прерывается, конструкт не исчезает/);
assert.match(spell("Conjure Construct").russian, /исчезает через 1 час после призыва/);
assert.match(spell("Convey Inner Peace").russian, /Один раз.*продолжительный отдых за 4 часа.*от 8 часов/s);
assert.match(spell("Crown of Thorns").russian, /спасбросок Харизмы каждый раз.*2d6.*ячейка заклинания не расходуется/s);
assert.match(spell("Divine Retribution").russian, /спасброске Телосложения.*ошеломлённым/s);
assert.match(spell("Emerald Eyes").russian, /При успехе её разум.*в этот ход.*свободно.*во второй раз.*При успехе заклинание оканчивается/s);
assert.match(spell("Enchanted Bloom").russian, /получает урон.*новый спасбросок Харизмы/s);
assert.doesNotMatch(spell("Enchanted Bloom").russian, /при получении урона просыпается/);
assert.match(spell("Eruption").russian, /Раунд 2.*4d6 урона ядом.*2d6 урона ядом.*Раунд 3.*10d10 урона огнём.*5d10 урона огнём/s);
assert.match(spell("Eruption").russian, /Раунды 6–10.*увеличиваться на 10 футов каждый раунд/s);
assert.match(spell("Fuse Armor").russian, /действием совершить проверку Силы/);
assert.match(spell("Fuse Armor").russian, /конструкт.*спасброске Силы/s);
assert.match(spell("Gale").rationale, /instantaneous and no concentration/);
assert.match(spell("High Ground").russian, /Силы \(Атлетика\) или Ловкости \(Акробатика\)/);
assert.match(spell("High Ground").russian, /По усмотрению мастера/);
assert.match(spell("Iron Gut").russian, /не может получать пользу от.*магической пищи/s);
assert.match(spell("Iron Gut").russian, /зелья, действуют.*как обычно/);
assert.match(spell("Jagged Forcelance").russian, /независимо от результата.*до начала вашего следующего хода/s);
assert.match(spell("Jarring Growl").russian, /До начала своего следующего хода.*Запугивание.*до конца своего хода/s);
assert.doesNotMatch(spell("Jarring Growl").russian, /становится испуганным/);
assert.equal(contentName("spells", { name: "Lance", slug: "toh_lance", source: "open5e" }, "ru"), "Силовое копьё");
assert.equal(contentName("weapons", "Lance", "ru"), "Длинное копьё");
assert.equal(displayText("ru", "Lance"), "Пика", "A spell name cannot replace the existing generic weapon label");
assert.match(spell("Life Burst").russian, /запас уменьшается на 5 хитов/);
assert.match(spell("Life Burst").russian, /Если после этого остаются очки, вы восстанавливаете столько же хитов/);
assert.match(spell("Instant Armored Vehicle").russian, /скорость 90 футов.*скорость полёта 45 футов.*скорость 2 мили в час/s);
assert.match(spell("Instant Armored Vehicle").russian, /отказавшееся от отталкивания.*последствиям проваленного спасброска/s);
assert.match(spell("Invested Champion").russian, /существо в пределах 5 футов от вас атакует вашего подопечного/);
assert.match(spell("Magma Spray").russian, /диаметром 5 футов и высотой 5 футов/);
assert.match(spell("Magma Spray").russian, /входит в область в свой ход или заканчивает там свой ход/);
assert.match(spell("Martyr's Rally").russian, /видит и слышит вас/);
assert.match(spell("Martyr's Rally").russian, /Если вы восстанавливаете хиты, заклинание немедленно оканчивается/);
assert.match(spell("Muted Foe").russian, /оглохшей, получает иммунитет к урону звуком/);
assert.doesNotMatch(spell("Muted Foe").russian, /не может говорить/, "Losing verbal spell components does not impose a general speech prohibition");
assert.match(spell("Never Surrender").russian, /не теряет сознание.*спасброски от смерти.*в конце своего следующего хода.*с помехой/s);
assert.match(spell("Never Surrender").russian, /удвоенного максимума её хитов/);
assert.match(spell("Outmaneuver").russian, /провоцированную атаку союзника: она происходит до его эффектов/);
assert.equal(contentName("spells", { name: "Pincer", slug: "toh_pincer", source: "open5e" }, "ru"), "Звуковые клещи");
assert.equal(displayText("ru", "Pincer"), "Клешня", "A creature's pincer attack does not become the like-named spell");
assert.match(spell("Piper's Lure").russian, /Если очарованное существо атаковано, заклинание немедленно оканчивается/);
assert.match(spell("Portal Trap").russian, /5 квадратных футов/);
assert.match(spell("Portal Trap").russian, /спасброске Мудрости/);
assert.match(spell("Portal Trap").russian, /проверке Интеллекта \(Анализ\)/);
assert.match(spell("Portal Jaunt").russian, /включая других существ, согласных или несогласных/);
assert.match(spell("Power Word Fling").russian, /существо, в которое она врезалась.*спасброске Силы.*сбивается с ног/s);
assert.match(spell("Power Word Fling").russian, /вновь отбросить то же существо/);
assert.match(spell("Rebounding Bolt").russian, /Каждая следующая цель.*от предыдущей.*не может перескочить к цели, которую уже затронул/s);
assert.match(spell("Sacrifice Pawn").russian, /опускаются до 0/);
assert.match(spell("Sacrifice Pawn").russian, /его показателю опасности, если у него нет уровня/);
assert.match(spell("Safe Transposition").russian, /меньше половины максимума хитов/);
assert.match(spell("Safe Transposition").russian, /спровоцировавший заклинание бросок атаки сравнивается с вашим КД/);
assert.match(spell("Shocking Volley").russian, /урона электричеством и становится недееспособным/);
assert.doesNotMatch(spell("Shocking Volley").russian, /ошеломлённым|парализованным/);
assert.match(spell("Spiked Barricade").russian, /концентрацию.*всё время.*постоянными и не могут быть рассеяны/s);
assert.match(spell("Spite").russian, /1 единицу колющего урона/);
assert.match(spell("Stone Aegis").russian, /5 временных хитов и бонус \+2/);
assert.match(spell("Stone Fetch").russian, /действие Уклонение или Скрыться/);
assert.doesNotMatch(spell("Stone Fetch").russian, /Засад|Свернуть карты/);
assert.match(spell("Stone Fetch").russian, /Двойник не может атаковать/);
assert.match(spell("Stone Fetch").russian, /4d10 рубящего урона/);
assert.match(spell("Toadstool Ring").russian, /один о прошлом, один о настоящем и один о будущем/);
assert.match(spell("Toothless Beast").russian, /дважды бросать кости урона.*меньшую сумму/s);
assert.doesNotMatch(spell("Toothless Beast").russian, /броски атаки с помехой/);
assert.match(spell("Trollish Charge").russian, /дважды бросить кости урона этой атаки и использовать большую сумму/);
assert.match(spell("Vine Carpet").russian, /полным укрытием.*укрытие на три четверти/s);
assert.match(spell("War Horn").russian, /Временные хиты сохраняются 1 час/);
assert.match(spell("Wild Hunt").russian, /спасброски Силы или Ловкости, по своему выбору/);
assert.doesNotMatch(spell("Wild Hunt").russian, /спасброски Силы и Ловкости/);

// Spells That Don't Suck deliberately changes several core definitions.
// HTML table formatting must not hide a number or swap a weather outcome.
assert.equal((spell("Adaptation").russian.match(/^- /gm) ?? []).length, 5);
assert.match(spell("Adaptation").russian, /пятикратному значению Силы/);
assert.match(spell("Adaptation").russian, /реакцией вычесть до 100 футов/);
assert.match(spell("Animal Ally").russian, /бонус мастерства ко всем своим проверкам характеристик/);
assert.match(spell("Animal Ally").russian, /с начала своего предыдущего хода/);
assert.match(spell("Animal Transformation").russian, /спасбросок Харизмы/);
assert.match(spell("Animal Transformation").russian, /не больше 4/);
assert.doesNotMatch(spell("Animal Transformation").russian, /спасбросок Мудрости|временных хитов/);
assert.match(spell("Arcane Shelter").russian, /Большое существо занимает.*четыре Средних/s);
assert.match(spell("Arcane Shelter").russian, /расходуя 25 футов перемещения/);
assert.match(spell("Arcane Wall").russian, /Каждая панель обладает КД 15 и 100 хитами/);
const weather = spell("Alter Weather");
const sourceWeatherTables = [...weather.english.matchAll(/<table>([\s\S]*?)<\/table>/g)].map(match => [...match[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].slice(1).map(row => [...row[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/g)].map(cell => cell[1].trim())));
const russianWeatherTables = ["Осадки", "Температура", "Ветер"].map(heading => tableRows(weather.russian.split(`## ${heading}\n`)[1].split("\n## ")[0]));
assert.deepEqual(sourceWeatherTables.map(rows => rows.length), [5, 7, 5]);
assert.deepEqual(russianWeatherTables.map(rows => rows.length), [5, 7, 5]);
for (let table = 0; table < sourceWeatherTables.length; table++) {
  for (let row = 0; row < sourceWeatherTables[table].length; row++) {
    const english = sourceWeatherTables[table][row], russian = russianWeatherTables[table][row];
    assert.equal(russian[0], english[0], "Each weather stage stays in its own row");
    assert.deepEqual(quantities(russian[2]), quantities(english[2]), "Each weather outcome keeps its own distances and save DC");
  }
}
assert.match(russianWeatherTables[0][2][2], /солнечного света/);
assert.match(russianWeatherTables[0][3][2], /60 футов слегка заслонены/);
assert.match(russianWeatherTables[0][4][2], /30 футов сильно заслонены/);
assert.match(russianWeatherTables[1][1][2], /спасброски Телосложения.*кроме.*погодных/s);
assert.match(russianWeatherTables[1][5][2], /проверки Ловкости/);
assert.doesNotMatch(russianWeatherTables[1][5][2], /спасброски/);
assert.match(russianWeatherTables[2][3][2], /сопротивлением урону от дальнобойных атак/);
assert.match(russianWeatherTables[2][4][2], /атаки невозможны.*против ветра.*вдвое/s);
assert.match(spell("Arcanist's Sword").russian, /модификатор вашей базовой характеристики заклинаний/);
assert.doesNotMatch(spell("Arcanist's Sword").russian.split("**Вращение.**")[1], /модификатор/, "The Whirl option does not inherit the Attack/Guard damage modifier");
assert.equal((spell("Beast Perception").russian.match(/^- /gm) ?? []).length, 7);
assert.match(spell("Beast Perception").russian, /слепое зрение в пределах 10 футов.*писк.*60 футов/s);
assert.match(spell("Befriend Beast").russian, /значением Интеллекта 4 или выше/);
assert.match(spell("Befriend Beast").russian, /1 милю в час пешком или 2 мили в час/);
assert.doesNotMatch(spell("Befriend").russian, /очарованн|спасбросок/, "Befriend gives specified social-check advantage, not a new Charmed condition/save");
assert.match(spell("Befriend").russian, /Убеждение.*Обман.*становится враждебной/s);
const bewildered = tableRows(spell("Bewilder").russian);
assert.deepEqual(bewildered.map(row => row[0]), ["1", "2", "3", "4"]);
assert.match(bewildered[0][1], /ошеломлённым/);
assert.match(bewildered[1][1], /всех остальных существ врагами/);
assert.match(bewildered[2][1], /испуганным.*которых видит/s);
assert.match(bewildered[3][1], /роняет всё оружие и предметы/);
assert.match(spell("Black Ice").russian, /Среднего размера или меньше.*сбивается с ног/s);
assert.match(spell("Blazing Blade").russian, /1d6 урона огнём и 1d6 урона излучением/);
assert.match(spell("Blazing Blade").russian, /Владелец оружия.*бонусным действием.*спасбросок Ловкости.*спасбросок Мудрости/s);
for (const heading of ["_**Sunfire Swipe.**_", "**_Sunfire Swipe._**", "***Sunfire Swipe.***"]) {
  const source = spell("Blazing Blade").english.replace("_**Sunfire Swipe.**_", heading);
  const framed = `Авторская заметка\n\n${source}\n\nКонец заметки`;
  const displayed = displayRulesText("ru", framed);
  assert.ok(displayed.includes(spell("Blazing Blade").russian), "Equivalent normalised trait headings retain the COMPLETE reviewed definition inside a larger dialog");
  assert.ok(displayed.startsWith("Авторская заметка") && displayed.endsWith("Конец заметки"));
}
assert.match(spell("Brilliance").russian, /не является солнечным/);
assert.match(spell("Burst of Flame").russian, /немагическом пламени/);
assert.match(spell("Burst of Flame").russian, /радиус увеличивается до 20 футов/);
assert.match(spell("Burst of Flame").russian, /урон увеличивается до 4d6/);
assert.match(spell("Burst of Flame").russian, /радиус составляет 30 футов/);
assert.match(spell("Caustic Quarrel").russian, /6d4 урона кислотой.*действием стереть.*в конце своего следующего хода.*4d4/s);
assert.match(spell("Captivate").rationale, /no base numerical radius/);
assert.match(spell("Circle of Protection").russian, /показателем опасности 5 или ниже/);
assert.match(scalingFor("Circle of Protection").russian, /ограничение показателя опасности.*отсутствует/);
assert.match(spell("Cold Snap").russian, /спасбросок Телосложения.*до начала вашего следующего хода/s);
assert.match(spell("Command Beast").russian, /показателем опасности 4 или выше/);
assert.doesNotMatch(spell("Command Beast").russian, /Интеллекта 4/);
assert.match(spell("Command Beast").russian, /любая его реакция требует.*потратили свою реакцию/s);
assert.match(scalingFor("Command Beast").russian, /ограничение показателя опасности цели отсутствует/);
const minorFiends = spell("Conjure Minor Fiends");
assert.deepEqual(tableRows(minorFiends.russian), [["16 (+3)", "14 (+2)", "16 (+3)", "8 (-1)", "14 (+2)", "8 (-1)"]], "The six summoned-fiend ability scores retain their columns and signed modifiers");
assert.match(minorFiends.russian, /теряете концентрацию.*не исчезают.*становятся враждебны/s);
assert.match(minorFiends.russian, /спасбросок Харизмы против Сл спасброска от ваших заклинаний/);
assert.match(minorFiends.russian, /Мультиатака.*две атаки.*только одна.*Желчью Бездны/s);
assert.equal((minorFiends.russian.match(/^- [1-4]:/gm) ?? []).length, 4);
const corpsePuppets = spell("Corpse Puppets");
const corpseForms = scalingFor("Corpse Puppets").russian;
assert.match(corpsePuppets.russian, /показателем опасности 1\/4 или выше/);
for (const [heading, expected] of [
  ["Скелет", ["12 (+1)", "16 (+3)", "12 (+1)", "6 (-2)", "8 (-1)", "5 (-3)"]],
  ["Зомби", ["14 (+2)", "6 (-2)", "16 (+3)", "6 (-2)", "8 (-1)", "5 (-3)"]],
]) {
  assert.deepEqual(tableRows(corpseForms.split(`### ${heading}\n`)[1].split("\n### ")[0]), [expected], "Each corpse form retains its own ordered statistics");
}
assert.match(corpseForms, /Сл, равной полученному урону/);
assert.doesNotMatch(corpseForms, /5 \+ полученный урон/);
const reanimatedForms = scalingFor("Reanimation").russian;
assert.match(reanimatedForms, /Сл, равной 5 \+ полученный урон/);
assert.match(reanimatedForms, /Ловкость становится равной 6, если была выше/);
assert.match(reanimatedForms, /Сила становится равной 13, если была ниже/);
assert.match(spell("Reanimation").russian, /выждать 24 часа.*создавать следующего/s);
assert.match(spell("Deflect").russian, /КД не может превысить 21/);
assert.match(spell("Death Ray").russian, /при промахе.*половину/s);
assert.match(spell("Eldritch Armor").russian, /эти временные хиты/);
assert.match(spell("Eldritch Rift").russian, /При успехе.*с помехой провоцированные атаки/s);
assert.match(spell("Erudition").russian, /уже есть Компетентность.*с преимуществом.*один раз перебросить одну из костей/s);
for (const term of read("docs/localization/rpg-glossary-ru.json").entries.filter(row => row.sourceField)) {
  const source = term.sourceField;
  const definition = review.entries.find(row => row.field === source.field && row.englishSha256 === source.englishSha256 && row.sources.some(ref => ref.file === source.file && ref.id === source.id));
  assert.ok(definition, "Each inline creature/action term is tied to an exact approved source field");
  assert.ok(definition.english.toLowerCase().includes(term.english.toLowerCase()));
  assert.ok(definition.russian.toLowerCase().includes(term.russian.toLowerCase()));
  if (term.context) assert.equal(translateContext("ru", term.english, term.context), term.russian);
}
assert.equal(contentName("weapons", "Maul", "ru"), "Молот");
assert.equal(translateContext("ru", "Maul", "spell.summon-animal-spirit.action.maul"), "Растерзание", "The summoned animal attack must not become a hammer");
assert.equal(translateContext("ru", "Proficiency", "statblock.proficiency"), "Бонус мастерства");
for (const locale of ["en", "fr"]) {
  assert.equal(translateContext(locale, "Maul", "spell.summon-animal-spirit.action.maul"), "Maul");
  assert.equal(translateContext(locale, "Proficiency", "statblock.proficiency"), "Proficiency");
}
for (const name of ["Summon Animal Spirit", "Summon Golem", "Summon Grave Spirit"]) {
  const field = scalingFor(name);
  assert.deepEqual(tableRows(field.russian), tableRows(field.english), "All six ability scores and signed modifiers stay in their original columns");
  assert.match(field.russian, /половине уровня этого заклинания с округлением в меньшую сторону/);
}
assert.match(scalingFor("Summon Animal Spirit").russian, /меньше хитов, чем их максимум/);
assert.doesNotMatch(scalingFor("Summon Golem").russian, /восстанавливает.*хиты/s, "Immunity must not acquire the ordinary golem's absorption/healing trait");
assert.match(scalingFor("Summon Golem").russian, /Только одна.*Ядовитым газом/s);
assert.match(scalingFor("Summon Grave Spirit").russian, /Смертельный холод.*урона некротической энергией/s);
assert.doesNotMatch(scalingFor("Summon Grave Spirit").russian, /эльф/iu, "The spirit must not inherit the ordinary ghoul's elf exception");
const linkedMind = spell("Mind Link");
assert.deepEqual(tableRows(linkedMind.russian).map(row => row[1]), tableRows(linkedMind.english).map(row => row[1]), "Each familiarity/location modifier keeps its sign and row");
const randomDamageNames = { Acid: "Кислота", Cold: "Холод", Fire: "Огонь", Force: "Силовое поле", Lightning: "Электричество", Poison: "Яд", Psychic: "Психическая энергия", Thunder: "Звук", Multiple: "Несколько типов" };
for (const name of ["Prismatic Bolt", "Scintillant Blast"]) {
  const field = spell(name);
  const allSourceRows = field.english.split("\n").filter(line => /^\|/.test(line));
  const original = (name === "Prismatic Bolt" ? allSourceRows : allSourceRows.slice(2)).map(line => line.split("|").slice(1, -1).map(cell => cell.trim()));
  const translated = tableRows(field.russian);
  assert.equal(translated.length, 8, "An upstream table without a header still has eight outcomes");
  for (let n = 0; n < original.length; n++) {
    assert.equal(translated[n][0], original[n][0]);
    assert.equal(translated[n][1], randomDamageNames[original[n][1]]);
    assert.deepEqual(quantities(translated[n][2]), quantities(original[n][2]), "Damage, delayed damage and distances stay in their own outcome");
  }
}
for (const [name, reference, canonical, inflected] of [
  ["Inflict Disease", "Heal", "Полное исцеление", "Полное исцеление"],
  ["Mind Link", "Major Image", "Образ", "Образ"],
  ["Shatter Mind", "Heal", "Полное исцеление", "Полного исцеления"],
  ["Synaptic Shockwave", "Mass Heal", "Множественное полное исцеление", "Множественное полное исцеление"],
  ["Thought Wisp", "Modify Memory", "Изменение памяти", "Изменении памяти"],
]) {
  assert.equal(contentName("spells", reference, "ru"), canonical);
  assert.ok(spell(name).russian.includes(inflected), "Spell references must agree with the shared glossary in their grammatical case");
}
assert.equal(contentName("spells", "Rejuvenation", "ru"), "Омоложение");
assert.notEqual(displayText("ru", "Rejuvenation"), "Омоложение", "A typed healing spell title must not rename a lich's unrelated trait");
const a5e = (name, field = "desc") => {
  const row = review.entries.find(row => row.field === field && row.sources.some(source => source.name === name && source.file === "v2/en-publishing/a5e-ag/Spell.json"));
  assert.ok(row, `A5E needs its own complete field: ${name}/${field}`);
  assert.ok(row.sources.some(source => source.name === name && source.file === "v1/a5e/Spell.json"), "Identical A5E v1/v2 fields share an exact-text translation");
  return row.russian;
};
assert.match(a5e("Acid Arrow"), /периодического урона.*1 раунд/s);
assert.doesNotMatch(a5e("Aid"), /временн.*хит/);
assert.match(a5e("Air Wave"), /рукопашную атаку оружием/);
assert.match(a5e("Arcane Hand"), /спасбросок Силы против Сл манёвров/);
assert.doesNotMatch(a5e("Arcane Hand"), /проверку Силы/, "A5E's maneuver save is not an opposed SRD ability check");
assert.match(a5e("Arcane Hand", "higher_level"), /«Ударить».*2к8.*«Схватить».*2к6/s);
assert.match(a5e("Aspect of the Moon"), /проверки Внимательности с преимуществом/);
assert.match(a5e("Battlecry Ballad"), /Потратьте и бросьте кость Вдохновения барда/);
assert.match(a5e("Battlecry Ballad"), /с помощью своей заклинательной фокусировки/, "The source restricts focus casting, not every other spell");
assert.match(a5e("Banishment"), /штрафом −1 за каждый раунд/);
assert.match(a5e("Banishment", "higher_level"), /1 раунд/);
assert.doesNotMatch(a5e("Banishment", "higher_level"), /дополнительн.*существ/, "A5E improves duration rather than the number of targets");
assert.match(a5e("Bestow Curse"), /если он слабее приведённых вариантов/);
assert.doesNotMatch(a5e("Bestow Curse", "higher_level"), /9-го/, "The absent SRD permanent-curse clause must not be supplied from another version");
assert.match(a5e("Black Tentacles"), /впервые за свой ход/);
assert.match(a5e("Blade Barrier"), /впервые за ход/);
assert.match(a5e("Calculate"), /кость экспертности для проверок Инженерии/);
assert.doesNotMatch(a5e("Calculate"), /1[кd]4/, "Do not add a die size absent from the complete source field");
assert.match(a5e("Burning Hands"), /которые никто не носит и не несёт/);
assert.doesNotMatch(a5e("Burning Hands"), /ничейн/, "Unattended does not mean unowned");
assert.equal(contentName("spells", "Darkness", "ru"), "Тьма");
assert.equal(displayText("ru", "Darkness"), "Темнота", "The spell must not rename the unrelated darkness UI label");
assert.match(a5e("Comprehend Languages"), /бонус \+10 к проверкам Проницательности/);
assert.deepEqual(quantities(a5e("Comprehend Languages")), ["10", "15", "20", "25", "30"]);
assert.match(a5e("Counterspell"), /2-го уровня или ниже/);
assert.match(a5e("Counterspell"), /существо может реакцией/);
assert.match(a5e("Counterspell"), /не превышает половины уровня исходной ячейки/);
assert.match(a5e("Counterspell", "higher_level"), /состязание проверок/);
assert.match(a5e("Contagion"), /При попадании вы заражаете цель/);
assert.match(a5e("Contagion"), /Мучительный кашель.*Она потрясена.*Слизистая погибель.*ошеломлённой/s);
assert.doesNotMatch(a5e("Contagion"), /становится отравленной/, "Do not import a different edition's delayed disease stage");
assert.match(a5e("Contact Other Plane"), /четыре степени душевного истощения/);
assert.match(a5e("Create Undead"), /превращая их в упырей/);
assert.match(a5e("Create Undead", "higher_level"), /2 вурдалаков или умертвий/);
assert.match(a5e("Create Food and Water"), /3 единицы припасов/);
assert.doesNotMatch(a5e("Create Food and Water"), /45|30 галлон/);
const commandHeadings = [...a5e("Command").matchAll(/^\* \*\*([^:]+):\*\*/gm)].map(match => match[1]);
assert.equal(commandHeadings.length, 5);
for (const heading of commandHeadings) for (const command of heading.split("/")) {
  assert.match(command, /^[А-Яа-яЁё]+$/, "Every Command example must remain one word in Russian");
}
assert.match(a5e("Divine Word"), /Меньше 50 хитов.*Меньше 40 хитов.*Меньше 30 хитов.*Меньше 20 хитов/s);
assert.doesNotMatch(a5e("Divine Word"), /или меньше/, "The A5E hit-point thresholds are strict inequalities");
for (const name of ["Dominate Beast", "Dominate Monster", "Dominate Person"]) {
  assert.match(a5e(name), /Для приказов не требуется действий/);
  assert.match(a5e(name), /должны потратить и свою реакцию/);
  assert.match(a5e(name), /Каждый раз, когда цель получает урон/);
}
assert.match(a5e("Dream"), /физического или душевного истощения/);
assert.doesNotMatch(a5e("Dream"), /3[кd]6/, "A5E nightmare exhaustion is not SRD psychic damage");
const catGrace = a5e("Enhance Ability").split("**Кошачья грация:**")[1].split("\n")[0];
assert.match(catGrace, /уменьшается на 10/);
assert.doesNotMatch(catGrace, /20 футов/, "Do not substitute SRD's fall-distance threshold for A5E's damage reduction");
assert.match(a5e("Enhance Ability"), /проверки с использованием игровых наборов/);
assert.match(a5e("Enlarge/Reduce", "higher_level"), /вес — в двадцать раз/);
assert.doesNotMatch(a5e("Enlarge/Reduce", "higher_level"), /шестьдесят четыре|64/, "Do not mathematically repair the source's stated weight multiplier");
assert.match(a5e("Earth Barrier"), /\+5 к КД, спасброскам Ловкости и проверкам характеристик/);
assert.match(a5e("Eldritch Cube"), /впервые за свой ход/);
assert.match(a5e("Eldritch Cube"), /нельзя провести куб сквозь других существ/);
assert.match(a5e("Eyebite"), /которое видите вы и которое видит вас/);
assert.match(a5e("Disguise Self"), /проверку Анализа/);
assert.deepEqual(quantities(a5e("Detect Thoughts", "higher_level")), ["1", "10", "1000", "5", "7", "9"]);
assert.match(a5e("Fireball"), /6к6 урона огнём/);
assert.doesNotMatch(a5e("Fireball"), /8[кd]6/, "A5E Fireball must not receive SRD's damage");
assert.match(bookRu.pages.find(page => page.id === "fireball").md, /8[кd]6/, "The original SRD Fireball keeps its own damage");
assert.match(a5e("Fire Shield"), /Холодный щит:.*сопротивление урону огнём.*2к8 урона холодом/s);
assert.match(a5e("Fire Shield"), /Тёплый щит:.*сопротивление урону холодом.*2к8 урона огнём/s);
assert.match(a5e("Flesh to Stone"), /замедленной до конца своего следующего хода/);
assert.match(a5e("Flesh to Stone"), /совершает второй спасбросок/);
assert.doesNotMatch(a5e("Flesh to Stone"), /три успешн|трёх успех|три провал/);
assert.match(a5e("Find Familiar"), /не может совершать действие Атака/);
assert.doesNotMatch(a5e("Find Familiar"), /не может атаковать/, "The source prohibits the Attack action, not every possible attack granted by another feature");
assert.match(a5e("Feeblemind"), /_Высшее восстановление_, _Полное исцеление_ или _Исполнение желаний_/);
assert.match(a5e("Forcecage"), /не менее 25 урона силовым полем за один раз/);
assert.match(a5e("Forcecage"), /ячейки 8-го уровня или выше/);
assert.match(a5e("Goodberry"), /2к4 ягоды/);
assert.match(a5e("Goodberry"), /не питательны и не утоляют голод/);
assert.match(a5e("Greater Restoration"), /одну степень физического истощения.*одну степень душевного истощения/s);
assert.match(a5e("Heart of Dis"), /до начала вашего следующего хода/);
assert.doesNotMatch(a5e("Heart of Dis"), /до начала своего следующего хода/, "The fear expiry is tied to the caster, not the affected creature");
assert.match(a5e("Haste"), /Скрыться/);
assert.doesNotMatch(a5e("Haste"), /Свернуть|Засада/, "Hide in the spell is a game action");
assert.match(a5e("Heroes' Feast"), /спасбросок против любой действующей на него болезни или яда/);
assert.match(a5e("Heroes' Feast"), /сопротивление урону/);
assert.doesNotMatch(a5e("Heroes' Feast"), /иммунитет/, "Do not substitute the SRD feast's stronger protections");
for (const name of ["Incendiary Cloud", "Insect Plague"]) {
  assert.match(a5e(name), /заканчивает в ней свой ход/);
  assert.doesNotMatch(a5e(name), /начинает в ней свой ход/, "These A5E clouds trigger at the end of a turn");
}
assert.match(a5e("Inescapable Malady"), /позволяют ей совершить спасбросок Телосложения против болезни/);
assert.match(a5e("Infernal Weapon"), /двумя руками/);
assert.match(a5e("Infernal Weapon"), /рукопашную атаку заклинанием/);
assert.match(a5e("Infernal Weapon"), /2к6 периодического урона огнём/);
assert.match(a5e("Infernal Weapon"), /немедленно умирает/);
assert.match(a5e("Invigorated Strikes"), /безоружным ударом или природным оружием/);
assert.match(a5e("Irresistible Dance"), /броски атаки и спасброски с помехой/);
assert.doesNotMatch(a5e("Irresistible Dance"), /спасброски Ловкости/, "A5E affects every save, not just the SRD Dexterity saves");
assert.match(a5e("Jump"), /15 футов по вертикали и на 30 футов по горизонтали/);
assert.doesNotMatch(a5e("Jump"), /утраива|втрое/, "A5E uses fixed additions, not the SRD multiplier");
assert.match(a5e("Knock"), /все ловушки на объекте автоматически срабатывают/);
assert.match(a5e("Knock", "higher_level"), /выше 3-го/);
assert.match(a5e("Legend Lore", "higher_level"), /проверку Анализа/);
assert.match(a5e("Lemure Transformation"), /до начала своего следующего хода/);
assert.match(a5e("Lemure Transformation"), /скорость становится равной 20 футам/);
assert.match(a5e("Levitate", "higher_level"), /5-го уровня.*по своему желанию.*7-го уровня.*1 часа.*не требует концентрации/s);
assert.equal(contentName("spells", "Jump", "ru"), "Прыжок");
assert.equal(contentName("spells", "Light", "ru"), "Свет");
assert.notEqual(displayText("ru", "Jump"), "Прыжок", "A spell title must not rename the Jump interface action");
assert.notEqual(displayText("ru", "Light"), "Свет", "A spell title must not rename the lighting interface label");
assert.match(a5e("Lightning Bolt"), /достаточно урона, чтобы пробить/);
assert.match(a5e("Mage Armor", "higher_level"), /5 временных хитов/);
assert.match(a5e("Magic Jar"), /культурные черты и классовые умения/);
assert.doesNotMatch(a5e("Magic Jar"), /расовые черты/, "A5E cultural traits are not SRD racial traits");
assert.match(a5e("Magnificent Mansion"), /пятидесяти кубов с ребром 10 футов/);
assert.match(a5e("Magnificent Mansion"), /Припасами.*5 × ваш бонус мастерства/);
assert.match(a5e("Major Image"), /Проверка Анализа/);
assert.match(a5e("Mass Heal"), /суммарно до 700 хитов/);
assert.match(a5e("Mass Heal"), /следующей минуты.*бонусным действием.*неиспользованными хиты/s);
assert.match(a5e("Maze"), /спасбросок Интеллекта/);
assert.doesNotMatch(a5e("Maze"), /проверку Интеллекта/, "A5E escapes by a saving throw, unlike SRD 2014");
assert.match(a5e("Mending"), /меньше 1 фута по каждому измерению/);
assert.match(a5e("Mending"), /кость экспертности при проверках обслуживания/);
assert.match(a5e("Mental Grip"), /проверку концентрации против его Сл манёвров/);
assert.doesNotMatch(a5e("Mental Grip"), /спасбросок Телосложения/, "Do not substitute the usual concentration save for this source's check");
assert.match(a5e("Meteor Swarm"), /14к6 урона огнём и 14к6 дробящего урона/);
assert.match(a5e("Mirage Arcane"), /истинным зрением.*не обладают иммунитетом/s);
assert.match(a5e("Mislead"), /Невидимость оканчивается, когда вы накладываете заклинание/);
assert.match(a5e("Modify Memory"), /проверке Убеждения.*с помехой.*неопровержимого доказательства/s);
assert.match(a5e("Moonbeam"), /начинает в ней свой ход/);
assert.match(a5e("Pass Without Trace"), /преимущество и кость экспертности/);
assert.doesNotMatch(a5e("Pass Without Trace"), /\+10/, "The A5E benefits must not become the SRD flat bonus");
assert.match(a5e("Pestilence"), /впервые за свой ход/);
assert.match(a5e("Pestilence", "higher_level"), /5-го уровня.*10-го уровня.*15-го уровня/);
assert.match(a5e("Phantasmal Killer"), /первоначальном спасброске.*половину урона/);
assert.match(a5e("Phantom Steed"), /получает урон.*мгновенно.*развеиваете.*1 минуту/s);
assert.match(a5e("Plane Shift"), /спасбросок Харизмы и при провале/);
assert.match(a5e("Plane Shift"), /После переноса.*1 минуту.*концентрацию/s);
assert.match(a5e("Poison Skin"), /проверки Ловкости \(Скрытность\) с помехой/);
assert.match(a5e("Power Word Kill"), /более чем 100 хитами.*50 урона/);
assert.match(a5e("Power Word Stun"), /более 150 хитов.*потрясённой/);
assert.match(a5e("Magic Jar"), /«Защита от зла и добра»/);
for (const [color, type] of [["Красный", "огнём"], ["Оранжевый", "кислотой"], ["Жёлтый", "электричеством"], ["Зелёный", "ядом"], ["Синий", "холодом"]]) {
  for (const name of ["Prismatic Spray", "Prismatic Wall"]) assert.match(a5e(name), new RegExp(`${color}: [^\\n]*10к6 урона ${type}`), "Each prismatic color retains its own damage type");
}
assert.match(a5e("Prismatic Spray"), /два провала.*два успеха/s);
assert.match(a5e("Prismatic Wall"), /три провала.*три успеха/s);
assert.match(a5e("Prismatic Wall"), /Оранжевый:[\s\S]*?Слой уничтожается сильным ветром/);
assert.match(a5e("Prismatic Wall"), /Жёлтый:[^\n]*60 урона силовым полем/);
assert.match(a5e("Protection from Energy", "higher_level"), /выше 2-го.*не может превышать ваш модификатор/);
assert.match(a5e("Raise Dead"), /3 степени физического и душевного истощения/);
assert.doesNotMatch(a5e("Raise Dead"), /штраф -4/, "A5E Raise Dead uses fatigue and strife; Resurrection keeps its separate penalty");
assert.match(a5e("Resurrection"), /штраф -4/);
assert.match(a5e("Ray of Enfeeblement"), /спасбросок Силы/);
assert.doesNotMatch(a5e("Ray of Enfeeblement"), /спасбросок Телосложения/);
assert.match(a5e("Raise Hell"), /немедленно умирает.*восстаёт лемуром/s);
assert.match(a5e("Resilient Sphere"), /не менее 15 урона силовым полем за один раз/);
assert.match(a5e("Resilient Sphere"), /4-го уровня или выше/);
assert.match(a5e("Rope Trick"), /проверкой Внимательности/);
assert.equal(contentName("spells", "Regenerate", "ru"), "Регенерация");
assert.notEqual(displayText("ru", "Regenerate"), "Регенерация", "The spell must not rename a regeneration UI control");
assert.match(a5e("Searing Equation"), /Интеллекта ниже 4/);
assert.match(a5e("Searing Equation", "higher_level"), /оглохшими на 1 дополнительный раунд/);
assert.match(a5e("Seed Bomb"), /Перекати-поле.*спасбросок Ловкости.*схваченным/s);
assert.doesNotMatch(a5e("Seed Bomb"), /опутанным/, "The source seed grapples; it does not restrain");
assert.match(a5e("Shapechange"), /класса, наследия, культуры, предыстории/);
assert.match(a5e("Shapechange"), /больше хитов.*остаются на прежнем значении/s);
assert.match(a5e("Shattering Barrage"), /впервые входит в область битого стекла/);
assert.doesNotMatch(a5e("Shattering Barrage"), /впервые за ход/, "Do not add a per-turn reset absent from this source");
assert.match(a5e("Shocking Grasp"), /реакции до начала своего следующего хода/);
assert.doesNotMatch(a5e("Shocking Grasp"), /реакции до начала вашего следующего хода/, "A5E uses the target's next turn");
assert.match(a5e("Simulacrum"), /7-го уровня или выше/);
assert.match(a5e("Simulacrum"), /100 золотых за каждый восстанавливаемый хит/);
assert.match(a5e("Slow"), /При успешном спасброске.*потрясённой/);
assert.match(a5e("Spirit Guardians"), /3к6 урона излучением или некротической энергией/);
assert.match(a5e("Spare the Dying"), /состояние становится стабильным/);
assert.doesNotMatch(a5e("Spare the Dying"), /восстанавливает.*хит|возвращается к жизни/, "Stabilizing does not heal or resurrect");
assert.match(a5e("Stinking Cloud"), /10 миль в час.*4 раунда.*20 миль в час.*1 раунд/s);
assert.match(a5e("Storm Kick"), /3к8 урона звуком и 6к8 урона электричеством/);
assert.match(a5e("Storm Kick"), /При промахе.*телепортироваться/s);
assert.match(a5e("Storm of Vengeance"), /Раунды 5–10.*20–50 миль в час/s);
assert.match(a5e("Symbol"), /Сбитый с толку:.*сбитыми с толку/s);
assert.doesNotMatch(a5e("Symbol"), /поведени[ея].*(?:к10|d10)/, "A5E confused must not acquire SRD Confusion's d10 behavior table; Death's 10d10 damage remains");
assert.match(a5e("Telekinesis"), /проверку Силы против Сл спасброска/);
assert.doesNotMatch(a5e("Telekinesis"), /спасбросок Силы|состязани/, "The selected A5E definition uses a check against a DC, not the SRD contest");
assert.match(a5e("Tiny Hut"), /до 10 существ Среднего размера/);
assert.match(a5e("Tiny Hut"), /существа и предметы могут свободно проходить/);
assert.match(a5e("True Polymorph"), /показатель опасности не выше 9/);
assert.match(a5e("True Polymorph"), /больше не контролируете существо/);
assert.match(a5e("True Resurrection"), /50 000 золотых/);
assert.match(a5e("True Strike"), /до конца вашего следующего хода/);
assert.match(a5e("Unholy Star"), /100 футах прямо над вами/);
assert.match(a5e("Unseen Servant"), /пока не получит урон/);
assert.doesNotMatch(a5e("Unseen Servant"), /1 хит/, "The A5E field ends the servant on damage; do not add the SRD HP statistic");
assert.match(a5e("Wall of Flesh"), /свободное пространство рядом с ней, оставаясь схваченным/);
assert.match(a5e("Wall of Force"), /не менее 25 урона силовым полем за один раз/);
assert.match(a5e("Wall of Force"), /не ниже 5-го уровня/);
assert.match(a5e("Wall of Thorns"), /при появлении|При появлении/);
assert.match(a5e("Wall of Thorns"), /7к8 колющего урона/);
assert.match(a5e("Wall of Thorns"), /7к8 рубящего урона/);
assert.match(a5e("Venomous Succor"), /1к6 урона ядом.*1к4\+1 раундов.*2к4 хита/s);
assert.match(a5e("Vicious Mockery"), /1к6 урона психической энергией/);
assert.match(a5e("Warrior's Instincts"), /не вызывает провоцированных атак/);
assert.match(a5e("Web", "higher_level"), /гигантского паука-волка/);
assert.match(a5e("Wish"), /33%/);
assert.match(a5e("Wish"), /1к10 урона некротической энергией за каждый уровень/);
assert.match(a5e("Wish"), /2к4 дня/);
assert.match(a5e("Wormway"), /Лиловый червь|лиловый червь/);
assert.match(a5e("Wormway"), /150 миль в день/);
assert.match(a5e("Writhing Transformation"), /40 временных хитов/);
assert.match(a5e("Writhing Transformation"), /не можете накладывать их в этом облике/);
assert.match(a5e("Zone of Truth"), /проверку Обмана со Сл 8 \+ полученный урон/);
assert.equal(contentName("spells", "Web", "ru"), "Паутина");
assert.notEqual(displayText("ru", "Web"), "Паутина", "The platform label Web keeps its generic meaning");
assert.equal(contentName("spells", "Weird", "ru"), "Смертный ужас");
assert.notEqual(displayText("ru", "Weird"), "Смертный ужас", "The adjective Weird keeps its generic meaning");
for (const issue of read("docs/localization/open5e-source-issues-review.json").issues) {
  assert.ok(issue.rationale && issue.comparisonSources.length);
  if (issue.status !== "needs-source-reconciliation") continue;
  for (const source of issue.sources) {
    assert.ok(!review.entries.some(row => row.field === source.field && row.englishSha256 === source.englishSha256), "A truncated definition must not receive a complete-prose approval");
  }
}
console.log(`Open5e complete prose fields: ${review.entries.length}; exact source identity, ru/en/fr, quantities, complete tables, source variants and canonical password preserved`);
