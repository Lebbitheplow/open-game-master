// Russian upgrade regressions: the actual UI lookups, exact published
// projections, source-qualified printed abilities, and unchanged commands.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { uiInventory, rawUiInventory } from "./lib/localization-ui-inventory.mjs";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
import { assertCambiumHumors } from "./lib/localization-cambium-humors.mjs";

register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
await import("../src/lib/i18n/fr-catalog.ts");
const { translate, translatePlural } = await import("../src/lib/i18n/translate.ts");
const { displayText } = await import("../src/lib/i18n/display.ts");
const { displayRulesText } = await import("../src/lib/i18n/rules-display-logic.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { displayHandCommand } = await import("../src/lib/i18n/hand-command-display-logic.ts");
const { contentName, subclassName, classFeatureName } = await import("../src/lib/content/names.ts");
const { parseRulesBlocks } = await import("../src/lib/help/rules-text.ts");
const { renderRules } = await import("../src/components/ui/InfoDialog.tsx");
const { createElement } = await import("react");
const { renderToStaticMarkup, renderToReadableStream } = await import("react-dom/server");
const { LocaleProvider } = await import("../src/lib/locale.tsx");
const { CardText } = await import("../src/app/characters/builder/CardText.tsx");
const { SystemChipList } = await import("../src/app/workshop/homebrew/fields.tsx");
const { workshopLanguageName } = await import("../src/lib/i18n/workshop-display-logic.ts");
const { STANDARD_LANGUAGES } = await import("../src/lib/content/mechanics.ts");
const { LANGUAGES } = await import("../src/lib/workshop/pickers.ts");
const { ClassFields } = await import("../src/app/workshop/homebrew/ClassFields.tsx");
const { ArchetypeFields } = await import("../src/app/workshop/homebrew/ArchetypeFields.tsx");
const { buildItemSheet } = await import("../src/lib/help/item-sheet.ts");
const { SRD_ARMOR } = await import("../src/lib/srd/armor-table.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const hash = text => createHash("sha256").update(text).digest("hex");
const catalog = read("src/lib/i18n/ru.json");
const display = read("src/lib/i18n/ru-display.json");
const folder = "docs/localization/upgrades/v0.43.1/";

// Foreign translations are upstream inputs. This task adds no foreign
// messages or contexts just to make their counts match Russian.
const foreignHashes = read(`docs/localization/upgrades/${read("docs/localization/upgrades/v0.45.0/validation-progress.json").upstreamTag}/source-selection.json`).foreignCatalogHashes;
for (const [locale, expected] of Object.entries(foreignHashes)) {
  assert.equal(hash(fs.readFileSync(new URL(`../src/lib/i18n/${locale}.json`, import.meta.url))), expected, `${locale}: exact selected upstream bytes`);
}

const exceptions = read(`${folder}ui-source-exceptions.json`).entries;
const observed = new Set();
// Prove wrapper contexts, explicit contexts and lexical shadowing without
// changing any source catalog or evaluating the application's functions.
{
  const { tmpdir } = await import("node:os"), { join } = await import("node:path");
  const scratch = fs.mkdtempSync(join(tmpdir(), "ogm-ui-contexts-"));
  try {
    fs.writeFileSync(join(scratch, "probe.ts"), `
      function fixed() { const t = (key, vars) => translate(locale, key, {...vars, context: "fixed"}); t("Fixed wrapper", {context: "caller"}); }
      function explicit() { const context = "explicit"; const t = useT(); t("Local constant", {context: context}); t("Shorthand constant", {context}); }
      function shadowed() { const t = (key, vars) => translate(locale, key, {...vars, context: "outer"}); function inner(t) { t("Shadowed parameter"); } }
      function separate() { const t = (key, vars) => translate(locale, key, {...vars, context: "separate"}); t("Separate scope"); }
      function dynamic(context) { const t = useT(); t("Unknown context", {context}); }
      function overwritten() { const t = (key, vars) => translate(locale, key, {context: "fixed", ...vars}); t("Caller overrides", {context: "caller"}); t("Unproved spread"); }
      function ambiguous(flag) { const context = flag ? "one" : "two"; const t = useT(); t("Ambiguous context", {context}); }
    `);
    assert.deepEqual(uiInventory(scratch).map(row => [row.english, row.context]), [
      ["Fixed wrapper", "fixed"], ["Local constant", "explicit"], ["Shorthand constant", "explicit"],
      ["Shadowed parameter", null], ["Separate scope", "separate"], ["Unknown context", null],
      ["Caller overrides", "caller"], ["Unproved spread", null], ["Ambiguous context", null],
    ]);
  } finally { fs.rmSync(scratch, { recursive: true, force: true }); }
}
const inventory = uiInventory();
for (const row of inventory) {
  if (row.kind === "tp") {
    const forms = catalog.plurals[`${row.english}\0${row.other}`];
    assert.ok(forms, `${row.file}:${row.line}: missing Russian plural ${row.english}`);
    assert.deepEqual(Object.keys(forms).sort(), ["few", "many", "one", "other"]);
    continue;
  }
  const actual = row.context ? translate("ru", row.english, { context: row.context })
    : row.kind === "t" ? translate("ru", row.english) : displayText("ru", row.english);
  if (actual !== row.english) continue;
  const review = exceptions[row.english];
  assert.ok(review?.reason, `${row.file}:${row.line}: unreviewed English UI: ${row.english}`);
  assert.ok(review.occurrences.some(source => source.file === row.file && source.kind === row.kind), `${row.english}: new use needs its own context review`);
  observed.add(row.english);
}
assert.deepEqual([...observed].sort(), Object.keys(exceptions).sort(), "Removed technical exceptions must not accumulate");
const rawReviews = read(`${folder}raw-ui-source-review.json`).entries;
const rawSeen = new Set();
for (const row of rawUiInventory()) {
  const review = rawReviews[row.english];
  assert.ok(review?.reason, `${row.file}:${row.line}: raw English bypasses i18n: ${row.english}`);
  assert.ok(review.occurrences.some(source => source.file === row.file && source.kind === row.kind), `${row.file}: raw literal needs its own context review`);
  rawSeen.add(row.english);
}
assert.deepEqual([...rawSeen].sort(), Object.keys(rawReviews).sort(), "Removed raw-source exceptions must be retired");
const ui = read(`${folder}active-ui-review.json`);
for (const row of ui.entries) {
  assert.equal(hash(row.english), row.englishSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(translate("ru", row.english, row.context ? { context: row.context } : undefined), row.russian);
}
for (const row of ui.pluralEntries) for (const count of [1, 2, 5, 21, 22, 25]) {
  const text = translatePlural("ru", row.one, row.other, { count, list: "Копьё" });
  assert.ok(text.includes(String(count)));
  assert.doesNotMatch(text, /weapon|skill|player|Expertise/);
}

const bySource = new Map(Object.entries(display).map(([english, russian]) => [hash(english), { english, russian }]));
const paragraphs = read(`${folder}published-paragraph-review.json`).entries;
assert.equal(paragraphs.length, 1439, "Every originally missing paragraph is explicitly reviewed");
for (const row of paragraphs) {
  const pair = bySource.get(row.englishSha256);
  assert.ok(pair, `${row.queueId}: exact original source retained`);
  assert.equal(hash(pair.russian), row.russianSha256, `${row.queueId}: approved translation`);
  assert.deepEqual(ruleQuantities(pair.russian), ruleQuantities(pair.english), `${row.queueId}: rule numbers and dice`);
  const blocks = text => parseRulesBlocks(text);
  const listSizes = text => blocks(text).filter(block => block.kind === "list").map(block => block.items.length);
  assert.deepEqual(listSizes(pair.russian), listSizes(pair.english), `${row.queueId}: list entries retained`);
  const tables = text => blocks(text).filter(block => block.kind === "table").map(block => block.rows.map(line => line.split(/(?<!\\)\|/).length));
  assert.deepEqual(tables(pair.russian), tables(pair.english), `${row.queueId}: complete table shape`);
}
for (const row of read(`${folder}public-pack-name-review.json`).entries) {
  const actual = row.nameTable === "subclasses" ? subclassName(row.classId, row.name, "ru")
    : contentName(row.nameTable, { name: row.name, slug: row.slug, source: "open5e" }, "ru");
  assert.equal(actual, row.russian, `${row.slug}: one shared published display name`);
  if (row.nameTable !== "subclasses") assert.equal(contentName(row.nameTable, { name: row.name, slug: row.slug, source: "homebrew" }, "ru"), row.name);
}

const printed = read("src/lib/i18n/printed-abilities-ru.json");
const originalPrinted = read(`${folder}printed-ability-review.json`);
const remainingPrinted = read(`${folder}printed-source-remainder-review.json`);
const matchingPrinted = read("docs/localization/upgrades/v0.43.2/exact-srd-projection-review.json").entries.filter(row => row.field.startsWith("printed."));
assert.equal(remainingPrinted.entries.length, 184);
for (const row of originalPrinted.entries) {
  const pair = Object.entries(printed[row.page].abilities).find(([key]) => {
    const [name, desc] = key.split("\0");
    return name === row.name && hash(desc) === row.sourceSha256;
  });
  assert.ok(pair, `${row.page}/${row.name}: previously reviewed exact source retained`);
  assert.equal(hash(pair[1].desc), row.russianSha256);
}
for (const row of remainingPrinted.entries) {
  const pair = printed[row.key].abilities[`${row.name}\0${row.english}`];
  assert.ok(pair, `${row.id}: differing public-pack source has its own complete translation`);
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(pair.name), row.russianNameSha256);
  assert.equal(hash(pair.desc), row.russianSha256);
  assert.equal(row.license, "OGL-1.0a", "The source pack's license is retained for its additional variants");
}
for (const row of originalPrinted.legendaryDescriptions) {
  const pair = Object.entries(printed[row.page].legendary).find(([english]) => hash(english) === row.sourceSha256);
  assert.ok(pair, `${row.page}: complete legendary action guidance`);
  assert.equal(hash(pair[1]), row.russianSha256);
}
// Some reviewed source exports store part of a rule in a long heading.
// Compare the complete recovered definition, pinned to the exact raw fields,
// rather than discarding quantities that the source placed in that heading.
const cambiumNumericReview = read("docs/localization/upgrades/v0.44.1/cambium-humors-recovery-review.json");
assertCambiumHumors(cambiumNumericReview, read("src/lib/i18n/printed-source-repairs-ru.json"));
const completeCambiumDefinitions = new Map(cambiumNumericReview.entries.map(row =>
  [`${row.registryKey}\0${row.ability}\0${row.english}`, row.completeEnglishDefinition ?? row.english],
));
let abilityChecks = 0;
for (const [page, record] of Object.entries(printed)) for (const [key, words] of Object.entries(record.abilities)) {
  const separator = key.indexOf("\0"), name = key.slice(0, separator), desc = key.slice(separator + 1);
  const ability = { name, desc, engine: "runs" };
  const block = { source: { name: record.sourceName, document: record.sourceDocument, ...(page.startsWith("pack:") ? {} : { rulebook: page }) }, traits: [], actions: [ability], reactions: [], legendary: [] };
  const before = JSON.stringify(block);
  const shown = printedBlockDisplay(block, "ru");
  assert.equal(shown.actions[0].name, words.name);
  assert.equal(shown.actions[0].desc, words.desc);
  assert.equal(shown.actions[0].engine, ability.engine);
  assert.deepEqual(ruleQuantities(words.desc), ruleQuantities(completeCambiumDefinitions.get(`${page}\0${name}\0${desc}`) ?? desc));
  assert.equal(JSON.stringify(block), before, "The saved source block is never rewritten");
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(printedBlockDisplay(block, locale), block);
  const edited = { ...block, actions: [{ ...ability, desc: `${desc} My own addition.` }] };
  assert.equal(printedBlockDisplay(edited, "ru").actions[0], edited.actions[0], "An edited ability remains authored text");
  const custom = { ...block, source: undefined };
  assert.equal(printedBlockDisplay(custom, "ru"), custom);
  const wrong = { ...block, source: { ...block.source, name: "My own creature" } };
  assert.equal(printedBlockDisplay(wrong, "ru"), wrong);
  abilityChecks++;
}
const matchingBindings = new Set(matchingPrinted.map(row => `${row.registryKey}\0${row.ability}\0${row.sourceSha256}`));
const completeAttacks = read("docs/localization/upgrades/v0.43.2/complete-attack-projection-review.json");
const completeTraits = read("docs/localization/upgrades/v0.44.1/complete-trait-projection-review.json");
const reusedAbilities = read("docs/localization/upgrades/v0.44.1/reused-published-ability-bindings.json");
const additionalTraits = read("docs/localization/upgrades/v0.44.1/additional-creature-traits-review.json");
const multiattackReview = read("docs/localization/upgrades/v0.44.1/multiattack-projection-review.json");
const supplementalTraits = read("docs/localization/upgrades/v0.44.1/supplemental-published-traits-review.json");
const innateSpells = read("docs/localization/upgrades/v0.44.1/innate-spellcasting-review.json");
const sensesMovement = read("docs/localization/upgrades/v0.44.1/senses-movement-swarm-review.json");
const qualifiedInnate = read("docs/localization/upgrades/v0.44.1/qualified-innate-spellcasting-review.json");
const publishedSpellcasting = read("docs/localization/upgrades/v0.44.1/published-spellcasting-review.json");
const legendaryResistance = read("docs/localization/upgrades/v0.44.1/legendary-resistance-review.json");
const regeneration = read("docs/localization/upgrades/v0.44.1/regeneration-review.json");
const packTactics = read("docs/localization/upgrades/v0.44.1/pack-tactics-variants-review.json");
const sensesMotionLight = read("docs/localization/upgrades/v0.44.1/senses-motion-light-review.json");
const evasionEscape = read("docs/localization/upgrades/v0.44.1/evasion-escape-review.json");
const sensesIntrinsic = read("docs/localization/upgrades/v0.44.1/senses-intrinsic-review.json");
const completeAttackAdditions = read("docs/localization/upgrades/v0.44.1/complete-attack-additions-review.json");
const conditionalAttacks = read("docs/localization/upgrades/v0.44.1/conditional-attack-review.json");
const multiattackAdditions = read("docs/localization/upgrades/v0.44.1/multiattack-additions-review.json");
const frightfulWings = read("docs/localization/upgrades/v0.44.1/frightful-wings-review.json");
const visibilityAbilities = read("docs/localization/upgrades/v0.44.1/visibility-abilities-review.json");
const movementAssault = read("docs/localization/upgrades/v0.44.1/movement-assault-review.json");
const grapplingAttacks = read("docs/localization/upgrades/v0.44.1/grappling-attacks-review.json");
const poisonAttacks = read("docs/localization/upgrades/v0.44.1/poison-attacks-review.json");
const multiattackFollowup = read("docs/localization/upgrades/v0.44.1/multiattack-followup-review.json");
const elementalBreaths = read("docs/localization/upgrades/v0.44.1/elemental-breaths-review.json");
const additionalBreaths = read("docs/localization/upgrades/v0.44.1/additional-breaths-review.json");
const completeStatAttacks = read("docs/localization/upgrades/v0.44.1/complete-stat-attacks-review.json");
const reviewedStatAttacks = read("docs/localization/upgrades/v0.44.1/reviewed-stat-attacks-review.json");
const structuredMultiattacks = read("docs/localization/upgrades/v0.44.1/structured-multiattacks-review.json");
const statAttackSourceVariants = read("docs/localization/upgrades/v0.44.1/stat-attack-source-variants-review.json");
const exactDefinitionReuse = read("docs/localization/upgrades/v0.44.1/exact-definition-reuse-review.json");
const basicMovementActions = read("docs/localization/upgrades/v0.44.1/basic-movement-actions-review.json");
const shortIntrinsicTraits = read("docs/localization/upgrades/v0.44.1/short-intrinsic-traits-review.json");
const shortLinkedActions = read("docs/localization/upgrades/v0.44.1/short-linked-actions-review.json");
const psionicElemental = read("docs/localization/upgrades/v0.44.1/psionic-elemental-traits-review.json");
const titleBoundMultiattacks = read("docs/localization/upgrades/v0.44.1/title-bound-multiattacks-review.json");
const linkedDependencies = read("docs/localization/upgrades/v0.44.1/linked-action-dependencies-review.json");
const boundaryTraits = read("docs/localization/upgrades/v0.44.1/conditional-boundary-traits-review.json");
const compoundMultiattacks = read("docs/localization/upgrades/v0.44.1/compound-multiattacks-review.json");
const saveBoundaryTraits = read("docs/localization/upgrades/v0.44.1/save-boundary-traits-review.json");
const sourceFollowups = read("docs/localization/upgrades/v0.44.1/source-context-followups-review.json");
const shapeDefinitions = read("docs/localization/upgrades/v0.44.1/shape-definitions-review.json");
const shortSourceDefinitions = read("docs/localization/upgrades/v0.44.1/short-source-definitions-review.json");
const approvedAttackMultiattacks = read("docs/localization/upgrades/v0.44.1/approved-attack-multiattacks-review.json");
const publishedActorMultiattacks = read("docs/localization/upgrades/v0.44.1/published-actor-multiattacks-review.json");
const compactTraitFollowups = read("docs/localization/upgrades/v0.44.1/compact-trait-followups-review.json");
const compactTraitSecond = read("docs/localization/upgrades/v0.44.1/compact-trait-second-review.json");
const compactTraitThird = read("docs/localization/upgrades/v0.44.1/compact-trait-third-review.json");
const compactTraitFourth = read("docs/localization/upgrades/v0.44.1/compact-trait-fourth-review.json");
const compactTraitLast = read("docs/localization/upgrades/v0.44.1/compact-trait-last-review.json");
const sourceMarkerFollowups = read("docs/localization/upgrades/v0.44.1/source-marker-followups-review.json");
const bfrdStatusBreaths = read("docs/localization/upgrades/v0.44.1/bfrd-status-breaths-review.json");
const bfrdMetallicMultiattacks = read("docs/localization/upgrades/v0.44.1/bfrd-metallic-multiattacks-review.json");
const a5eVampireLinked = read("docs/localization/upgrades/v0.44.1/a5e-vampire-linked-review.json");
const mediumIntrinsicTraits = read("docs/localization/upgrades/v0.44.1/medium-intrinsic-traits-review.json");
const mediumIntrinsicSecond = read("docs/localization/upgrades/v0.44.1/medium-intrinsic-second-review.json");
const mediumIntrinsicThird = read("docs/localization/upgrades/v0.44.1/medium-intrinsic-third-review.json");
const mediumIntrinsicFourth = read("docs/localization/upgrades/v0.44.1/medium-intrinsic-fourth-review.json");
const mediumIntrinsicFifth = read("docs/localization/upgrades/v0.44.1/medium-intrinsic-fifth-review.json");
const mediumIntrinsicSixth = read("docs/localization/upgrades/v0.44.1/medium-intrinsic-sixth-review.json");
const mediumIntrinsicSeventh = read("docs/localization/upgrades/v0.44.1/medium-intrinsic-seventh-review.json");
const mediumIntrinsicEighth = read("docs/localization/upgrades/v0.44.1/medium-intrinsic-eighth-review.json");
const mediumIntrinsicNinth = read("docs/localization/upgrades/v0.44.1/medium-intrinsic-ninth-review.json");
const mediumIntrinsicTenth = read("docs/localization/upgrades/v0.44.1/medium-intrinsic-tenth-review.json");
const mediumIntrinsicEleventh = read("docs/localization/upgrades/v0.44.1/medium-intrinsic-eleventh-review.json");
const mediumIntrinsicTwelfth = read("docs/localization/upgrades/v0.44.1/medium-intrinsic-twelfth-review.json");
const mediumIntrinsicThirteenth = read("docs/localization/upgrades/v0.44.1/medium-intrinsic-thirteenth-review.json");
const longIntrinsicFirst = read("docs/localization/upgrades/v0.44.1/long-intrinsic-first-review.json");
const longIntrinsicSecond = read("docs/localization/upgrades/v0.44.1/long-intrinsic-second-review.json");
const sourceWordingFollowups = read("docs/localization/upgrades/v0.44.1/source-wording-followups-review.json");
const singleSaveAttacks = read("docs/localization/upgrades/v0.44.1/single-save-attacks-review.json");
const longIntrinsicThird = read("docs/localization/upgrades/v0.44.1/long-intrinsic-third-review.json");
const linkedMultiattackFollowups = read("docs/localization/upgrades/v0.44.1/linked-multiattack-followups-review.json");
const longIntrinsicFourth = read("docs/localization/upgrades/v0.44.1/long-intrinsic-fourth-review.json");
const longIntrinsicFifth = read("docs/localization/upgrades/v0.44.1/long-intrinsic-fifth-review.json");
const longIntrinsicSixth = read("docs/localization/upgrades/v0.44.1/long-intrinsic-sixth-review.json");
const longIntrinsicSeventh = read("docs/localization/upgrades/v0.44.1/long-intrinsic-seventh-review.json");
const longIntrinsicEighth = read("docs/localization/upgrades/v0.44.1/long-intrinsic-eighth-review.json");
const longIntrinsicNinth = read("docs/localization/upgrades/v0.44.1/long-intrinsic-ninth-review.json");
const linkedMultiattackSecond = read("docs/localization/upgrades/v0.44.1/linked-multiattack-second-review.json");
const conditionalAttackGrammar = read("docs/localization/upgrades/v0.44.1/conditional-attack-grammar-review.json");
const extendedSourceTraitsFirst = read("docs/localization/upgrades/v0.44.1/extended-source-traits-first-review.json");
const extendedSourceTraitsSecond = read("docs/localization/upgrades/v0.44.1/extended-source-traits-second-review.json");
const extendedSourceTraitsThird = read("docs/localization/upgrades/v0.44.1/extended-source-traits-third-review.json");
const extendedSourceTraitsFourth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-fourth-review.json");
const extendedSourceTraitsFifth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-fifth-review.json");
const extendedSourceTraitsSixth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-sixth-review.json");
const extendedSourceTraitsSeventh = read("docs/localization/upgrades/v0.44.1/extended-source-traits-seventh-review.json");
const extendedSourceTraitsEighth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-eighth-review.json");
const extendedSourceTraitsNinth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-ninth-review.json");
const extendedSourceTraitsTenth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-tenth-review.json");
const extendedSourceTraitsEleventh = read("docs/localization/upgrades/v0.44.1/extended-source-traits-eleventh-review.json");
const extendedSourceTraitsTwelfth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-twelfth-review.json");
const sourceBoundShortMultiattacks = read("docs/localization/upgrades/v0.44.1/source-bound-short-multiattacks-review.json");
const extendedSourceTraitsThirteenth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-thirteenth-review.json");
const sourceBoundConjunctiveMultiattacks = read("docs/localization/upgrades/v0.44.1/source-bound-conjunctive-multiattacks-review.json");
const extendedSourceTraitsFourteenth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-fourteenth-review.json");
const extendedSourceTraitsFifteenth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-fifteenth-review.json");
const extendedSourceTraitsSixteenth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-sixteenth-review.json");
const extendedSourceTraitsSeventeenth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-seventeenth-review.json");
const extendedSourceTraitsEighteenth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-eighteenth-review.json");
const extendedSourceTraitsNineteenth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-nineteenth-review.json");
const extendedSourceTraitsTwentieth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-twentieth-review.json");
const extendedSourceTraitsTwentyFirst = read("docs/localization/upgrades/v0.44.1/extended-source-traits-twenty-first-review.json");
const extendedSourceTraitsTwentySecond = read("docs/localization/upgrades/v0.44.1/extended-source-traits-twenty-second-review.json");
const extendedSourceTraitsTwentyThird = read("docs/localization/upgrades/v0.44.1/extended-source-traits-twenty-third-review.json");
const extendedSourceTraitsTwentyFourth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-twenty-fourth-review.json");
const sourceBoundAdverbMultiattacks = read("docs/localization/upgrades/v0.44.1/source-bound-adverb-multiattacks-review.json");
const extendedSourceTraitsTwentyFifth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-twenty-fifth-review.json");
const extendedSourceTraitsTwentySixth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-twenty-sixth-review.json");
const extendedSourceTraitsTwentySeventh = read("docs/localization/upgrades/v0.44.1/extended-source-traits-twenty-seventh-review.json");
const extendedSourceTraitsTwentyEighth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-twenty-eighth-review.json");
const extendedSourceTraitsTwentyNinth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-twenty-ninth-review.json");
const extendedSourceTraitsThirtieth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-thirtieth-review.json");
const extendedSourceTraitsThirtyFirst = read("docs/localization/upgrades/v0.44.1/extended-source-traits-thirty-first-review.json");
const extendedSourceTraitsThirtySecond = read("docs/localization/upgrades/v0.44.1/extended-source-traits-thirty-second-review.json");
const extendedSourceTraitsThirtyThird = read("docs/localization/upgrades/v0.44.1/extended-source-traits-thirty-third-review.json");
const extendedSourceTraitsThirtyFourth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-thirty-fourth-review.json");
const extendedSourceTraitsThirtyFifth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-thirty-fifth-review.json");
const extendedSourceTraitsThirtySixth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-thirty-sixth-review.json");
const extendedSourceTraitsThirtySeventh = read("docs/localization/upgrades/v0.44.1/extended-source-traits-thirty-seventh-review.json");
const extendedSourceTraitsThirtyEighth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-thirty-eighth-review.json");
const extendedSourceTraitsThirtyNinth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-thirty-ninth-review.json");
const extendedSourceTraitsFortieth = read("docs/localization/upgrades/v0.44.1/extended-source-traits-fortieth-review.json");
const extendedSourceTraitsFortyFirst = read("docs/localization/upgrades/v0.44.1/extended-source-traits-forty-first-review.json");
const sourceBoundExactActionReuse = read("docs/localization/upgrades/v0.44.1/source-bound-exact-action-reuse-review.json");
const extendedSourceActionsFirst = read("docs/localization/upgrades/v0.44.1/extended-source-actions-first-review.json");
const extendedSourceActionsSecond = read("docs/localization/upgrades/v0.44.1/extended-source-actions-second-review.json");
const akkorokamuiMissingActions = read("docs/localization/upgrades/v0.44.1/akkorokamui-missing-actions-review.json");
const extendedSourceActionsThird = read("docs/localization/upgrades/v0.44.1/extended-source-actions-third-review.json");
const extendedSourceActionsFourth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fourth-review.json");
const shortBonusActionsFirst = read("docs/localization/upgrades/v0.44.1/short-bonus-actions-first-review.json");
const shortBonusActionsSecond = read("docs/localization/upgrades/v0.44.1/short-bonus-actions-second-review.json");
const sourceBoundExactActionReuseSecond = read("docs/localization/upgrades/v0.44.1/source-bound-exact-action-reuse-second-review.json");
const extendedSourceActionsFifth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifth-review.json");
const extendedSourceActionsSixth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixth-review.json");
const extendedSourceActionsSeventh = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventh-review.json");
const extendedSourceActionsEighth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighth-review.json");
const extendedSourceActionsNinth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninth-review.json");
const extendedSourceActionsTenth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-tenth-review.json");
const recoveredPublishedQuartet = read("docs/localization/upgrades/v0.44.1/recovered-published-quartet-review.json");
const extendedSourceActionsEleventh = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eleventh-review.json");
const publishedOptionJoins = read("docs/localization/upgrades/v0.44.1/published-option-joins-review.json");
const publishedOptionFragments = read("docs/localization/upgrades/v0.44.1/published-option-fragments-review.json");
const extendedSourceActionsTwelfth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twelfth-review.json");
const extendedSourceActionsThirteenth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirteenth-review.json");
const extendedSourceActionsFourteenth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fourteenth-review.json");
const extendedSourceActionsFifteenth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifteenth-review.json");
const extendedSourceActionsSixteenth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixteenth-review.json");
const bloodHagOptions = read("docs/localization/upgrades/v0.44.1/blood-hag-options-review.json");
const extendedSourceActionsSeventeenth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventeenth-review.json");
const extendedSourceActionsEighteenth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighteenth-review.json");
const extendedSourceActionsNineteenth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-nineteenth-review.json");
const broodmotherRecovery = read("docs/localization/upgrades/v0.44.1/broodmother-published-recovery-review.json");
const extendedSourceActionsTwentieth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twentieth-review.json");
const extendedSourceActionsTwentyFirst = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twenty-first-review.json");
const cambiumHumorsRecovery = read("docs/localization/upgrades/v0.44.1/cambium-humors-recovery-review.json");
const extendedSourceActionsTwentySecond = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twenty-second-review.json");
const leadershipSourceIntegrity = read("docs/localization/upgrades/v0.44.1/leadership-source-integrity-review.json");
const extendedSourceActionsTwentyThird = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twenty-third-review.json");
const extendedSourceActionsTwentyFourth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twenty-fourth-review.json");
const cityWatchOrders = read("docs/localization/upgrades/v0.44.1/city-watch-orders-recovery-review.json");
const extendedSourceActionsTwentyFifth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twenty-fifth-review.json");
const extendedSourceActionsTwentySixth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twenty-sixth-review.json");
const extendedSourceActionsTwentySeventh = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twenty-seventh-review.json");
const extendedSourceActionsTwentyEighth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twenty-eighth-review.json");
const wallIceZombieIntegrity = read("docs/localization/upgrades/v0.44.1/wall-ice-zombie-integrity-review.json");
const extendedSourceActionsTwentyNinth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twenty-ninth-review.json");
const darakhulConscriptionIntegrity = read("docs/localization/upgrades/v0.44.1/darakhul-conscription-integrity-review.json");
const extendedSourceActionsThirtieth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirtieth-review.json");
const myconidSporesIntegrity = read("docs/localization/upgrades/v0.44.1/myconid-spores-integrity-review.json");
const extendedSourceActionsThirtyFirst = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-first-review.json");
const extendedSourceActionsThirtySecond = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-second-review.json");
const extendedSourceActionsThirtyThird = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-third-review.json");
const sourceBoundExactActionReuseThird = read("docs/localization/upgrades/v0.44.1/source-bound-exact-action-reuse-third-review.json");
const extendedSourceActionsThirtyFourth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-fourth-review.json");
const djinniWhirlwindIntegrity = read("docs/localization/upgrades/v0.44.1/djinni-whirlwind-integrity-review.json");
const extendedSourceActionsThirtyFifth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-fifth-review.json");
const engineCorrectedSourceActions = read("docs/localization/upgrades/v0.44.1/engine-corrected-source-actions-review.json");
const extendedSourceActionsThirtySixth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-sixth-review.json");
const missingPublishedOwnerActions = read("docs/localization/upgrades/v0.44.1/missing-published-owner-actions-review.json");
const extendedSourceActionsThirtySeventh = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-seventh-review.json");
const extendedSourceActionsThirtyEighth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-eighth-review.json");
const ringmageSourceIntegrity = read("docs/localization/upgrades/v0.44.1/ringmage-source-integrity-review.json");
const sourceBoundMultiattackFollowups = read("docs/localization/upgrades/v0.44.1/source-bound-multiattack-followups-review.json");
const extendedSourceActionsThirtyNinth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-ninth-review.json");
const einherjarBlessingIntegrity = read("docs/localization/upgrades/v0.44.1/einherjar-blessing-integrity-review.json");
const extendedSourceActionsFortieth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fortieth-review.json");
const extendedSourceActionsFortyFirst = read("docs/localization/upgrades/v0.44.1/extended-source-actions-forty-first-review.json");
const faerieEyeOptionsIntegrity = read("docs/localization/upgrades/v0.44.1/faerie-eye-options-integrity-review.json");
const extendedSourceActionsFortySecond = read("docs/localization/upgrades/v0.44.1/extended-source-actions-forty-second-review.json");
const solarCommandIntegrity = read("docs/localization/upgrades/v0.44.1/solar-command-integrity-review.json");
const extendedSourceActionsFortyThird = read("docs/localization/upgrades/v0.44.1/extended-source-actions-forty-third-review.json");
const extendedSourceActionsFortyFourth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-forty-fourth-review.json");
const fateEaterTableIntegrity = read("docs/localization/upgrades/v0.44.1/fate-eater-table-integrity-review.json");
const extendedSourceActionsFortyFifth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-forty-fifth-review.json");
const savantSoulIntegrity = read("docs/localization/upgrades/v0.44.1/savant-soul-integrity-review.json");
const extendedSourceActionsFortySixth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-forty-sixth-review.json");
const clippedShieldHeadings = read("docs/localization/upgrades/v0.44.1/clipped-shield-headings-review.json");
const firetamerBoundaryIntegrity = read("docs/localization/upgrades/v0.44.1/firetamer-boundary-integrity-review.json");
const extendedSourceActionsFortySeventh = read("docs/localization/upgrades/v0.44.1/extended-source-actions-forty-seventh-review.json");
const extendedSourceActionsFortyEighth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-forty-eighth-review.json");
const extendedSourceActionsFortyNinth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-forty-ninth-review.json");
const extendedSourceActionsFiftieth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fiftieth-review.json");
const extendedSourceActionsFiftyFirst = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifty-first-review.json");
const extendedSourceActionsFiftySecond = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifty-second-review.json");
const sourceBoundExactActionReuseFourth = read("docs/localization/upgrades/v0.44.1/source-bound-exact-action-reuse-fourth-review.json");
const remainingLegendaryDefinitions = read("docs/localization/upgrades/v0.44.1/remaining-legendary-definitions-review.json");
const legendaryRouteSourceActions = read("docs/localization/upgrades/v0.44.1/legendary-route-source-actions-review.json");
const lordZombieSourceActions = read("docs/localization/upgrades/v0.44.1/lord-zombie-source-actions-review.json");
const extendedSourceActionsFiftyThird = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifty-third-review.json");
const greaterSphinxRuleIntegrity = read("docs/localization/upgrades/v0.44.1/greater-sphinx-rule-integrity-review.json");
const extendedSourceActionsFiftyFourth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifty-fourth-review.json");
const extendedSourceActionsFiftyFifth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifty-fifth-review.json");
const extendedSourceActionsFiftySixth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifty-sixth-review.json");
const gugSwallowIntegrity = read("docs/localization/upgrades/v0.44.1/gug-swallow-integrity-review.json");
const extendedSourceActionsFiftySeventh = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifty-seventh-review.json");
const extendedSourceActionsFiftyEighth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifty-eighth-review.json");
const extendedSourceActionsFiftyNinth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifty-ninth-review.json");
const extendedSourceActionsSixtieth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixtieth-review.json");
const extendedSourceActionsSixtyFirst = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixty-first-review.json");
const extendedSourceActionsSixtySecond = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixty-second-review.json");
const hundunBabbleIntegrity = read("docs/localization/upgrades/v0.44.1/hundun-babble-integrity-review.json");
const sourceBoundExactActionReuseFifth = read("docs/localization/upgrades/v0.44.1/source-bound-exact-action-reuse-fifth-review.json");
const extendedSourceActionsSixtyThird = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixty-third-review.json");
const ijiraqBoundaryIntegrity = read("docs/localization/upgrades/v0.44.1/ijiraq-boundary-integrity-review.json");
const extendedSourceActionsSixtyFourth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixty-fourth-review.json");
const bodyThiefIntegrity = read("docs/localization/upgrades/v0.44.1/body-thief-integrity-review.json");
const extendedSourceActionsSixtyFifth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixty-fifth-review.json");
const hraesvelgrSwallowIntegrity = read("docs/localization/upgrades/v0.44.1/hraesvelgr-swallow-integrity-review.json");
const extendedSourceActionsSixtySixth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixty-sixth-review.json");
const iaaffratInhabitIntegrity = read("docs/localization/upgrades/v0.44.1/iaaffrat-inhabit-integrity-review.json");
const extendedSourceActionsSixtySeventh = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixty-seventh-review.json");
const kitsuneBoundaryIntegrity = read("docs/localization/upgrades/v0.44.1/kitsune-boundary-integrity-review.json");
const extendedSourceActionsSixtyEighth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixty-eighth-review.json");
const extendedSourceActionsSixtyNinth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixty-ninth-review.json");
const extendedSourceActionsSeventieth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventieth-review.json");
const extendedSourceActionsSeventyFirst = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventy-first-review.json");
const extendedSourceActionsSeventySecond = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventy-second-review.json");
const fallingFortunesIntegrity = read("docs/localization/upgrades/v0.44.1/falling-fortunes-integrity-review.json");
const extendedSourceActionsSeventyThird = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventy-third-review.json");
const extendedSourceActionsSeventyFourth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventy-fourth-review.json");
const libraryFamiliarIntegrity = read("docs/localization/upgrades/v0.44.1/library-familiar-integrity-review.json");
const extendedSourceActionsSeventyFifth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventy-fifth-review.json");
const mastiffPaginationIntegrity = read("docs/localization/upgrades/v0.44.1/mastiff-pagination-integrity-review.json");
const extendedSourceActionsSeventySixth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventy-sixth-review.json");
const extendedSourceActionsSeventySeventh = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventy-seventh-review.json");
const extendedSourceActionsSeventyEighth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventy-eighth-review.json");
const extendedSourceActionsSeventyNinth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventy-ninth-review.json");
const morkoCurseIntegrity = read("docs/localization/upgrades/v0.44.1/morko-curse-integrity-review.json");
const extendedSourceActionsEightieth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eightieth-review.json");
const extendedSourceActionsEightyFirst = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighty-first-review.json");
const extendedSourceActionsEightySecond = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighty-second-review.json");
const nightHagSorrowIntegrity = read("docs/localization/upgrades/v0.44.1/night-hag-sorrow-integrity-review.json");
const extendedSourceActionsEightyThird = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighty-third-review.json");
const extendedSourceActionsEightyFourth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighty-fourth-review.json");
const extendedSourceActionsEightyFifth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighty-fifth-review.json");
const artisanCursesIntegrity = read("docs/localization/upgrades/v0.44.1/artisan-curses-integrity-review.json");
const extendedSourceActionsEightySixth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighty-sixth-review.json");
const extendedSourceActionsEightySeventh = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighty-seventh-review.json");
const ostinatoSymbiosisIntegrity = read("docs/localization/upgrades/v0.44.1/ostinato-symbiosis-integrity-review.json");
const extendedSourceActionsEightyEighth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighty-eighth-review.json");
const extendedSourceActionsEightyNinth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighty-ninth-review.json");
const phoenixbornMultiattackIntegrity = read("docs/localization/upgrades/v0.44.1/phoenixborn-multiattack-integrity-review.json");
const extendedSourceActionsNinetieth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninetieth-review.json");
const pixieChoicesIntegrity = read("docs/localization/upgrades/v0.44.1/pixie-choices-integrity-review.json");
const extendedSourceActionsNinetyFirst = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninety-first-review.json");
const extendedSourceActionsNinetySecond = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninety-second-review.json");
const qorgethBiteIntegrity = read("docs/localization/upgrades/v0.44.1/qorgeth-bite-integrity-review.json");
const extendedSourceActionsNinetyThird = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninety-third-review.json");
const extendedSourceActionsNinetyFourth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninety-fourth-review.json");
const extendedSourceActionsNinetyFifth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninety-fifth-review.json");
const extendedSourceActionsNinetySixth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninety-sixth-review.json");
const extendedSourceActionsNinetySeventh = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninety-seventh-review.json");
const sapPossessionIntegrity = read("docs/localization/upgrades/v0.44.1/sap-possession-integrity-review.json");
const a5eWormRegurgitationIntegrity = read("docs/localization/upgrades/v0.44.1/a5e-worm-regurgitation-integrity-review.json");
const extendedSourceActionsNinetyEighth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninety-eighth-review.json");
const sathaqSwallowIntegrity = read("docs/localization/upgrades/v0.44.1/sathaq-swallow-integrity-review.json");
const extendedSourceActionsNinetyNinth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninety-ninth-review.json");
const selangPipingIntegrity = read("docs/localization/upgrades/v0.44.1/selang-piping-integrity-review.json");
const extendedSourceActionsOneHundredth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundredth-review.json");
const extendedSourceActionsOneHundredFirst = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-first-review.json");
const extendedSourceActionsOneHundredSecond = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-second-review.json");
const extendedSourceActionsOneHundredThird = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-third-review.json");
const extendedSourceActionsOneHundredFourth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-fourth-review.json");
const fenrisSwallowIntegrity = read("docs/localization/upgrades/v0.44.1/fenris-swallow-integrity-review.json");
const sparkInhabitIntegrity = read("docs/localization/upgrades/v0.44.1/spark-inhabit-integrity-review.json");
const extendedSourceActionsOneHundredFifth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-fifth-review.json");
const sphinxChoicesIntegrity = read("docs/localization/upgrades/v0.44.1/sphinx-choices-integrity-review.json");
const extendedSourceActionsOneHundredSixth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-sixth-review.json");
const extendedSourceActionsOneHundredSeventh = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-seventh-review.json");
const extendedSourceActionsOneHundredEighth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-eighth-review.json");
const extendedSourceActionsOneHundredNinth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-ninth-review.json");
const stryxFamiliarIntegrity = read("docs/localization/upgrades/v0.44.1/stryx-familiar-integrity-review.json");
const extendedSourceActionsOneHundredTenth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-tenth-review.json");
const titanicIntegrity = read("docs/localization/upgrades/v0.44.1/titanic-integrity-review.json");
const extendedSourceActionsOneHundredEleventh = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-eleventh-review.json");
const trapsmithChoicesIntegrity = read("docs/localization/upgrades/v0.44.1/trapsmith-choices-integrity-review.json");
const extendedSourceActionsOneHundredTwelfth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-twelfth-review.json");
const troglodyteDiseaseIntegrity = read("docs/localization/upgrades/v0.44.1/troglodyte-disease-integrity-review.json");
const extendedSourceActionsOneHundredThirteenth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-thirteenth-review.json");
const extendedSourceActionsOneHundredFourteenth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-fourteenth-review.json");
const extendedSourceActionsOneHundredFifteenth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-fifteenth-review.json");
const vellsoDiseaseIntegrity = read("docs/localization/upgrades/v0.44.1/vellso-disease-integrity-review.json");
const extendedSourceActionsOneHundredSixteenth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-sixteenth-review.json");
const vilaChoicesIntegrity = read("docs/localization/upgrades/v0.44.1/vila-choices-integrity-review.json");
const extendedSourceActionsOneHundredSeventeenth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-seventeenth-review.json");
const extendedSourceActionsOneHundredEighteenth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-eighteenth-review.json");
const extendedSourceActionsOneHundredNineteenth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-nineteenth-review.json");
const waterLeaperSwallowIntegrity = read("docs/localization/upgrades/v0.44.1/water-leaper-swallow-integrity-review.json");
const extendedSourceActionsOneHundredTwentieth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-twentieth-review.json");
const witchlightFamiliarIntegrity = read("docs/localization/upgrades/v0.44.1/witchlight-familiar-integrity-review.json");
const extendedSourceActionsOneHundredTwentyFirst = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-twenty-first-review.json");
const extendedSourceActionsOneHundredTwentySecond = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-twenty-second-review.json");
const extendedSourceActionsOneHundredTwentyThird = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-twenty-third-review.json");
const youngVoidGravityIntegrity = read("docs/localization/upgrades/v0.44.1/young-void-gravity-integrity-review.json");
const extendedSourceActionsOneHundredTwentyFourth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-twenty-fourth-review.json");
const zimwiSwallowIntegrity = read("docs/localization/upgrades/v0.44.1/zimwi-swallow-integrity-review.json");
const misplacedCreatureLoreIntegrity = read("docs/localization/upgrades/v0.44.1/misplaced-creature-lore-integrity-review.json");
const dokkaebiBangmangiIntegrity = read("docs/localization/upgrades/v0.44.1/dokkaebi-bangmangi-integrity-review.json");
const extendedSourceActionsOneHundredTwentyFifth = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-twenty-fifth-review.json");
const a5eSourceBoundariesIntegrity = read("docs/localization/upgrades/v0.44.1/a5e-source-boundaries-integrity-review.json");
const additionalBindings = new Set([...matchingBindings, ...[...completeAttacks.entries, ...completeTraits.entries, ...reusedAbilities.entries, ...additionalTraits.entries, ...multiattackReview.entries, ...supplementalTraits.entries, ...innateSpells.entries, ...sensesMovement.entries, ...qualifiedInnate.entries, ...publishedSpellcasting.entries, ...legendaryResistance.entries, ...regeneration.entries, ...packTactics.entries, ...sensesMotionLight.entries, ...evasionEscape.entries, ...sensesIntrinsic.entries, ...completeAttackAdditions.entries, ...conditionalAttacks.entries, ...multiattackAdditions.entries, ...frightfulWings.entries, ...visibilityAbilities.entries, ...movementAssault.entries, ...grapplingAttacks.entries, ...poisonAttacks.entries, ...multiattackFollowup.entries, ...elementalBreaths.entries, ...additionalBreaths.entries, ...completeStatAttacks.entries, ...reviewedStatAttacks.entries, ...structuredMultiattacks.entries, ...statAttackSourceVariants.entries, ...exactDefinitionReuse.entries, ...basicMovementActions.entries, ...shortIntrinsicTraits.entries, ...shortLinkedActions.entries, ...psionicElemental.entries, ...titleBoundMultiattacks.entries, ...linkedDependencies.entries, ...boundaryTraits.entries, ...compoundMultiattacks.entries, ...saveBoundaryTraits.entries, ...sourceFollowups.entries, ...shapeDefinitions.entries, ...shortSourceDefinitions.entries, ...approvedAttackMultiattacks.entries, ...publishedActorMultiattacks.entries, ...compactTraitFollowups.entries, ...compactTraitSecond.entries, ...compactTraitThird.entries, ...compactTraitFourth.entries, ...compactTraitLast.entries, ...sourceMarkerFollowups.entries, ...bfrdStatusBreaths.entries, ...bfrdMetallicMultiattacks.entries, ...a5eVampireLinked.entries, ...mediumIntrinsicTraits.entries, ...mediumIntrinsicSecond.entries, ...mediumIntrinsicThird.entries, ...mediumIntrinsicFourth.entries, ...mediumIntrinsicFifth.entries, ...mediumIntrinsicSixth.entries, ...mediumIntrinsicSeventh.entries, ...mediumIntrinsicEighth.entries, ...mediumIntrinsicNinth.entries, ...mediumIntrinsicTenth.entries, ...mediumIntrinsicEleventh.entries, ...mediumIntrinsicTwelfth.entries, ...mediumIntrinsicThirteenth.entries, ...longIntrinsicFirst.entries, ...longIntrinsicSecond.entries, ...sourceWordingFollowups.entries, ...singleSaveAttacks.entries, ...longIntrinsicThird.entries, ...linkedMultiattackFollowups.entries, ...longIntrinsicFourth.entries, ...longIntrinsicFifth.entries, ...longIntrinsicSixth.entries, ...longIntrinsicSeventh.entries, ...longIntrinsicEighth.entries, ...longIntrinsicNinth.entries, ...linkedMultiattackSecond.entries, ...conditionalAttackGrammar.entries, ...extendedSourceTraitsFirst.entries, ...extendedSourceTraitsSecond.entries, ...extendedSourceTraitsThird.entries, ...extendedSourceTraitsFourth.entries, ...extendedSourceTraitsFifth.entries, ...extendedSourceTraitsSixth.entries, ...extendedSourceTraitsSeventh.entries, ...extendedSourceTraitsEighth.entries, ...extendedSourceTraitsNinth.entries, ...extendedSourceTraitsTenth.entries, ...extendedSourceTraitsEleventh.entries, ...extendedSourceTraitsTwelfth.entries, ...sourceBoundShortMultiattacks.entries, ...extendedSourceTraitsThirteenth.entries, ...sourceBoundConjunctiveMultiattacks.entries, ...extendedSourceTraitsFourteenth.entries, ...extendedSourceTraitsFifteenth.entries, ...extendedSourceTraitsSixteenth.entries, ...extendedSourceTraitsSeventeenth.entries, ...extendedSourceTraitsEighteenth.entries, ...extendedSourceTraitsNineteenth.entries, ...extendedSourceTraitsTwentieth.entries, ...extendedSourceTraitsTwentyFirst.entries, ...extendedSourceTraitsTwentySecond.entries, ...extendedSourceTraitsTwentyThird.entries, ...extendedSourceTraitsTwentyFourth.entries, ...sourceBoundAdverbMultiattacks.entries, ...extendedSourceTraitsTwentyFifth.entries, ...extendedSourceTraitsTwentySixth.entries, ...extendedSourceTraitsTwentySeventh.entries, ...extendedSourceTraitsTwentyEighth.entries, ...extendedSourceTraitsTwentyNinth.entries, ...extendedSourceTraitsThirtieth.entries, ...extendedSourceTraitsThirtyFirst.entries, ...extendedSourceTraitsThirtySecond.entries, ...extendedSourceTraitsThirtyThird.entries, ...extendedSourceTraitsThirtyFourth.entries, ...extendedSourceTraitsThirtyFifth.entries, ...extendedSourceTraitsThirtySixth.entries, ...extendedSourceTraitsThirtySeventh.entries, ...extendedSourceTraitsThirtyEighth.entries, ...extendedSourceTraitsThirtyNinth.entries, ...extendedSourceTraitsFortieth.entries, ...extendedSourceTraitsFortyFirst.entries, ...sourceBoundExactActionReuse.entries, ...extendedSourceActionsFirst.entries, ...extendedSourceActionsSecond.entries, ...akkorokamuiMissingActions.entries, ...extendedSourceActionsThird.entries, ...extendedSourceActionsFourth.entries, ...shortBonusActionsFirst.entries, ...shortBonusActionsSecond.entries, ...sourceBoundExactActionReuseSecond.entries, ...extendedSourceActionsFifth.entries, ...extendedSourceActionsSixth.entries, ...extendedSourceActionsSeventh.entries, ...extendedSourceActionsEighth.entries, ...extendedSourceActionsNinth.entries, ...extendedSourceActionsTenth.entries, ...recoveredPublishedQuartet.entries, ...extendedSourceActionsEleventh.entries, ...publishedOptionJoins.entries, ...publishedOptionFragments.entries, ...extendedSourceActionsTwelfth.entries, ...extendedSourceActionsThirteenth.entries, ...extendedSourceActionsFourteenth.entries, ...extendedSourceActionsFifteenth.entries, ...extendedSourceActionsSixteenth.entries, ...bloodHagOptions.entries, ...extendedSourceActionsSeventeenth.entries, ...extendedSourceActionsEighteenth.entries, ...extendedSourceActionsNineteenth.entries, ...broodmotherRecovery.entries, ...extendedSourceActionsTwentieth.entries, ...extendedSourceActionsTwentyFirst.entries, ...cambiumHumorsRecovery.entries, ...extendedSourceActionsTwentySecond.entries, ...leadershipSourceIntegrity.entries, ...extendedSourceActionsTwentyThird.entries, ...extendedSourceActionsTwentyFourth.entries, ...cityWatchOrders.entries, ...extendedSourceActionsTwentyFifth.entries, ...extendedSourceActionsTwentySixth.entries, ...extendedSourceActionsTwentySeventh.entries, ...extendedSourceActionsTwentyEighth.entries, ...wallIceZombieIntegrity.entries, ...extendedSourceActionsTwentyNinth.entries, ...darakhulConscriptionIntegrity.entries, ...extendedSourceActionsThirtieth.entries, ...myconidSporesIntegrity.entries, ...extendedSourceActionsThirtyFirst.entries, ...extendedSourceActionsThirtySecond.entries, ...extendedSourceActionsThirtyThird.entries, ...sourceBoundExactActionReuseThird.entries, ...extendedSourceActionsThirtyFourth.entries, ...djinniWhirlwindIntegrity.entries, ...extendedSourceActionsThirtyFifth.entries, ...engineCorrectedSourceActions.entries, ...extendedSourceActionsThirtySixth.entries, ...missingPublishedOwnerActions.entries, ...extendedSourceActionsThirtySeventh.entries, ...extendedSourceActionsThirtyEighth.entries, ...ringmageSourceIntegrity.entries, ...sourceBoundMultiattackFollowups.entries, ...extendedSourceActionsThirtyNinth.entries, ...einherjarBlessingIntegrity.entries, ...extendedSourceActionsFortieth.entries, ...extendedSourceActionsFortyFirst.entries, ...faerieEyeOptionsIntegrity.entries, ...extendedSourceActionsFortySecond.entries, ...solarCommandIntegrity.entries, ...extendedSourceActionsFortyThird.entries, ...extendedSourceActionsFortyFourth.entries, ...fateEaterTableIntegrity.entries, ...extendedSourceActionsFortyFifth.entries, ...savantSoulIntegrity.entries, ...extendedSourceActionsFortySixth.entries, ...clippedShieldHeadings.entries, ...firetamerBoundaryIntegrity.entries, ...extendedSourceActionsFortySeventh.entries, ...extendedSourceActionsFortyEighth.entries, ...extendedSourceActionsFortyNinth.entries, ...extendedSourceActionsFiftieth.entries, ...extendedSourceActionsFiftyFirst.entries, ...extendedSourceActionsFiftySecond.entries, ...sourceBoundExactActionReuseFourth.entries, ...remainingLegendaryDefinitions.entries, ...legendaryRouteSourceActions.entries, ...lordZombieSourceActions.entries, ...extendedSourceActionsFiftyThird.entries, ...greaterSphinxRuleIntegrity.entries, ...extendedSourceActionsFiftyFourth.entries, ...extendedSourceActionsFiftyFifth.entries, ...extendedSourceActionsFiftySixth.entries, ...gugSwallowIntegrity.entries, ...extendedSourceActionsFiftySeventh.entries, ...extendedSourceActionsFiftyEighth.entries, ...extendedSourceActionsFiftyNinth.entries, ...extendedSourceActionsSixtieth.entries, ...extendedSourceActionsSixtyFirst.entries, ...extendedSourceActionsSixtySecond.entries, ...hundunBabbleIntegrity.entries, ...sourceBoundExactActionReuseFifth.entries, ...extendedSourceActionsSixtyThird.entries, ...ijiraqBoundaryIntegrity.entries, ...extendedSourceActionsSixtyFourth.entries, ...bodyThiefIntegrity.entries, ...extendedSourceActionsSixtyFifth.entries, ...hraesvelgrSwallowIntegrity.entries, ...extendedSourceActionsSixtySixth.entries, ...iaaffratInhabitIntegrity.entries, ...extendedSourceActionsSixtySeventh.entries, ...kitsuneBoundaryIntegrity.entries, ...extendedSourceActionsSixtyEighth.entries, ...extendedSourceActionsSixtyNinth.entries, ...extendedSourceActionsSeventieth.entries, ...extendedSourceActionsSeventyFirst.entries, ...extendedSourceActionsSeventySecond.entries, ...fallingFortunesIntegrity.entries, ...extendedSourceActionsSeventyThird.entries, ...extendedSourceActionsSeventyFourth.entries, ...libraryFamiliarIntegrity.entries, ...extendedSourceActionsSeventyFifth.entries, ...mastiffPaginationIntegrity.entries, ...extendedSourceActionsSeventySixth.entries, ...extendedSourceActionsSeventySeventh.entries, ...extendedSourceActionsSeventyEighth.entries, ...extendedSourceActionsSeventyNinth.entries, ...morkoCurseIntegrity.entries, ...extendedSourceActionsEightieth.entries, ...extendedSourceActionsEightyFirst.entries, ...extendedSourceActionsEightySecond.entries, ...nightHagSorrowIntegrity.entries, ...extendedSourceActionsEightyThird.entries, ...extendedSourceActionsEightyFourth.entries, ...extendedSourceActionsEightyFifth.entries, ...artisanCursesIntegrity.entries, ...extendedSourceActionsEightySixth.entries, ...extendedSourceActionsEightySeventh.entries, ...ostinatoSymbiosisIntegrity.entries, ...extendedSourceActionsEightyEighth.entries, ...extendedSourceActionsEightyNinth.entries, ...phoenixbornMultiattackIntegrity.entries, ...extendedSourceActionsNinetieth.entries, ...pixieChoicesIntegrity.entries, ...extendedSourceActionsNinetyFirst.entries, ...extendedSourceActionsNinetySecond.entries, ...qorgethBiteIntegrity.entries, ...extendedSourceActionsNinetyThird.entries, ...extendedSourceActionsNinetyFourth.entries, ...extendedSourceActionsNinetyFifth.entries, ...extendedSourceActionsNinetySixth.entries, ...extendedSourceActionsNinetySeventh.entries, ...sapPossessionIntegrity.entries, ...a5eWormRegurgitationIntegrity.entries, ...extendedSourceActionsNinetyEighth.entries, ...sathaqSwallowIntegrity.entries, ...extendedSourceActionsNinetyNinth.entries, ...selangPipingIntegrity.entries, ...extendedSourceActionsOneHundredth.entries, ...extendedSourceActionsOneHundredFirst.entries, ...extendedSourceActionsOneHundredSecond.entries, ...extendedSourceActionsOneHundredThird.entries, ...extendedSourceActionsOneHundredFourth.entries, ...fenrisSwallowIntegrity.entries, ...sparkInhabitIntegrity.entries, ...extendedSourceActionsOneHundredFifth.entries, ...sphinxChoicesIntegrity.entries, ...extendedSourceActionsOneHundredSixth.entries, ...extendedSourceActionsOneHundredSeventh.entries, ...extendedSourceActionsOneHundredEighth.entries, ...extendedSourceActionsOneHundredNinth.entries, ...stryxFamiliarIntegrity.entries, ...extendedSourceActionsOneHundredTenth.entries, ...titanicIntegrity.entries, ...extendedSourceActionsOneHundredEleventh.entries, ...trapsmithChoicesIntegrity.entries, ...extendedSourceActionsOneHundredTwelfth.entries, ...troglodyteDiseaseIntegrity.entries, ...extendedSourceActionsOneHundredThirteenth.entries, ...extendedSourceActionsOneHundredFourteenth.entries, ...extendedSourceActionsOneHundredFifteenth.entries, ...vellsoDiseaseIntegrity.entries, ...extendedSourceActionsOneHundredSixteenth.entries, ...vilaChoicesIntegrity.entries, ...extendedSourceActionsOneHundredSeventeenth.entries, ...extendedSourceActionsOneHundredEighteenth.entries, ...extendedSourceActionsOneHundredNineteenth.entries, ...waterLeaperSwallowIntegrity.entries, ...extendedSourceActionsOneHundredTwentieth.entries, ...witchlightFamiliarIntegrity.entries, ...extendedSourceActionsOneHundredTwentyFirst.entries, ...extendedSourceActionsOneHundredTwentySecond.entries, ...extendedSourceActionsOneHundredTwentyThird.entries, ...youngVoidGravityIntegrity.entries, ...extendedSourceActionsOneHundredTwentyFourth.entries, ...zimwiSwallowIntegrity.entries, ...misplacedCreatureLoreIntegrity.entries, ...dokkaebiBangmangiIntegrity.entries, ...extendedSourceActionsOneHundredTwentyFifth.entries, ...a5eSourceBoundariesIntegrity.entries].map(row => `${row.registryKey}\0${row.ability}\0${row.sourceSha256}`)]);
assert.equal(abilityChecks, originalPrinted.entries.length + remainingPrinted.entries.length + additionalBindings.size, "Every registry entry belongs to an explicitly reviewed complete source");

const v2Classes = read(`${folder}v2-class-prose-review.json`);
assert.equal(v2Classes.entries.length, 45);
assert.equal(v2Classes.names.length, 55);
for (const row of v2Classes.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(displayRulesText("ru", row.english, row.slug), row.russian);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english), `${row.id}: source formula, ranges and levels`);
  const shape = text => parseRulesBlocks(text).map(block => [block.kind, ...(block.kind === "list" ? [block.items.length] : block.kind === "table" ? [block.rows.map(line => line.split(/(?<!\\)\|/).length)] : [])]);
  assert.deepEqual(shape(row.russian), shape(row.english), `${row.id}: paragraphs, headings, lists and tables`);
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/g, "").replace(/\*\*\([ab]\)\*\*/g, ""), /[A-Za-z]{2,}/);
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(displayRulesText(locale, row.english, row.slug), row.english);
}
for (const row of v2Classes.names) assert.equal(classFeatureName(row.classId, row.feature, "ru"), row.russian);
assert.equal(v2Classes.entries.find(row => row.id === "C013").sourceIssues.length, 1, "The source's truncated Famous paragraph remains documented");
assert.equal(v2Classes.entries.find(row => row.id === "C043").english, "[Column data]", "A missing source progression is not invented");

