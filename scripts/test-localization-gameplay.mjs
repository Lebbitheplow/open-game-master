// Exact built-in display coverage and compatibility, without a game database.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
await import("../src/lib/i18n/fr-catalog.ts");
const { translate, translateContext } = await import("../src/lib/i18n/translate.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { displayText } = await import("../src/lib/i18n/display.ts");
const { displayRulesText, displayRulesMeta } = await import("../src/lib/i18n/rules-display-logic.ts");
const { languageName, spellTileName, joinedIdentityName } = await import("../src/lib/i18n/game-terms-logic.ts");
const { STANDARD_LANGUAGES } = await import("../src/lib/content/mechanics.ts");
const { CONDITION_EFFECTS } = await import("../src/lib/srd/condition-effects.ts");
const { RESOURCE_DEFS } = await import("../src/lib/srd/class-resources.ts");
const { resourceDisplayName, resourceGuidance } = await import("../src/lib/srd/class-resources-fr.ts");
const { conditionWord, cardDisplayName } = await import("../src/lib/battlemap/hand-display.ts");
const { conditionNote } = await import("../src/lib/battlemap/condition-notes.ts");
const { displayHandCommand, cardRulesText } = await import("../src/lib/i18n/hand-command-display-logic.ts");
const { systemDisplayText, journalChangeText } = await import("../src/lib/i18n/system-display-logic.ts");
const { LEAD_NOTE_PREFIX, JOIN_NOTE_PREFIX } = await import("../src/lib/campaign-types.ts");
const { capLines } = await import("../src/app/characters/builder/spellDesk.ts");
const { rollHeroName } = await import("../src/app/characters/builder/heroNames.ts");
const { languageDirective } = await import("../src/lib/dm/table-language-logic.ts");
const { describeContentEntry } = await import("../src/lib/help/index.ts");
const { describeAuditEntry } = await import("../src/app/campaigns/[campaignId]/event-log-logic.ts");
const { findClass, ALL_CLASSES } = await import("../src/lib/srd/index.ts");
const { choiceFeedbackText, prerequisiteDisplayText } = await import("../src/lib/i18n/choice-feedback-display-logic.ts");
const t = locale => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const frozen = JSON.stringify({ effects: CONDITION_EFFECTS, resources: RESOURCE_DEFS, languages: STANDARD_LANGUAGES });
const effectReview = read("docs/localization/active-effect-summaries-review.json");
const approvedTerms = new Map();
// Typed names and source-specific terms cannot approve an unrelated engine
// effect. For example, A5E Confused uses a different table from SRD Confusion.
for (const row of read("docs/localization/rpg-glossary-ru.json").entries) if (row.reviewStatus !== "editorial-pending" && !row.context && !row.definitionContext && !row.nameTable) {
  const key = row.english.toLowerCase();
  const variants = approvedTerms.get(key) ?? new Set();
  variants.add(row.russian.toLowerCase()); approvedTerms.set(key, variants);
}
let effectPrefixChecks = 0, effectLabelChecks = 0;
for (const row of effectReview.checkedDescriptions) {
  const prefix = row.english.split(":")[0].toLowerCase();
  const approved = approvedTerms.get(prefix);
  if (row.english.includes(":") && approved?.size === 1) {
    effectPrefixChecks++;
    assert.ok(row.russian.toLowerCase().startsWith(`${[...approved][0]}:`), `Effect must use the approved RPG title, not an ordinary UI verb: ${row.id}`);
  }
}
for (const [en, ru] of Object.entries(effectReview.labels)) {
  const approved = approvedTerms.get(en.toLowerCase());
  if (approved?.size === 1) { effectLabelChecks++; assert.ok(approved.has(ru.toLowerCase()), `Consistent registered effect label: ${en}`); }
}
console.log(`Effect terminology: ${effectPrefixChecks} unambiguous source-title checks and ${effectLabelChecks} exact glossary labels`);
assert.equal(conditionWord("confused", t("ru"), "ru"), "Смятение");
assert.equal(translateContext("ru", "Confused", "rules.a5e.condition.confused"), "Сбитый с толку");
for (const locale of ["en", "fr"]) assert.equal(translateContext(locale, "Confused", "rules.a5e.condition.confused"), "Confused");
for (const [spell, russian, uiLabel] of [["Friends", "Дружба", "Друзья"], ["Darkness", "Тьма", "Темнота"], ["Heal", "Полное исцеление", "Лечить"]]) {
  const raw = `I cast ${spell}.`;
  const intent = { card: "spell", spell };
  const before = JSON.stringify(intent);
  assert.ok(displayHandCommand(raw, intent, "ru").includes(russian), "Spell command previews use typed spell names");
  assert.equal(displayText("ru", spell), uiLabel, "Unrelated social/lighting UI labels remain unchanged");
  for (const locale of ["en", "fr"]) assert.equal(displayHandCommand(raw, intent, locale), raw);
  assert.equal(JSON.stringify(intent), before, "Display does not translate the machine spell identifier");
}
assert.equal(effectReview.checkedDescriptions.length, CONDITION_EFFECTS.length);
for (const approved of effectReview.checkedDescriptions) {
  assert.equal(CONDITION_EFFECTS.find(row => row.id === approved.id)?.summary, approved.english, "Reviewed engine summary remains exact");
  assert.equal(displayText("ru", approved.english), approved.russian, `Approved effect translation: ${approved.id}`);
}
for (const [english, russian] of Object.entries(effectReview.labels)) assert.equal(conditionWord(english, t("ru"), "ru"), russian, `Approved effect label: ${english}`);
for (const approved of read("docs/localization/open5e-spell-additions-review.json").checkedDescriptions) {
  assert.equal(displayRulesText("ru", approved.english), approved.russian, `The exact selected document's description: ${approved.name}`);
  if (approved.higherLevelEnglish) assert.equal(displayRulesText("ru", approved.higherLevelEnglish), approved.higherLevelRussian, `Exact scaling: ${approved.name}`);
}
for (const locale of ["ru", "en", "fr"]) {
  for (const language of STANDARD_LANGUAGES) {
    const label = languageName(language, locale);
    if (locale === "ru") assert.match(label, /[А-Яа-яЁё]/, language);
    else assert.equal(label, language);
  }
  assert.equal(languageName("A language the player invented", locale), "A language the player invented");
  for (const row of CONDITION_EFFECTS) {
    const summary = displayText(locale, row.summary);
    if (locale === "ru") assert.match(summary, /[А-Яа-яЁё]/, row.id);
    else assert.equal(summary, row.summary);
    for (const name of row.match.filter(value => typeof value === "string")) {
      if (locale === "ru") assert.match(conditionWord(name, t(locale), locale), /[А-Яа-яЁё]/, `${row.id}/${name}`);
    }
  }
  for (const resource of RESOURCE_DEFS) if (locale === "ru") {
    assert.match(resourceDisplayName(resource.id, locale), /[А-Яа-яЁё]/, resource.id);
    assert.match(resourceGuidance(resource.id, locale), /[А-Яа-яЁё]/, resource.id);
  }
  for (const spell of read("src/lib/srd/manifest/spells.json").spells) {
    const tile = { name: spell.n, label: spell.n };
    const copy = JSON.stringify(tile);
    if (locale === "ru") assert.match(spellTileName(tile, locale), /[А-Яа-яЁё]/, spell.n);
    else assert.equal(spellTileName(tile, locale), contentName("spells", spell.n, locale));
    assert.equal(JSON.stringify(tile), copy);
  }
  assert.equal(spellTileName({ name: "Fireball", label: "Author's own flame", homebrew: true }, locale), "Author's own flame");
  const command = "I use Tides of Chaos (Attack).";
  const intent = { card: "feature", feature: "Tides of Chaos", resourceId: "sub_tides_of_chaos" };
  const display = displayHandCommand(command, intent, locale);
  if (locale === "ru") assert.equal(display, "Использую «Приливы хаоса» (Атака).");
  else assert.equal(display, command);
  assert.equal(command, "I use Tides of Chaos (Attack).");
  assert.equal(displayHandCommand("I use My own invented feature.", intent, locale), "I use My own invented feature.");
  assert.equal(displayHandCommand(command, undefined, locale), command);
  assert.equal(displayHandCommand("An arbitrary player sentence about Tides of Chaos.", intent, locale), "An arbitrary player sentence about Tides of Chaos.");
  assert.equal(displayHandCommand("I use My own invented feature.", { card: "feature" }, locale), "I use My own invented feature.");
}
for (const [variant, noun] of [["attack", "Атака"], ["check", "Проверка"], ["save", "Спасбросок"]]) {
  const condition = `tides of chaos (${variant})`;
  assert.equal(conditionWord(condition, t("ru"), "ru"), `Приливы хаоса (${noun})`);
  const note = conditionNote(condition, { rounds: 10 }, () => null, "hero", t("ru"));
  assert.match(note.meaning, /Приливы хаоса: преимущество/);
  assert.doesNotMatch(note.meaning, /Tides|advantage/);
  assert.equal(note.duration, "1 мин", "10 unchanged rounds use the existing one-minute display");
  const card = { id: `feature:sub_tides_of_chaos:${variant}`, name: `Tides of Chaos (${variant[0].toUpperCase() + variant.slice(1)})`, pool: "sub_tides_of_chaos" };
  assert.equal(cardDisplayName(card, "ru"), `Приливы хаоса (${noun})`);
}
for (const [raw, intent] of [
  ["I end my turn.", { card: "basic", action: "end-turn" }],
  ["I draw my Longsword.", { card: "gear", action: "equip", item: "Longsword" }],
  ["I use Divine Smite on my next hit.", { card: "rider", rider: "Divine Smite" }],
  ["I use Bend Luck as my reaction.", { card: "reaction", feature: "Bend Luck" }],
  ["I cast Fireball using a level 3 slot.", { card: "spell", spell: "Fireball" }],
  ["I attack O'Rin with my Longsword.", { card: "attack", weapon: "Longsword" }],
]) {
  assert.match(displayHandCommand(raw, intent, "ru"), /[А-Яа-яЁё]/, raw);
  assert.doesNotMatch(displayHandCommand(raw, intent, "ru"), /^I /, raw);
  for (const locale of ["en", "fr"]) assert.equal(displayHandCommand(raw, intent, locale), raw);
}
assert.equal(translate("ru", "Save"), "Сохранить", "Save command is distinct from a saving throw option");
assert.match(cardRulesText({ rules: "Tides of Chaos: исход определяет сервер." }, "ru"), /^Приливы хаоса:/);
assert.equal(conditionWord("My own condition (d4)", t("ru"), "ru"), "My own condition (d4)");
assert.equal(conditionNote("blinded", { spell: "Fireball" }, () => null, "hero", t("ru")).source, contentName("spells", "Fireball", "ru"));
assert.equal(displayRulesMeta("ru", "Constitution, Charisma"), "Телосложение, Харизма");
assert.equal(prerequisiteDisplayText("Strength 13 and Dexterity 13 or Charisma 13", "ru"), "Сила 13 и Ловкость 13 или Харизма 13");
for (const source of [
  "Multiclassing into Sorcerer requires Charisma 13.",
  "Leaving Fighter for another class requires Strength 13 or Dexterity 13 (RAW checks both directions).",
  "They already have levels in Sorcerer.", "At most 3 classes per character.",
  "An Eldritch Knight of level 3 learns abjuration and evocation spells, and 1 from any other school; this would make 2. Pick an abjuration or evocation spell instead.",
  "+1 hill dwarf toughness", "+2 Tough", "+3 for the levels already held", "+1 Draconic Resilience",
]) {
  const rendered = choiceFeedbackText(source, "ru");
  assert.match(rendered, /[А-Яа-яЁё]/, source);
  assert.doesNotMatch(rendered, /Sorcerer|Fighter|Knight|Tough|Resilience|requires|learns/);
  assert.deepEqual(rendered.match(/\d+/g), source.match(/\d+/g), "Rule numbers are preserved");
  for (const locale of ["en", "fr"]) assert.equal(choiceFeedbackText(source, locale), source);
}
assert.equal(choiceFeedbackText("My authored quest about Strength 13.", "ru"), "My authored quest about Strength 13.");
const caps = capLines({ className: "Sorcerer", level: 1, cantripCap: 4, spellbookCap: null, spellCap: { count: 2, label: "Known" }, known: true, locale: "ru" });
assert.match(JSON.stringify(caps), /Чародей/);
assert.doesNotMatch(JSON.stringify(caps.map(row => row.label + row.line)), /Sorcerer|Cantrips|Known|from the/);
for (const raceId of ["human", "elf", "half-elf", "dwarf", "halfling", "gnome", "half-orc", "dragonborn", "tiefling"]) {
  const name = rollHeroName({ locale: "ru", raceId, rng: () => .3 });
  assert.match(name, /^[А-Яа-яЁё -]+$/);
  assert.notEqual(rollHeroName({ locale: "ru", raceId, current: name, rng: () => .3 }), name);
}
assert.equal(rollHeroName({ locale: "ru", packNames: ["Sylvar Ashvale"], rng: () => 0 }), "Сильвар Эшвейл");
assert.equal(rollHeroName({ locale: "en", packNames: ["Sylvar Ashvale"], rng: () => 0 }), "Sylvar Ashvale");
for (const raw of ["Session 1 ends.", "Session 2 begins.", "The fight is over.", "It is now O'Rin Silverleaf's turn (round 5).", "Skipped enemy turns resolve automatically:"]) assert.doesNotMatch(systemDisplayText(raw, "ru"), /Session|fight|turn|Skipped/);
const systemVariants = [
  'Chapter 1 comes to a close.', 'Chapter 1, "Авторское название", comes to a close.',
  'Act II comes to a close.', 'Act II, "Авторское название", comes to a close.',
  'Act II begins.', 'Act II, "Авторское название", begins.',
  "It is now O'Rin's turn (round 5).", "It is now O'Rin's turn.",
  "Enemy acts before O'Rin.", "Skipped enemy turns resolve automatically:",
  "Enemy attacks O'Rin with Longsword (18 vs AC 14: HIT).",
  "Enemy attacks O'Rin with Longsword (18 vs AC 14: HIT for 5 slashing).",
  "Combat begins. Initiative order: O'Rin, Имя игрока", "Session 1 begins.", "Session 1 ends.",
  "The fight is over.", "The fight is over. O'Rin is still dying: their death saves roll as time passes until they are stabilized.",
  "O'Rin's turn is over.", "The GM moved the turn on.", "The GM moved the turn on from O'Rin.",
];
for (const raw of systemVariants) {
  const ru = systemDisplayText(raw, "ru");
  assert.match(ru, /[А-Яа-яЁё]/, raw);
  assert.doesNotMatch(ru, /Chapter|\bAct\b|Session|\bturn\b|Skipped|\bCombat\b|\bfight\b|death saves/);
  assert.deepEqual(ru.match(/\d+/g), raw.match(/\d+/g));
  if (raw.includes("O'Rin")) assert.ok(ru.includes("O'Rin"));
  assert.equal(systemDisplayText(raw, "en"), raw);
}
const enemyAttack = "Enemy attacks O'Rin with Longsword (18 vs AC 14: HIT for 5 slashing and 2 fire).";
const enemyAttackRu = systemDisplayText(enemyAttack, "ru");
assert.doesNotMatch(enemyAttackRu, /Longsword|slashing|\bfire\b|\band\b|\bHIT\b|\bAC\b/);
assert.match(enemyAttackRu, /O'Rin/);
assert.deepEqual(enemyAttackRu.match(/\d+/g), enemyAttack.match(/\d+/g));
assert.equal(systemDisplayText(enemyAttack, "en"), enemyAttack);
const join = `${JOIN_NOTE_PREFIX}Имя игрока, a Half-Elf sorcerer, joins the party, taking the place of O'Rin, who fell. Their backstory: My authored backstory. Introduce them into the scene at the next natural moment.`;
const joined = systemDisplayText(join, "ru");
assert.match(joined, /Имя игрока/); assert.match(joined, /Полуэльф|полуэльф/); assert.match(joined, /Чародей|чародей/); assert.match(joined, /O'Rin/); assert.match(joined, /My authored backstory/); assert.doesNotMatch(joined, /joins|taking the place|Their backstory/);
assert.doesNotMatch(systemDisplayText(LEAD_NOTE_PREFIX + "Introduce the newly joined character into the scene now.", "ru"), /Introduce/);
for (const { id } of ALL_CLASSES) {
  const identity = `half elf ${id.replace(/[-_]+/g, " ")}`;
  assert.equal(joinedIdentityName(identity, "ru"), `${contentName("species", "half-elf", "ru")}, ${contentName("classes", findClass(id).name, "ru")}`);
  for (const locale of ["en", "fr"]) assert.equal(joinedIdentityName(identity, locale), identity);
}
assert.equal(joinedIdentityName("An author's own lineage and wizard", "ru"), "An author's own lineage and wizard");
for (const start of ["O'Rin brings a companion into the party", "A companion joins the party"]) {
  const companion = `${start}: Имя спутника, a half elf sorcerer. Introduce them into the scene at the next natural moment.`;
  assert.doesNotMatch(systemDisplayText(companion, "ru"), /companion|party|sorcerer|Introduce/);
  assert.match(systemDisplayText(companion, "ru"), /Имя спутника/);
}
assert.equal(systemDisplayText(LEAD_NOTE_PREFIX + "My authored instruction.", "ru"), "My authored instruction.");
for (const [n, noun] of [[1, "задание"], [2, "задания"], [5, "заданий"], [21, "задание"]]) assert.match(journalChangeText(`The story changes: ${n} quests and 2 NPCs.`, "ru"), new RegExp(`${n} ${noun}`));
assert.equal(journalChangeText("The story changes: a person named Quest.", "ru"), "The story changes: a person named Quest.");
assert.match(describeAuditEntry(t("ru"), { kind: "use_resource", delta: { resource: "Tides of Chaos" } }, "Имя игрока"), /Приливы хаоса/);
assert.match(describeAuditEntry(t("ru"), { kind: "gear", delta: { name: "Longsword", equipped: true } }, "Имя игрока"), /Длинный меч/);
const full = describeContentEntry({ desc: "Original definition.", higher_level: "The original scaling." });
assert.match(full, /Original definition/); assert.match(full, /The original scaling/);
assert.equal(displayRulesText("ru", "My author-written paragraph about a Fireball."), "My author-written paragraph about a Fireball.");
assert.equal(languageDirective("english"), "");
assert.match(languageDirective("russian"), /quest titles, objectives, rewards/);
assert.match(languageDirective("russian"), /Keep JSON keys, enums and exact lookup arguments unchanged/);
assert.equal(JSON.stringify({ effects: CONDITION_EFFECTS, resources: RESOURCE_DEFS, languages: STANDARD_LANGUAGES }), frozen);
console.log(`gameplay localization: ${CONDITION_EFFECTS.length} effects, ${RESOURCE_DEFS.length} resources, ${STANDARD_LANGUAGES.length} languages, 510 spell names; canonical data unchanged`);