const authoredSubclasses = read(`${folder}authored-subclass-projection-review.json`).entries;
assert.equal(authoredSubclasses.length, 106);
assert.equal(authoredSubclasses.reduce((count, row) => count + row.bindings.length, 0), 540);
for (const row of authoredSubclasses) {
  const pair = bySource.get(row.sourceSha256);
  assert.ok(pair, `${row.slug}: complete importer projection is retained`);
  assert.equal(hash(pair.russian), row.russianSha256);
  assert.equal(displayRulesText("ru", pair.english, row.classId), pair.russian);
  assert.deepEqual(ruleQuantities(pair.russian), ruleQuantities(pair.english));
  assert.doesNotMatch(pair.russian.replace(/\b\d*d\d+s?\b/gi, ""), /[A-Za-z]{3,}/);
}
const authoredSpecies = read(`${folder}authored-species-projection-review.json`).entries;
assert.equal(authoredSpecies.length, 41);
assert.equal(authoredSpecies.reduce((count, row) => count + row.traits.length, 0), 174);
for (const row of authoredSpecies) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(displayRulesText("ru", row.english), row.russian);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+s?\b/gi, ""), /[A-Za-z]{3,}/);
}

for (const who of [undefined, "Капитан Ива", "Имя on my item_7"]) {
  const raw = who ? `I use my Potion of Healing on ${who}.` : "I use my Potion of Healing.";
  const intent = { card: "gear", action: "use", item: "Potion of Healing", ...(who ? { targetName: who } : {}) };
  const before = JSON.stringify(intent);
  const shown = displayHandCommand(raw, intent, "ru");
  assert.match(shown, /Я применяю/);
  assert.doesNotMatch(shown, /Potion of Healing/);
  if (who) assert.ok(shown.includes(who));
  for (const locale of ["en", "fr"]) assert.equal(displayHandCommand(raw, intent, locale), raw);
  assert.equal(displayHandCommand(`${raw} My own words.`, intent, "ru"), `${raw} My own words.`);
  assert.equal(JSON.stringify(intent), before);
}

const table = "| Название | Действие |\n|---|---|\n| Ловушка | Первая строка<br/>Вторая строка |";
const html = renderToStaticMarkup(createElement("div", null, renderRules(table, "ru")));
assert.match(html, /Первая строка<br\s*\/?>Вторая строка/);
assert.doesNotMatch(html, /&lt;br/);
const linked = renderToStaticMarkup(createElement("div", null, renderRules("[Испуг](page:conditions#frightened)", "ru")));
assert.match(linked, /href="\/rulebook\?page=conditions&amp;at=frightened"/);
const unsafe = renderToStaticMarkup(createElement("div", null, renderRules("[Авторское](javascript:alert(1)) <script>alert(1)</script>", "ru")));
assert.doesNotMatch(unsafe, /href=|<script>/);
const spellFootnotes = "Когти тьмы*, Погасить свет* и Ослепление тенью*. **Карающий удар.** *Настоящий курсив*.";
const footnoteMarkup = renderToStaticMarkup(createElement("div", null, renderRules(spellFootnotes, "ru")));
assert.equal(footnoteMarkup.match(/(?<=[а-яё])\*/gi)?.length, 3, "Trailing spell stars are footnotes rather than opening italics");
assert.match(footnoteMarkup, /<strong[^>]*>Карающий удар\.<\/strong>/);
assert.match(footnoteMarkup, /<em[^>]*>Настоящий курсив<\/em>/);
assert.equal(footnoteMarkup.match(/<em\b/g)?.length, 1);
const nested = renderToStaticMarkup(createElement("div", null, renderRules("_**Клинок.** Рукопашная атака оружием:_ +8\n\n**_Мультиатака._**\n\n**Выберите _одно_ действие**\n\n---", "ru")));
assert.match(nested, /<em[^>]*><strong[^>]*>Клинок\.<\/strong> Рукопашная атака оружием:<\/em> \+8/);
assert.match(nested, /<strong[^>]*>Мультиатака\.<\/strong>/);
assert.match(nested, /<strong[^>]*>Выберите <em[^>]*>одно<\/em> действие<\/strong>/);
assert.match(nested, /<hr\b/);
assert.doesNotMatch(nested, /\*\*|---/);
for (const locale of ["en", "fr"]) {
  const markup = renderToStaticMarkup(createElement("div", null, renderRules("*Italic* **Bold** [Link](https://example.com)", locale)));
  assert.match(markup, /<em[^>]*>Italic<\/em>/);
  assert.match(markup, /<strong[^>]*>Bold<\/strong>/);
  assert.match(markup, /href="https:\/\/example\.com"/);
}
for (const text of ["Choose +1 / +1", "Choose +2", "Choose +1 / +1 / +1"]) {
  const stream = await renderToReadableStream(createElement(LocaleProvider, { initialLocale: "ru" }, createElement(CardText, { text })));
  await stream.allReady;
  const markup = await new Response(stream).text();
  assert.doesNotMatch(markup, /Choose/);
  assert.match(markup, /Выбер/);
  assert.deepEqual(markup.match(/[+]\d+/g), text.match(/[+]\d+/g));
}

const languages = [...new Set([...STANDARD_LANGUAGES, ...LANGUAGES])];
for (const language of languages) {
  assert.notEqual(workshopLanguageName(language, "ru"), language, `${language}: existing saved language is displayed in Russian`);
  for (const locale of ["en", "fr"]) assert.equal(workshopLanguageName(language, locale), language);
}
for (const authored of ["Light", "Мой язык", "Auran of my home world"]) assert.equal(workshopLanguageName(authored, "ru"), authored);
const systemList = await renderToReadableStream(createElement(LocaleProvider, { initialLocale: "ru" }, createElement(SystemChipList, { items: ["arcana", "My own English choice"], options: ["arcana", "animal_handling", "simple", "martial"], onChange: () => {} })));
await systemList.allReady;
const choicesMarkup = await new Response(systemList).text();
for (const word of ["Магия", "Уход за животными", "Простое оружие", "Воинское оружие", "My own English choice"]) assert.ok(choicesMarkup.toLowerCase().includes(word.toLowerCase()), word);
for (const raw of [">arcana<", ">animal_handling<", ">simple<", ">martial<"]) assert.ok(!choicesMarkup.includes(raw));
for (const Component of [ClassFields, ArchetypeFields]) {
  const data = { classSlug: "fighter", levels: { "3": [{ n: "Extra Attack", d: "My own English feature description." }] } };
  for (const source of [undefined, "homebrew", "published"]) {
    const projected = source ? { ...data, copiedFrom: { source, slug: "fighter" } } : data;
    const stream = await renderToReadableStream(createElement(LocaleProvider, { initialLocale: "ru" }, createElement(Component, { data: projected, set: () => {} })));
    await stream.allReady;
    const markup = await new Response(stream).text();
    assert.ok(markup.includes(source === "published" ? 'value="Дополнительная атака"' : 'value="Extra Attack"'), "Only published feature names use the catalog's Russian name");
    assert.ok(markup.includes("My own English feature description."), "The authored feature description is always preserved");
  }
}
const translator = locale => (key, vars) => translate(locale, key, vars);
for (const armor of SRD_ARMOR) {
  const shown = buildItemSheet(armor.name, [], { locale: "ru", t: translator("ru") });
  if (!shown?.armor) continue;
  assert.doesNotMatch(shown.armor.ac, /max|Dex|Con|Wis/);
  if (armor.dexCap && armor.category !== "shield") assert.ok(shown.armor.ac.includes(`(не больше ${armor.dexCap})`));
}
const packArmor = { name: "Spiked Armor", category: "Medium Armor", base_ac: 14, plus_dex_mod: true, plus_max: 2, ac_string: "14 + Dex modifier (max 2)", strength_requirement: "None", stealth_disadvantage: true, weight: "45 lb." };
const originalArmor = JSON.stringify(packArmor);
assert.equal(buildItemSheet("Spiked Armor", [packArmor], { locale: "ru", t: translator("ru") }).armor.ac, "14 + ЛОВ (не больше 2)");
assert.equal(buildItemSheet("Spiked Armor", [packArmor], { locale: "ru", t: translator("ru") }).weight, "45 фунт.");
assert.equal(buildItemSheet("Spiked Armor +1", [packArmor], { locale: "ru", t: translator("ru") }).armor.ac, "14 + ЛОВ (не больше 2) (+1)");
for (const locale of ["en", "fr", "es", "de"]) assert.equal(buildItemSheet("Spiked Armor", [packArmor], { locale, t: translator(locale) }).armor.ac, `14 + ${translate(locale, "Dex")} (max 2)`);
assert.equal(JSON.stringify(packArmor), originalArmor);

console.log(`Russian upgrade: ${inventory.length} UI literal occurrences, ${paragraphs.length} source paragraphs, ${abilityChecks} exact printed abilities, source names, commands, Markdown and locale boundaries pass.`);
