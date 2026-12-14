// Reproducible integration checks, distinct from editorial approval of prose.
// Runs locally without a server, database, provider or external model.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import ts from "typescript";
import { register } from "node:module";

register("./lib/register-routes.mjs", import.meta.url);
const { RESOURCE_DEFS } = await import("../src/lib/srd/class-resources.ts");

const root = path.resolve(import.meta.dirname, "..");
const read = file => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
const hash = text => createHash("sha256").update(text).digest("hex");
const unchanged = [
  "src/lib/content/names-fr.ts", "src/lib/content/names-fr-translated.ts",
  "src/lib/rulebook/srd-5.1.json", "src/lib/rulebook/srd-5.1-fr.json",
  ...["classes", "class-features", "races", "subclasses", "options", "srd-creatures", "authored-spells", "authored-feats", "authored-resources"].map(name => `src/lib/srd/${name}.json`),
  "src/lib/genres.ts",
  "src/lib/backgrounds/persona-data.ts", "src/lib/backgrounds/persona-logic.ts",
  "src/lib/dm/calendar.ts", "src/lib/dm/after-roll-table.ts",
  "src/lib/dm/world-tools.ts", "src/lib/dm/rest-tools.ts", "src/lib/dm/explore-tools.ts",
  ...["table", "workshop", "worldforge-tour", "registry", "account-logic", "tour-store", "workshop-guide"].map(name => `src/lib/tours/${name}.ts`),
];
const selectedTag = read("docs/localization/upgrades/v0.45.0/validation-progress.json").upstreamTag;
const selectionPath = path.join(root, `docs/localization/upgrades/${selectedTag}/source-selection.json`);
const selection = fs.existsSync(selectionPath) ? JSON.parse(fs.readFileSync(selectionPath, "utf8")) : null;
const sourceRef = process.env.OGM_LOCALIZATION_SOURCE_REF ?? selection?.upstreamTag ?? "HEAD";
// Committed hashes pin exactly the same upstream bytes without requiring
// tags or earlier commits in a contributor's shallow checkout.
const upstream = read("docs/localization/upgrades/v0.46.1/upstream-fingerprints.json");
assert.equal(upstream.upstreamCommit, selection.upstreamCommit);
if (process.env.OGM_LOCALIZATION_SOURCE_REF) {
  assert.equal(git("rev-parse", `${sourceRef}^{commit}`).trim(), selection.upstreamCommit, "Pinned upstream audit baseline");
}
const fingerprints = {};
// The upgrade is scoped to Russian. Foreign catalogs are upstream inputs,
// checked byte for byte rather than extended to match Russian coverage.
const foreignCatalogs = {};
for (const locale of ["fr", "es", "de", "zh", "tr"]) {
  const file = `src/lib/i18n/${locale}.json`;
  const after = fs.readFileSync(path.join(root, file), "utf8");
  assert.equal(hash(after), upstream.files[file], `Foreign catalog must equal selected upstream: ${locale}`);
  foreignCatalogs[locale] = { unchanged: true, sourceHash: upstream.files[file], workingHash: hash(after) };
}
for (const file of unchanged) {
  const after = fs.readFileSync(path.join(root, file), "utf8");
  assert.equal(hash(after), upstream.files[file], `English definitions/French source unchanged: ${file}`);
  fingerprints[file] = hash(after);
}
// Type unions may grow to include ru; the starter's executable seed stays
// byte-for-byte equivalent after types and comments are stripped.
const executable = source => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, removeComments: true } }).outputText;
for (const file of ["src/lib/starter/one-shot.ts", "src/lib/starter/pregens.ts", "src/app/create-campaign/titles.ts"]) {
  assert.equal(hash(executable(fs.readFileSync(path.join(root, file), "utf8"))), upstream.executable[file], `Starter definitions unchanged: ${file}`);
}
const catalog = read("src/lib/i18n/ru.json");
const names = read("src/lib/content/names-ru.json");
const resources = read("src/lib/srd/class-resources-ru.json");
const display = read("src/lib/i18n/ru-display.json");
const book = read("src/lib/rulebook/srd-5.1-ru.json");
const englishBook = read("src/lib/rulebook/srd-5.1.json");
const glossary = read("docs/localization/rpg-glossary-ru.json");
const approved = glossary.entries.filter(row => row.reviewStatus !== "editorial-pending");
const spellReferenceReview = read("docs/localization/book-spell-reference-review.json");
const resourceReview = read("docs/localization/resource-guidance-review.json");
assert.equal(new Set(resourceReview.reviewedResourceIds).size, RESOURCE_DEFS.length, "Every resource guidance reviewed");
assert.equal(resourceReview.checkedResources.length, RESOURCE_DEFS.length);
for (const source of RESOURCE_DEFS) {
  const checked = resourceReview.checkedResources.find(row => row.id === source.id);
  assert.ok(checked, `${source.id}: reviewed resource`);
  assert.equal(checked.englishName, source.displayName, `${source.id}: source name`);
  assert.equal(checked.englishGuidance, source.guidance, `${source.id}: source guidance`);
  assert.equal(resources[source.id].name, checked.russianName, `${source.id}: approved resource name`);
  assert.equal(resources[source.id].guidance, checked.russianGuidance, `${source.id}: approved resource guidance`);
  assert.equal(display[source.guidance], checked.russianGuidance, `${source.id}: matching display overlay`);
}
const italicTerms = text => [...text.matchAll(/(?<!\*)\*(?!\*)([^*\n]+)\*(?!\*)/g)].map(match => match[1]);
for (const reference of spellReferenceReview.checkedReferences) {
  const englishPage = englishBook.pages.find(page => page.id === reference.page);
  const russianPage = book.pages.find(page => page.id === reference.page);
  assert.equal(italicTerms(englishPage.md)[reference.ordinal], reference.english, `${reference.page}: source spell citation`);
  assert.equal(italicTerms(russianPage.md)[reference.ordinal], reference.russian, `${reference.page}: approved spell citation`);
}
function approvedLabel(english, page) {
  const candidates = approved.filter(row => !row.context && !row.definitionContext && !row.nameTable && row.english.toLowerCase() === english.toLowerCase());
  // Noble is a background and an NPC; Divination is a school and a spell.
  // A shared English spelling does not make them the same game entity.
  const category = page.kind === "monster" ? "monsters" : page.kind === "spell" ? "Заклинания" : null;
  return candidates.find(row => row.category === "classFeatures" && row.key?.startsWith(`${page.id}:`))
    ?? candidates.find(row => row.category === category) ?? candidates.at(-1);
}
let approvedBookLabelChecks = 0;
for (const [i, page] of englishBook.pages.entries()) {
  const pairs = [[page.title, book.pages[i].title]];
  const headings = text => [...text.matchAll(/^#{1,6} (.+)$/gm)].map(m => m[1].replace(/\s*\{#[^}]+\}$/, ""));
  const englishHeadings = headings(page.md), russianHeadings = headings(book.pages[i].md);
  assert.equal(russianHeadings.length, englishHeadings.length, `${page.id}: heading structure`);
  englishHeadings.forEach((heading, n) => pairs.push([heading, russianHeadings[n]]));
  for (const [english, russian] of pairs) {
    const term = approvedLabel(english, page);
    if (term) {
      assert.equal(russian.toLowerCase(), term.russian.toLowerCase(), `${page.id}: approved label ${english}`);
      approvedBookLabelChecks++;
    }
  }
}
const recovered = read("docs/localization/recovered-names.json");
assert.equal(book.pages[932].md, englishBook.pages[932].md);
let conditionImmunityChecks = 0;
for (const [i, page] of englishBook.pages.entries()) {
  const line = /^\*\*Condition Immunities\*\* (.+)$/m.exec(page.md);
  if (!line) continue;
  const expected = line[1].split(",").map(word => names.conditions[word.trim().toLowerCase()]);
  assert.ok(expected.every(Boolean), `${page.id}: every immunity names a known condition`);
  const russian = /^\*\*[^*\n]*[Ии]ммун[^*\n]*состояни[^*\n]*\*\* (.+)$/m.exec(book.pages[i].md);
  assert.ok(russian, `${page.id}: condition immunity row retained`);
  assert.equal(russian[1], expected.map(word => `«${word}»`).join(", "), `${page.id}: same conditions, in source order`);
  conditionImmunityChecks++;
}
// Every displayed rule value is held to its exact English source, including
// descriptions outside the book. Source transcription repairs are explicit.
const { ruleQuantities: numbers } = await import("./lib/localization-rule-quantities.mjs");
const proseReviews = read("docs/localization/open5e-prose-review.json").entries;
const qa13Quantities = read("docs/localization/qa13-rule-quantity-review.json").entries;
const equipmentExports = read("docs/localization/upgrades/v0.44.1/toh-equipment-description-review.json").entries.filter(row => row.sourceApostrophes);
let displayNumericChecks = 0;
for (const [english, russian] of Object.entries(display)) {
  if (!/\d/.test(english)) continue;
  if (english.includes("1 5-foot cone")) {
    assert.deepEqual(numbers(russian), numbers(english.replace("1 5-foot cone", "15-foot cone")), "Confirmed Copper Dragon Wyrmling typo; all other values retained");
  } else {
    const repair = proseReviews.find(row => row.english === english && row.russian === russian)?.sourceDuplicateForQuantityReview;
    let source = english;
    const equipmentExport = equipmentExports.find(row => row.english === english && row.russian === russian);
    if (equipmentExport) {
      assert.equal(hash(english), equipmentExport.sourceSha256);
      assert.equal(hash(russian), equipmentExport.russianSha256);
      for (const repair of equipmentExport.sourceApostrophes) {
        // A digit substituted for an apostrophe in an exact, pinned export
        // word is not a rule value. Every actual numeric rule stays checked.
        assert.ok(["mount1s", "doesn1t", "creature1s"].includes(repair.before));
        assert.equal(repair.after, repair.before.replace("1", "'"));
        assert.equal(source.split(repair.before).length - 1, repair.occurrences);
        source = source.replaceAll(repair.before, repair.after);
      }
    }
    const qa13 = qa13Quantities.find(row => row.englishSha256 === hash(english) && row.russianSha256 === hash(russian));
    if (qa13?.kind === "fighter-use-count-words") {
      assert.match(english, /Action Surge \(one use\)/);
      source = english.replace(/\b(one|two|three)(?= uses?\b)/g, word => ({ one: "1", two: "2", three: "3" })[word]);
    } else if (qa13?.kind === "destroy-undead-missing-four") {
      assert.match(english, /Destroys Undead of CR/);
      assert.match(english, /\|\s*17th\s*\|\s*\|/);
      source = english.replace(/(\|\s*17th\s*\|)(\s*\|)/, "$1 4 or lower $2");
    }
    if (repair) {
      assert.equal(repair.text, "roll a d20 to determine  roll a d20");
      assert.equal(repair.singleOccurrence, "roll a d20");
      assert.equal(source.split(repair.text).length, 2, "Only the reviewed exact Mirror Image transcription duplicate is removed");
      source = source.replace(repair.text, repair.singleOccurrence);
    }
    assert.deepEqual(numbers(russian), numbers(source), `Displayed rule values: ${english.slice(0, 100)}`);
  }
  displayNumericChecks++;
}
for (const [table, entries] of Object.entries(names)) {
  for (const [key, name] of Object.entries(entries)) assert.match(name, /[а-яё]/i, `${table}:${key} must not render a technical id`);
}
assert.equal(Object.keys(resources).length, 468);
const { assertPrintedTitleRepair } = await import("./lib/localization-source-title-repair.mjs");
const { assertPrintedSourceRepair } = await import("./lib/localization-source-fragments.mjs");
const definitionReviews = new Map(["additional-equipment-description-review", "reused-published-ability-bindings", "additional-creature-traits-review", "supplemental-published-traits-review", "feat-benefits-review", "senses-movement-swarm-review", "qualified-innate-spellcasting-review", "published-spellcasting-review", "legendary-resistance-review", "regeneration-review", "senses-motion-light-review", "evasion-escape-review", "senses-intrinsic-review", "complete-attack-additions-review", "conditional-attack-review", "frightful-wings-review", "visibility-abilities-review", "movement-assault-review", "grappling-attacks-review", "poison-attacks-review", "multiattack-followup-review", "elemental-breaths-review", "additional-breaths-review", "complete-stat-attacks-review", "reviewed-stat-attacks-review", "structured-multiattacks-review", "stat-attack-source-variants-review", "exact-definition-reuse-review", "basic-movement-actions-review", "short-intrinsic-traits-review", "short-linked-actions-review", "psionic-elemental-traits-review", "linked-action-dependencies-review", "conditional-boundary-traits-review", "save-boundary-traits-review", "source-context-followups-review", "shape-definitions-review", "short-source-definitions-review", "approved-attack-multiattacks-review", "published-actor-multiattacks-review", "compact-trait-followups-review", "compact-trait-second-review", "compact-trait-third-review", "compact-trait-fourth-review", "compact-trait-last-review", "source-marker-followups-review", "bfrd-status-breaths-review", "bfrd-metallic-multiattacks-review", "a5e-vampire-linked-review", "medium-intrinsic-traits-review", "medium-intrinsic-second-review", "medium-intrinsic-third-review", "medium-intrinsic-fourth-review", "medium-intrinsic-fifth-review", "medium-intrinsic-sixth-review", "medium-intrinsic-seventh-review", "medium-intrinsic-eighth-review", "medium-intrinsic-ninth-review", "medium-intrinsic-tenth-review", "medium-intrinsic-eleventh-review", "medium-intrinsic-twelfth-review", "medium-intrinsic-thirteenth-review", "long-intrinsic-first-review", "long-intrinsic-second-review", "source-wording-followups-review", "single-save-attacks-review", "long-intrinsic-third-review", "linked-multiattack-followups-review", "long-intrinsic-fourth-review", "long-intrinsic-fifth-review", "long-intrinsic-sixth-review", "long-intrinsic-seventh-review", "long-intrinsic-eighth-review", "long-intrinsic-ninth-review", "linked-multiattack-second-review", "conditional-attack-grammar-review", "extended-source-traits-first-review", "extended-source-traits-second-review", "extended-source-traits-third-review", "extended-source-traits-fourth-review", "extended-source-traits-fifth-review", "extended-source-traits-sixth-review", "extended-source-traits-seventh-review", "extended-source-traits-eighth-review", "extended-source-traits-ninth-review", "extended-source-traits-tenth-review", "extended-source-traits-eleventh-review", "extended-source-traits-twelfth-review", "source-bound-short-multiattacks-review", "extended-source-traits-thirteenth-review", "source-bound-conjunctive-multiattacks-review", "extended-source-traits-fourteenth-review", "extended-source-traits-fifteenth-review", "extended-source-traits-sixteenth-review", "extended-source-traits-seventeenth-review", "extended-source-traits-eighteenth-review", "extended-source-traits-nineteenth-review", "extended-source-traits-twentieth-review", "extended-source-traits-twenty-first-review", "extended-source-traits-twenty-second-review", "extended-source-traits-twenty-third-review", "extended-source-traits-twenty-fourth-review", "source-bound-adverb-multiattacks-review", "extended-source-traits-twenty-fifth-review", "extended-source-traits-twenty-sixth-review", "extended-source-traits-twenty-seventh-review", "extended-source-traits-twenty-eighth-review", "extended-source-traits-twenty-ninth-review", "extended-source-traits-thirtieth-review", "extended-source-traits-thirty-first-review", "extended-source-traits-thirty-second-review", "extended-source-traits-thirty-third-review", "extended-source-traits-thirty-fourth-review", "extended-source-traits-thirty-fifth-review", "extended-source-traits-thirty-sixth-review", "extended-source-traits-thirty-seventh-review", "extended-source-traits-thirty-eighth-review", "extended-source-traits-thirty-ninth-review", "extended-source-traits-fortieth-review", "extended-source-traits-forty-first-review", "source-bound-exact-action-reuse-review", "extended-source-actions-first-review", "extended-source-actions-second-review", "akkorokamui-missing-actions-review", "extended-source-actions-third-review", "extended-source-actions-fourth-review", "short-bonus-actions-first-review", "short-bonus-actions-second-review", "source-bound-exact-action-reuse-second-review", "extended-source-actions-fifth-review", "extended-source-actions-sixth-review", "extended-source-actions-seventh-review", "extended-source-actions-eighth-review", "extended-source-actions-ninth-review", "extended-source-actions-tenth-review", "recovered-published-quartet-review", "extended-source-actions-eleventh-review", "published-option-joins-review", "published-option-fragments-review", "extended-source-actions-twelfth-review", "extended-source-actions-thirteenth-review", "extended-source-actions-fourteenth-review", "extended-source-actions-fifteenth-review", "extended-source-actions-sixteenth-review", "blood-hag-options-review", "extended-source-actions-seventeenth-review", "extended-source-actions-eighteenth-review", "extended-source-actions-nineteenth-review", "broodmother-published-recovery-review", "extended-source-actions-twentieth-review", "extended-source-actions-twenty-first-review", "cambium-humors-recovery-review", "extended-source-actions-twenty-second-review", "leadership-source-integrity-review", "extended-source-actions-twenty-third-review", "extended-source-actions-twenty-fourth-review", "city-watch-orders-recovery-review", "extended-source-actions-twenty-fifth-review", "extended-source-actions-twenty-sixth-review", "extended-source-actions-twenty-seventh-review", "extended-source-actions-twenty-eighth-review", "wall-ice-zombie-integrity-review", "extended-source-actions-twenty-ninth-review", "darakhul-conscription-integrity-review", "extended-source-actions-thirtieth-review", "myconid-spores-integrity-review", "extended-source-actions-thirty-first-review", "extended-source-actions-thirty-second-review", "extended-source-actions-thirty-third-review", "source-bound-exact-action-reuse-third-review", "extended-source-actions-thirty-fourth-review", "djinni-whirlwind-integrity-review", "extended-source-actions-thirty-fifth-review", "engine-corrected-source-actions-review", "extended-source-actions-thirty-sixth-review", "missing-published-owner-actions-review", "extended-source-actions-thirty-seventh-review", "extended-source-actions-thirty-eighth-review", "ringmage-source-integrity-review", "source-bound-multiattack-followups-review", "extended-source-actions-thirty-ninth-review", "einherjar-blessing-integrity-review", "extended-source-actions-fortieth-review", "extended-source-actions-forty-first-review", "faerie-eye-options-integrity-review", "extended-source-actions-forty-second-review", "solar-command-integrity-review", "extended-source-actions-forty-third-review", "extended-source-actions-forty-fourth-review", "fate-eater-table-integrity-review", "extended-source-actions-forty-fifth-review", "savant-soul-integrity-review", "extended-source-actions-forty-sixth-review", "clipped-shield-headings-review", "firetamer-boundary-integrity-review", "extended-source-actions-forty-seventh-review", "extended-source-actions-forty-eighth-review", "extended-source-actions-forty-ninth-review", "extended-source-actions-fiftieth-review", "extended-source-actions-fifty-first-review", "extended-source-actions-fifty-second-review", "source-bound-exact-action-reuse-fourth-review", "remaining-legendary-definitions-review", "legendary-route-source-actions-review", "lord-zombie-source-actions-review", "extended-source-actions-fifty-third-review", "greater-sphinx-rule-integrity-review", "extended-source-actions-fifty-fourth-review", "extended-source-actions-fifty-fifth-review", "extended-source-actions-fifty-sixth-review", "gug-swallow-integrity-review", "extended-source-actions-fifty-seventh-review", "extended-source-actions-fifty-eighth-review", "extended-source-actions-fifty-ninth-review", "extended-source-actions-sixtieth-review", "extended-source-actions-sixty-first-review", "extended-source-actions-sixty-second-review", "hundun-babble-integrity-review", "source-bound-exact-action-reuse-fifth-review", "extended-source-actions-sixty-third-review", "ijiraq-boundary-integrity-review", "extended-source-actions-sixty-fourth-review", "body-thief-integrity-review", "extended-source-actions-sixty-fifth-review", "hraesvelgr-swallow-integrity-review", "extended-source-actions-sixty-sixth-review", "iaaffrat-inhabit-integrity-review", "extended-source-actions-sixty-seventh-review", "kitsune-boundary-integrity-review", "extended-source-actions-sixty-eighth-review", "extended-source-actions-sixty-ninth-review", "extended-source-actions-seventieth-review", "extended-source-actions-seventy-first-review", "extended-source-actions-seventy-second-review", "falling-fortunes-integrity-review", "extended-source-actions-seventy-third-review", "extended-source-actions-seventy-fourth-review", "library-familiar-integrity-review", "extended-source-actions-seventy-fifth-review", "mastiff-pagination-integrity-review", "extended-source-actions-seventy-sixth-review", "extended-source-actions-seventy-seventh-review", "extended-source-actions-seventy-eighth-review", "extended-source-actions-seventy-ninth-review", "morko-curse-integrity-review", "extended-source-actions-eightieth-review", "extended-source-actions-eighty-first-review", "extended-source-actions-eighty-second-review", "night-hag-sorrow-integrity-review", "extended-source-actions-eighty-third-review", "extended-source-actions-eighty-fourth-review", "extended-source-actions-eighty-fifth-review", "artisan-curses-integrity-review", "extended-source-actions-eighty-sixth-review", "extended-source-actions-eighty-seventh-review", "ostinato-symbiosis-integrity-review", "extended-source-actions-eighty-eighth-review", "extended-source-actions-eighty-ninth-review", "phoenixborn-multiattack-integrity-review", "extended-source-actions-ninetieth-review", "pixie-choices-integrity-review", "extended-source-actions-ninety-first-review", "extended-source-actions-ninety-second-review", "qorgeth-bite-integrity-review", "extended-source-actions-ninety-third-review", "extended-source-actions-ninety-fourth-review", "extended-source-actions-ninety-fifth-review", "extended-source-actions-ninety-sixth-review", "extended-source-actions-ninety-seventh-review", "sap-possession-integrity-review", "a5e-worm-regurgitation-integrity-review", "extended-source-actions-ninety-eighth-review", "sathaq-swallow-integrity-review", "extended-source-actions-ninety-ninth-review", "selang-piping-integrity-review", "extended-source-actions-one-hundredth-review", "extended-source-actions-one-hundred-first-review", "extended-source-actions-one-hundred-second-review", "extended-source-actions-one-hundred-third-review", "extended-source-actions-one-hundred-fourth-review", "fenris-swallow-integrity-review", "spark-inhabit-integrity-review", "extended-source-actions-one-hundred-fifth-review", "sphinx-choices-integrity-review", "extended-source-actions-one-hundred-sixth-review", "extended-source-actions-one-hundred-seventh-review", "extended-source-actions-one-hundred-eighth-review", "extended-source-actions-one-hundred-ninth-review", "stryx-familiar-integrity-review", "extended-source-actions-one-hundred-tenth-review", "titanic-integrity-review", "extended-source-actions-one-hundred-eleventh-review", "trapsmith-choices-integrity-review", "extended-source-actions-one-hundred-twelfth-review", "troglodyte-disease-integrity-review", "extended-source-actions-one-hundred-thirteenth-review", "extended-source-actions-one-hundred-fourteenth-review", "extended-source-actions-one-hundred-fifteenth-review", "vellso-disease-integrity-review", "extended-source-actions-one-hundred-sixteenth-review", "vila-choices-integrity-review", "extended-source-actions-one-hundred-seventeenth-review", "extended-source-actions-one-hundred-eighteenth-review", "extended-source-actions-one-hundred-nineteenth-review", "water-leaper-swallow-integrity-review", "extended-source-actions-one-hundred-twentieth-review", "witchlight-familiar-integrity-review", "extended-source-actions-one-hundred-twenty-first-review", "extended-source-actions-one-hundred-twenty-second-review", "extended-source-actions-one-hundred-twenty-third-review", "young-void-gravity-integrity-review", "extended-source-actions-one-hundred-twenty-fourth-review", "zimwi-swallow-integrity-review", "misplaced-creature-lore-integrity-review", "dokkaebi-bangmangi-integrity-review", "extended-source-actions-one-hundred-twenty-fifth-review", "a5e-source-boundaries-integrity-review"].map(name => [name, read(`docs/localization/upgrades/v0.44.1/${name}.json`).entries]));
const { assertPublishedSourceFormatting } = await import("./lib/localization-source-formatting.mjs");
for (const rows of definitionReviews.values()) for (const row of rows) if (row.sourceFormattingRepair) assertPublishedSourceFormatting(row);
const printedRegistry = read("src/lib/i18n/printed-abilities-ru.json");
const ownAttackReferenceReview = read("docs/localization/upgrades/v0.45.0/own-attack-reference-consistency-review.json");
const { assertOwnAttackReferences } = await import("./lib/localization-own-attack-references.mjs");
assertOwnAttackReferences(ownAttackReferenceReview, printedRegistry, new Map(ownAttackReferenceReview.reviews.map(row => [row.file, read(row.file)])));
for (const [key, owner] of Object.entries(printedRegistry)) {
  assert.equal(typeof owner.sourceName, "string", `${key}: source owner`);
  assert.equal(typeof owner.sourceDocument, "string", `${key}: source publication`);
  for (const field of ["abilities", "legendary"]) {
    assert.ok(owner[field] && typeof owner[field] === "object" && !Array.isArray(owner[field]), `${key}: required ${field} dictionary, including an empty one`);
  }
}
const legendaryIntroductions = read("docs/localization/upgrades/v0.45.0/legendary-introductions-review.json");
assert.equal(legendaryIntroductions.entries.length, 157);
for (const row of legendaryIntroductions.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(printedRegistry[row.registryKey].sourceName, row.name);
  assert.equal(printedRegistry[row.registryKey].sourceDocument, row.sourceTitle);
  assert.equal(printedRegistry[row.registryKey].legendary[row.english], row.russian);
  assert.deepEqual(numbers(row.russian), numbers(row.english), `${row.slug}: legendary count retained`);
  assert.doesNotMatch(row.russian, /[A-Za-z]{3,}/);
}
const {assertClassSourceRepairs}=await import('./lib/localization-class-source-repairs.mjs');
assertClassSourceRepairs(read('docs/localization/upgrades/v0.45.0/published-class-source-repairs-review.json'),read('src/lib/i18n/published-class-source-repairs-ru.json'),read('docs/localization/upgrades/v0.43.1/v2-class-prose-review.json'));
const creatureLore = read("docs/localization/upgrades/v0.45.0/creature-lore-review.json");
const creatureDescriptionRegistry = read("src/lib/i18n/published-creature-descriptions-ru.json");
definitionReviews.set("creature-lore-review", creatureLore.entries);
assert.equal(creatureLore.entries.length, 23);
const recoveredCreatureLore = read("docs/localization/upgrades/v0.45.0/recovered-source-lore-review.json");
definitionReviews.set("recovered-source-lore-review", recoveredCreatureLore.entries);
assert.equal(recoveredCreatureLore.entries.length, 4);
const expandedCreatureLore=read("docs/localization/upgrades/v0.45.0/creature-lore-expansion-review.json");
definitionReviews.set("creature-lore-expansion-review",expandedCreatureLore.entries);
const {assertCreatureLoreExpansion}=await import("./lib/localization-creature-lore-expansion.mjs");
assertCreatureLoreExpansion(expandedCreatureLore,creatureDescriptionRegistry);
const truncatedCreatureLore = read("docs/localization/upgrades/v0.45.0/truncated-creature-lore-review.json");
definitionReviews.set("truncated-creature-lore-review", truncatedCreatureLore.entries);
const {assertTruncatedCreatureLore} = await import("./lib/localization-truncated-creature-lore.mjs");
assertTruncatedCreatureLore(truncatedCreatureLore, creatureDescriptionRegistry);
const carrionBeetleLore=read('docs/localization/upgrades/v0.45.0/carrion-beetle-lore-recovery-review.json');
definitionReviews.set('carrion-beetle-lore-recovery-review',carrionBeetleLore.entries);
const {assertCarrionBeetleLore}=await import('./lib/localization-carrion-beetle-lore.mjs');
assertCarrionBeetleLore(carrionBeetleLore,creatureDescriptionRegistry,read('src/lib/i18n/printed-abilities-ru.json'));
assert.equal(Object.keys(creatureDescriptionRegistry).length, creatureLore.entries.length + recoveredCreatureLore.entries.length + expandedCreatureLore.entries.length + truncatedCreatureLore.entries.length + carrionBeetleLore.entries.length);
for (const row of recoveredCreatureLore.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.deepEqual(creatureDescriptionRegistry[row.registryKey], { sourceName: row.name, documentSlug: row.document, slug: row.slug, english: row.english, russian: row.russian, sourceRecovery: row.sourceRecovery });
  assert.equal(row.sourceRecovery.description, "");
  assert.equal(row.sourceRecovery.reader, null);
  assert.equal(Object.keys(row.sourceRecovery.fields).length, 14);
  assert.deepEqual(numbers(row.russian), numbers(row.english), `${row.slug}: recovered lore quantities`);
  assert.doesNotMatch(row.russian, /[A-Za-z]{3,}/);
}
for (const row of creatureLore.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.deepEqual(creatureDescriptionRegistry[row.registryKey], { sourceName: row.name, documentSlug: row.document, slug: row.slug, english: row.english, russian: row.russian });
  assert.deepEqual(numbers(row.russian), numbers(row.english), `${row.slug}: lore quantities`);
  assert.doesNotMatch(row.russian, /[A-Za-z]{3,}/);
}
const {assertPrintedTitleCompletion}=await import("./lib/localization-source-title-completion.mjs");
let sourceQualifiedGlossaryChecks = 0;
const sourceRepairs = read("docs/localization/upgrades/v0.45.0/printed-source-repairs-review.json");
const sourceRepairRegistry = read("src/lib/i18n/printed-source-repairs-ru.json");
const missingPublishedActions = read("docs/localization/upgrades/v0.44.1/akkorokamui-missing-actions-review.json");
const {assertMissingPublishedAction}=await import("./lib/localization-missing-published-actions.mjs");
for (const row of missingPublishedActions.entries) assertMissingPublishedAction(row,sourceRepairRegistry.find(repair=>repair.id===row.id));
const sourceSidebars = read("docs/localization/upgrades/v0.45.0/printed-source-sidebars-review.json");
const {assertPrintedSourceSidebar}=await import("./lib/localization-source-sidebars.mjs");
const sourceTables = read("docs/localization/upgrades/v0.45.0/printed-source-tables-review.json");
sourceTables.entries.push(...read("docs/localization/upgrades/v0.45.1/cave-troll-source-table-review.json").entries);
sourceTables.entries.push(...read("docs/localization/upgrades/v0.45.1/additional-troll-source-tables-review.json").entries);
const {assertPrintedSourceTable}=await import("./lib/localization-source-tables.mjs");
definitionReviews.set("printed-source-repairs-review", sourceRepairs.entries);
definitionReviews.set("printed-source-tables-review",sourceTables.entries);

const publishedOptionJoins = read("docs/localization/upgrades/v0.44.1/published-option-joins-review.json");
const { assertPublishedOptionJoin } = await import("./lib/localization-published-option-joins.mjs");
for (const row of publishedOptionJoins.entries) assertPublishedOptionJoin(row,sourceRepairRegistry.find(repair => repair.id === row.id));
const bloodHagReview = read("docs/localization/upgrades/v0.44.1/blood-hag-options-review.json");
const { assertBloodHagOptions } = await import("./lib/localization-blood-hag-options.mjs");
assertBloodHagOptions(bloodHagReview, sourceRepairRegistry.find(repair => repair.id === bloodHagReview.entries[0].id));
const broodmotherReview = read("docs/localization/upgrades/v0.44.1/broodmother-published-recovery-review.json");
const { assertBroodmotherRecovery } = await import("./lib/localization-broodmother-recovery.mjs");
assertBroodmotherRecovery(broodmotherReview.entries[0],sourceRepairRegistry.find(repair=>repair.id===broodmotherReview.entries[0].id));
const cambiumReview = read("docs/localization/upgrades/v0.44.1/cambium-humors-recovery-review.json");
const { assertCambiumHumors } = await import("./lib/localization-cambium-humors.mjs");
assertCambiumHumors(cambiumReview,sourceRepairRegistry);
const { assertLeadershipIntegrity } = await import("./lib/localization-leadership-integrity.mjs");
const leadershipIntegrityReview = read("docs/localization/upgrades/v0.44.1/leadership-source-integrity-review.json");
assertLeadershipIntegrity(leadershipIntegrityReview,sourceRepairRegistry);
const cityWatchOrdersReview = read("docs/localization/upgrades/v0.44.1/city-watch-orders-recovery-review.json");
const { assertCityWatchOrders } = await import("./lib/localization-city-watch-orders.mjs");
assertCityWatchOrders(cityWatchOrdersReview,sourceRepairRegistry);
const wallZombieReview = read("docs/localization/upgrades/v0.44.1/wall-ice-zombie-integrity-review.json");
const {assertWallZombieIntegrity} = await import("./lib/localization-wall-zombie-integrity.mjs");
for(const row of wallZombieReview.entries)assertWallZombieIntegrity(row,sourceRepairRegistry.find(repair=>repair.id===row.id));
const conscriptionReview=read("docs/localization/upgrades/v0.44.1/darakhul-conscription-integrity-review.json");
const {assertConscriptionIntegrity}=await import("./lib/localization-conscription-integrity.mjs");
assertConscriptionIntegrity(conscriptionReview.entries[0],sourceRepairRegistry.find(repair=>repair.id===conscriptionReview.entries[0].id));
const myconidSporesReview=read("docs/localization/upgrades/v0.44.1/myconid-spores-integrity-review.json");
const {assertMyconidSporesIntegrity}=await import("./lib/localization-myconid-spores-integrity.mjs");
assertMyconidSporesIntegrity(myconidSporesReview.entries[0],sourceRepairRegistry.find(repair=>repair.id===myconidSporesReview.entries[0].id));
const djinniWhirlwindReview=read("docs/localization/upgrades/v0.44.1/djinni-whirlwind-integrity-review.json");
const {assertDjinniWhirlwindIntegrity}=await import("./lib/localization-djinni-whirlwind-integrity.mjs");
for(const row of djinniWhirlwindReview.entries)assertDjinniWhirlwindIntegrity(row,sourceRepairRegistry.find(repair=>repair.id===row.id));
const recoveredPublishedQuartet = read("docs/localization/upgrades/v0.44.1/recovered-published-quartet-review.json");
const { assertRecoveredQuartet } = await import("./lib/localization-quartet-recovery.mjs");
for (const row of recoveredPublishedQuartet.entries) assertRecoveredQuartet(row,sourceRepairRegistry.find(repair => repair.id === row.id));
const ringmageIntegrityReview=read("docs/localization/upgrades/v0.44.1/ringmage-source-integrity-review.json");
const {assertRingmageIntegrity}=await import("./lib/localization-ringmage-integrity.mjs");
assertRingmageIntegrity(ringmageIntegrityReview,sourceRepairRegistry);
const einherjarIntegrityReview=read("docs/localization/upgrades/v0.44.1/einherjar-blessing-integrity-review.json");
const {assertEinherjarBlessingIntegrity}=await import("./lib/localization-einherjar-blessing-integrity.mjs");
assertEinherjarBlessingIntegrity(einherjarIntegrityReview,sourceRepairRegistry);
const firetamerBoundaryReview=read("docs/localization/upgrades/v0.44.1/firetamer-boundary-integrity-review.json");
const {assertFiretamerBoundaryIntegrity}=await import("./lib/localization-firetamer-boundary-integrity.mjs");
assertFiretamerBoundaryIntegrity(firetamerBoundaryReview,sourceRepairRegistry,printedRegistry);
const lordZombieBoundaryReview=read("docs/localization/upgrades/v0.44.1/lord-zombie-boundary-integrity-review.json");
const {assertLordZombieBoundaryIntegrity}=await import("./lib/localization-lord-zombie-boundary-integrity.mjs");
assertLordZombieBoundaryIntegrity(lordZombieBoundaryReview,sourceRepairRegistry,printedRegistry);
const greaterSphinxRuleReview=read("docs/localization/upgrades/v0.44.1/greater-sphinx-rule-integrity-review.json");
const {assertGreaterSphinxRuleIntegrity}=await import("./lib/localization-greater-sphinx-rule-integrity.mjs");
assertGreaterSphinxRuleIntegrity(greaterSphinxRuleReview,sourceRepairRegistry,printedRegistry);
const gugSwallowIntegrityReview=read("docs/localization/upgrades/v0.44.1/gug-swallow-integrity-review.json");
const {assertGugSwallowIntegrity}=await import("./lib/localization-gug-swallow-integrity.mjs");
assertGugSwallowIntegrity(gugSwallowIntegrityReview,sourceRepairRegistry,printedRegistry);
const {assertHundunBabbleIntegrity}=await import("./lib/localization-hundun-babble-integrity.mjs");
const hundunBabbleIntegrityReview=read("docs/localization/upgrades/v0.44.1/hundun-babble-integrity-review.json");
assertHundunBabbleIntegrity(hundunBabbleIntegrityReview,sourceRepairRegistry,printedRegistry);
const ijiraqBoundaryIntegrityReview=read("docs/localization/upgrades/v0.44.1/ijiraq-boundary-integrity-review.json");
const {assertIjiraqBoundaryIntegrity}=await import("./lib/localization-ijiraq-boundary-integrity.mjs");
assertIjiraqBoundaryIntegrity(ijiraqBoundaryIntegrityReview,sourceRepairRegistry,printedRegistry);
const bodyThiefIntegrityReview=read("docs/localization/upgrades/v0.44.1/body-thief-integrity-review.json");
const {assertBodyThiefIntegrity}=await import("./lib/localization-body-thief-integrity.mjs");
assertBodyThiefIntegrity(bodyThiefIntegrityReview,sourceRepairRegistry,printedRegistry);
const sphinxChoicesIntegrityReview=read("docs/localization/upgrades/v0.44.1/sphinx-choices-integrity-review.json");
const {assertSphinxChoicesIntegrity}=await import("./lib/localization-sphinx-choices-integrity.mjs");
assertSphinxChoicesIntegrity(sphinxChoicesIntegrityReview,sourceRepairRegistry,printedRegistry);
const sparkInhabitIntegrityReview=read("docs/localization/upgrades/v0.44.1/spark-inhabit-integrity-review.json");
const {assertSparkInhabitIntegrity}=await import("./lib/localization-spark-inhabit-integrity.mjs");
assertSparkInhabitIntegrity(sparkInhabitIntegrityReview,sourceRepairRegistry,printedRegistry);
const fenrisSwallowIntegrityReview=read("docs/localization/upgrades/v0.44.1/fenris-swallow-integrity-review.json");
const {assertFenrisSwallowIntegrity}=await import("./lib/localization-fenris-swallow-integrity.mjs");
assertFenrisSwallowIntegrity(fenrisSwallowIntegrityReview,sourceRepairRegistry,printedRegistry);
const selangPipingIntegrityReview=read("docs/localization/upgrades/v0.44.1/selang-piping-integrity-review.json");
const {assertSelangPipingIntegrity}=await import("./lib/localization-selang-piping-integrity.mjs");
assertSelangPipingIntegrity(selangPipingIntegrityReview,sourceRepairRegistry,printedRegistry);
const sathaqSwallowIntegrityReview=read("docs/localization/upgrades/v0.44.1/sathaq-swallow-integrity-review.json");
const {assertSathaqSwallowIntegrity}=await import("./lib/localization-sathaq-swallow-integrity.mjs");
assertSathaqSwallowIntegrity(sathaqSwallowIntegrityReview,sourceRepairRegistry,printedRegistry);
const a5eWormRegurgitationIntegrityReview=read("docs/localization/upgrades/v0.44.1/a5e-worm-regurgitation-integrity-review.json");
const {assertA5eWormRegurgitationIntegrity}=await import("./lib/localization-a5e-worm-regurgitation-integrity.mjs");
assertA5eWormRegurgitationIntegrity(a5eWormRegurgitationIntegrityReview,sourceRepairRegistry,printedRegistry);
const sapPossessionIntegrityReview=read("docs/localization/upgrades/v0.44.1/sap-possession-integrity-review.json");
const {assertSapPossessionIntegrity}=await import("./lib/localization-sap-possession-integrity.mjs");
assertSapPossessionIntegrity(sapPossessionIntegrityReview,sourceRepairRegistry,printedRegistry);
const qorgethBiteIntegrityReview=read("docs/localization/upgrades/v0.44.1/qorgeth-bite-integrity-review.json");
const {assertQorgethBiteIntegrity}=await import("./lib/localization-qorgeth-bite-integrity.mjs");
assertQorgethBiteIntegrity(qorgethBiteIntegrityReview,sourceRepairRegistry,printedRegistry);
const pixieChoicesIntegrityReview=read("docs/localization/upgrades/v0.44.1/pixie-choices-integrity-review.json");
const {assertPixieChoicesIntegrity}=await import("./lib/localization-pixie-choices-integrity.mjs");
assertPixieChoicesIntegrity(pixieChoicesIntegrityReview,sourceRepairRegistry,printedRegistry);
const phoenixbornMultiattackIntegrityReview=read("docs/localization/upgrades/v0.44.1/phoenixborn-multiattack-integrity-review.json");
const {assertPhoenixbornMultiattackIntegrity}=await import("./lib/localization-phoenixborn-multiattack-integrity.mjs");
assertPhoenixbornMultiattackIntegrity(phoenixbornMultiattackIntegrityReview,sourceRepairRegistry,printedRegistry);
const ostinatoSymbiosisIntegrityReview=read("docs/localization/upgrades/v0.44.1/ostinato-symbiosis-integrity-review.json");
const {assertOstinatoSymbiosisIntegrity}=await import("./lib/localization-ostinato-symbiosis-integrity.mjs");
assertOstinatoSymbiosisIntegrity(ostinatoSymbiosisIntegrityReview,sourceRepairRegistry,printedRegistry);
const artisanCursesIntegrityReview=read("docs/localization/upgrades/v0.44.1/artisan-curses-integrity-review.json");
const {assertArtisanCursesIntegrity}=await import("./lib/localization-artisan-curses-integrity.mjs");
assertArtisanCursesIntegrity(artisanCursesIntegrityReview,sourceRepairRegistry,printedRegistry);
const nightHagSorrowIntegrityReview=read("docs/localization/upgrades/v0.44.1/night-hag-sorrow-integrity-review.json");
const {assertNightHagSorrowIntegrity}=await import("./lib/localization-night-hag-sorrow-integrity.mjs");
assertNightHagSorrowIntegrity(nightHagSorrowIntegrityReview,sourceRepairRegistry,printedRegistry);
const morkoCurseIntegrityReview=read("docs/localization/upgrades/v0.44.1/morko-curse-integrity-review.json");
const {assertMorkoCurseIntegrity}=await import("./lib/localization-morko-curse-integrity.mjs");
assertMorkoCurseIntegrity(morkoCurseIntegrityReview,sourceRepairRegistry,printedRegistry);
const mastiffPaginationIntegrityReview=read("docs/localization/upgrades/v0.44.1/mastiff-pagination-integrity-review.json");
const {assertMastiffPaginationIntegrity}=await import("./lib/localization-mastiff-pagination-integrity.mjs");
assertMastiffPaginationIntegrity(mastiffPaginationIntegrityReview,sourceRepairRegistry,printedRegistry);
const vellsoDiseaseIntegrityReview=read("docs/localization/upgrades/v0.44.1/vellso-disease-integrity-review.json");
const {assertVellsoDiseaseIntegrity}=await import("./lib/localization-vellso-disease-integrity.mjs");
assertVellsoDiseaseIntegrity(vellsoDiseaseIntegrityReview,sourceRepairRegistry,printedRegistry);
const vilaChoicesIntegrityReview=read("docs/localization/upgrades/v0.44.1/vila-choices-integrity-review.json");
const {assertVilaChoicesIntegrity}=await import("./lib/localization-vila-choices-integrity.mjs");
assertVilaChoicesIntegrity(vilaChoicesIntegrityReview,sourceRepairRegistry,printedRegistry);
const waterLeaperSwallowIntegrityReview=read("docs/localization/upgrades/v0.44.1/water-leaper-swallow-integrity-review.json");
const {assertWaterLeaperSwallowIntegrity}=await import("./lib/localization-water-leaper-swallow-integrity.mjs");
assertWaterLeaperSwallowIntegrity(waterLeaperSwallowIntegrityReview,sourceRepairRegistry,printedRegistry);
const zimwiSwallowIntegrityReview=read("docs/localization/upgrades/v0.44.1/zimwi-swallow-integrity-review.json");
const {assertZimwiSwallowIntegrity}=await import("./lib/localization-zimwi-swallow-integrity.mjs");
assertZimwiSwallowIntegrity(zimwiSwallowIntegrityReview,sourceRepairRegistry,printedRegistry);
const troglodyteDiseaseIntegrityReview=read("docs/localization/upgrades/v0.44.1/troglodyte-disease-integrity-review.json");
const {assertTroglodyteDiseaseIntegrity}=await import("./lib/localization-troglodyte-disease-integrity.mjs");
assertTroglodyteDiseaseIntegrity(troglodyteDiseaseIntegrityReview,sourceRepairRegistry,printedRegistry);
const trapsmithChoicesIntegrityReview=read("docs/localization/upgrades/v0.44.1/trapsmith-choices-integrity-review.json");
const {assertTrapsmithChoicesIntegrity}=await import("./lib/localization-trapsmith-choices-integrity.mjs");
assertTrapsmithChoicesIntegrity(trapsmithChoicesIntegrityReview,sourceRepairRegistry,printedRegistry);
const titanicIntegrityReview=read("docs/localization/upgrades/v0.44.1/titanic-integrity-review.json");
const {assertTitanicIntegrity}=await import("./lib/localization-titanic-integrity.mjs");
assertTitanicIntegrity(titanicIntegrityReview,sourceRepairRegistry,printedRegistry);
const a5eSourceBoundariesIntegrityReview=read("docs/localization/upgrades/v0.44.1/a5e-source-boundaries-integrity-review.json");
const {assertA5eSourceBoundariesIntegrity}=await import("./lib/localization-a5e-source-boundaries-integrity.mjs");
assertA5eSourceBoundariesIntegrity(a5eSourceBoundariesIntegrityReview,sourceRepairRegistry,printedRegistry);
const dokkaebiBangmangiIntegrityReview=read("docs/localization/upgrades/v0.44.1/dokkaebi-bangmangi-integrity-review.json");
const {assertDokkaebiBangmangiIntegrity}=await import("./lib/localization-dokkaebi-bangmangi-integrity.mjs");
assertDokkaebiBangmangiIntegrity(dokkaebiBangmangiIntegrityReview,sourceRepairRegistry,printedRegistry);
const misplacedCreatureLoreIntegrityReview=read("docs/localization/upgrades/v0.44.1/misplaced-creature-lore-integrity-review.json");
const {assertMisplacedCreatureLoreIntegrity}=await import("./lib/localization-misplaced-creature-lore-integrity.mjs");
assertMisplacedCreatureLoreIntegrity(misplacedCreatureLoreIntegrityReview,sourceRepairRegistry,printedRegistry);
const youngVoidGravityIntegrityReview=read("docs/localization/upgrades/v0.44.1/young-void-gravity-integrity-review.json");
const {assertYoungVoidGravityIntegrity}=await import("./lib/localization-young-void-gravity-integrity.mjs");
assertYoungVoidGravityIntegrity(youngVoidGravityIntegrityReview,sourceRepairRegistry,printedRegistry);
const witchlightFamiliarIntegrityReview=read("docs/localization/upgrades/v0.44.1/witchlight-familiar-integrity-review.json");
const {assertWitchlightFamiliarIntegrity}=await import("./lib/localization-witchlight-familiar-integrity.mjs");
assertWitchlightFamiliarIntegrity(witchlightFamiliarIntegrityReview,sourceRepairRegistry,printedRegistry);
const stryxFamiliarIntegrityReview=read("docs/localization/upgrades/v0.44.1/stryx-familiar-integrity-review.json");
const {assertStryxFamiliarIntegrity}=await import("./lib/localization-stryx-familiar-integrity.mjs");
assertStryxFamiliarIntegrity(stryxFamiliarIntegrityReview,sourceRepairRegistry,printedRegistry);
const libraryFamiliarIntegrityReview=read("docs/localization/upgrades/v0.44.1/library-familiar-integrity-review.json");
const {assertLibraryFamiliarIntegrity}=await import("./lib/localization-library-familiar-integrity.mjs");
assertLibraryFamiliarIntegrity(libraryFamiliarIntegrityReview,sourceRepairRegistry,printedRegistry);
const fallingFortunesIntegrityReview=read("docs/localization/upgrades/v0.44.1/falling-fortunes-integrity-review.json");
const {assertFallingFortunesIntegrity}=await import("./lib/localization-falling-fortunes-integrity.mjs");
assertFallingFortunesIntegrity(fallingFortunesIntegrityReview,sourceRepairRegistry,printedRegistry);
const kitsuneBoundaryIntegrityReview=read("docs/localization/upgrades/v0.44.1/kitsune-boundary-integrity-review.json");
const {assertKitsuneBoundaryIntegrity}=await import("./lib/localization-kitsune-boundary-integrity.mjs");
assertKitsuneBoundaryIntegrity(kitsuneBoundaryIntegrityReview,sourceRepairRegistry,printedRegistry);
const iaaffratInhabitIntegrityReview=read("docs/localization/upgrades/v0.44.1/iaaffrat-inhabit-integrity-review.json");
const {assertIaaffratInhabitIntegrity}=await import("./lib/localization-iaaffrat-inhabit-integrity.mjs");
assertIaaffratInhabitIntegrity(iaaffratInhabitIntegrityReview,sourceRepairRegistry,printedRegistry);
const hraesvelgrSwallowIntegrityReview=read("docs/localization/upgrades/v0.44.1/hraesvelgr-swallow-integrity-review.json");
const {assertHraesvelgrSwallowIntegrity}=await import("./lib/localization-hraesvelgr-swallow-integrity.mjs");
assertHraesvelgrSwallowIntegrity(hraesvelgrSwallowIntegrityReview,sourceRepairRegistry,printedRegistry);
const savantSoulReview=read("docs/localization/upgrades/v0.44.1/savant-soul-integrity-review.json");
const {assertSavantSoulIntegrity}=await import("./lib/localization-savant-soul-integrity.mjs");
assertSavantSoulIntegrity(savantSoulReview,sourceRepairRegistry);
const fateEaterTablesReview=read("docs/localization/upgrades/v0.44.1/fate-eater-table-integrity-review.json");
const {assertFateEaterTableIntegrity}=await import("./lib/localization-fate-eater-table-integrity.mjs");
assertFateEaterTableIntegrity(fateEaterTablesReview,sourceRepairRegistry);
const solarCommandReview=read("docs/localization/upgrades/v0.44.1/solar-command-integrity-review.json");
const {assertSolarCommandIntegrity}=await import("./lib/localization-solar-command-integrity.mjs");
assertSolarCommandIntegrity(solarCommandReview,sourceRepairRegistry);
const faerieEyeReview=read("docs/localization/upgrades/v0.44.1/faerie-eye-options-integrity-review.json");
for(const row of faerieEyeReview.entries)assertPublishedOptionJoin(row,sourceRepairRegistry.find(repair=>repair.id===row.id));
assert.equal(sourceRepairRegistry.length, sourceRepairs.entries.length+sourceSidebars.entries.length+sourceTables.entries.length+missingPublishedActions.entries.length+recoveredPublishedQuartet.entries.length+publishedOptionJoins.entries.length+2+cambiumReview.repairs.length+leadershipIntegrityReview.repairs.length+cityWatchOrdersReview.repairs.length+wallZombieReview.entries.length+conscriptionReview.entries.length+myconidSporesReview.entries.length+djinniWhirlwindReview.entries.length+ringmageIntegrityReview.repairs.length+einherjarIntegrityReview.repairs.length+faerieEyeReview.entries.length+solarCommandReview.entries.length+fateEaterTablesReview.repairs.length+savantSoulReview.repairs.length+firetamerBoundaryReview.repairs.length+lordZombieBoundaryReview.repairs.length+greaterSphinxRuleReview.repairs.length+gugSwallowIntegrityReview.repairs.length+hundunBabbleIntegrityReview.repairs.length+ijiraqBoundaryIntegrityReview.repairs.length+bodyThiefIntegrityReview.repairs.length+hraesvelgrSwallowIntegrityReview.repairs.length+iaaffratInhabitIntegrityReview.repairs.length+kitsuneBoundaryIntegrityReview.repairs.length+fallingFortunesIntegrityReview.repairs.length+libraryFamiliarIntegrityReview.repairs.length+mastiffPaginationIntegrityReview.repairs.length+morkoCurseIntegrityReview.repairs.length+nightHagSorrowIntegrityReview.repairs.length+artisanCursesIntegrityReview.repairs.length+ostinatoSymbiosisIntegrityReview.repairs.length+phoenixbornMultiattackIntegrityReview.repairs.length+pixieChoicesIntegrityReview.repairs.length+qorgethBiteIntegrityReview.repairs.length+sapPossessionIntegrityReview.repairs.length+a5eWormRegurgitationIntegrityReview.repairs.length+sathaqSwallowIntegrityReview.repairs.length+selangPipingIntegrityReview.repairs.length+fenrisSwallowIntegrityReview.repairs.length+sparkInhabitIntegrityReview.repairs.length+sphinxChoicesIntegrityReview.repairs.length+stryxFamiliarIntegrityReview.repairs.length+titanicIntegrityReview.repairs.length+trapsmithChoicesIntegrityReview.repairs.length+troglodyteDiseaseIntegrityReview.repairs.length+vellsoDiseaseIntegrityReview.repairs.length+vilaChoicesIntegrityReview.repairs.length+waterLeaperSwallowIntegrityReview.repairs.length+witchlightFamiliarIntegrityReview.repairs.length+youngVoidGravityIntegrityReview.repairs.length+zimwiSwallowIntegrityReview.repairs.length+misplacedCreatureLoreIntegrityReview.repairs.length+dokkaebiBangmangiIntegrityReview.repairs.length+a5eSourceBoundariesIntegrityReview.repairs.length);
for (const row of sourceRepairs.entries) assertPrintedSourceRepair(row, sourceRepairRegistry.find(repair => repair.id === row.id));
for (const row of sourceSidebars.entries) assertPrintedSourceSidebar(row,sourceRepairRegistry.find(repair=>repair.id===row.id));
for (const row of sourceTables.entries) assertPrintedSourceTable(row,sourceRepairRegistry.find(repair=>repair.id===row.id));
const oliphauntTermReview=read("docs/localization/upgrades/v0.45.3/oliphaunt-tusk-terminology-review.json");
assert.equal(oliphauntTermReview.entries.length,2);
for(const row of oliphauntTermReview.entries){
 assert.equal(row.registryKey,"pack:cc:oliphaunt");assert.equal(row.sourceName,"Oliphaunt");assert.equal(row.sourceDocument,"Creature Codex");assert.equal(hash(row.english),row.sourceSha256);assert.equal(hash(row.russian),row.russianSha256);assert.equal(hash(row.russianName),row.russianNameSha256);
 assert.deepEqual(printedRegistry[row.registryKey].abilities[row.ability+"\0"+row.english],{name:row.russianName,desc:row.russian});
 if(row.ability==="Gore"){assert.equal(row.previousRussianName,"Рога");assert.equal(row.russianName,"Бивни");assert.equal(row.previousRussian,row.russian);}
 else{assert.equal(row.ability,"Trampling Charge");assert.equal(row.russianName,row.previousRussianName);assert.equal(row.russian,row.previousRussian.replace("«Бодание»","«Бивни»"));}
}
definitionReviews.set("oliphaunt-tusk-terminology-review",oliphauntTermReview.entries);
const pechPickTermReview=read("docs/localization/upgrades/v0.45.3/pech-pick-terminology-review.json");
assert.deepEqual(pechPickTermReview.entries.map(row=>row.registryKey),["pack:cc:pech","pack:cc:pech-lithlord","pack:cc:pech-stonemaster"]);
for(const row of pechPickTermReview.entries){
 assert.equal(row.sourceDocument,"Creature Codex");assert.equal(row.ability,"Pick");assert.equal(row.previousRussianName,"Выбрать");assert.equal(row.russianName,"Кирка");assert.equal(row.previousRussian,row.russian);
 assert.equal(hash(row.english),row.sourceSha256);assert.equal(hash(row.russian),row.russianSha256);assert.equal(hash(row.russianName),row.russianNameSha256);
 assert.deepEqual(printedRegistry[row.registryKey].abilities[row.ability+"\0"+row.english],{name:row.russianName,desc:row.russian});
}
definitionReviews.set("pech-pick-terminology-review",pechPickTermReview.entries);
for (const entry of glossary.entries) {
  for (const key of ["english", "russian", "category", "edition", "sources", "alternatives", "rationale"]) assert.ok(entry[key] !== undefined, `Glossary field ${key}: ${entry.english}`);
  if (entry.context) assert.equal(catalog.contexts[entry.english]?.[entry.context], entry.russian, `${entry.english}: approved contextual term`);
  if (entry.nameTable) assert.equal(names[entry.nameTable]?.[entry.nameKey], entry.russian, `${entry.english}: approved name in ${entry.nameTable}`);
  if (entry.definitionContext) {
    assert.ok(!entry.context && !entry.nameTable, `${entry.english}: a publication definition is distinct from a UI context or generic name table`);
    const binding = entry.definitionBinding;
    assert.ok(binding && definitionReviews.has(binding.review), `${entry.english}: an explicit reviewed definition is required`);
    const candidates = definitionReviews.get(binding.review).filter(row => {
      if (row.sourceSha256 !== binding.sourceSha256) return false;
      if (["item-property", "item-reference"].includes(binding.kind)) return row.bindings?.some(value => value.slug === binding.slug);
      if (binding.kind === "feat-reference") return row.slug === binding.slug;
      if (row.registryKey !== binding.registryKey) return false;
      if (["printed-reference", "creature-reference", "printed-source-table-reference"].includes(binding.kind)) return true;
      if (binding.kind === "printed-title-repair") return row.ability === binding.sourceTitle && row.sourceStructureRepairs?.some(repair => repair.combinedEnglishTitle === entry.english);
      if (binding.kind === "printed-title-completion") return row.ability === binding.sourceTitle && row.sourceTitleCompletion?.publishedEnglishTitle === entry.english;
      return row.ability === entry.english;
    });
    assert.equal(candidates.length, 1, `${entry.english}: one exact source definition`);
    const row = candidates[0];
    assert.equal(hash(row.english), binding.sourceSha256);
    if (binding.kind === "printed-source-repair") {
      assertPrintedSourceRepair(row, sourceRepairRegistry.find(repair => repair.id === row.id));
      assert.equal(row.russianName, entry.russian);
    } else if(binding.kind === "printed-source-table-reference") {
      assertPrintedSourceTable(row,sourceRepairRegistry.find(repair=>repair.id===row.id));
      assert.ok(row.english.includes(binding.englishSurface));
      assert.ok(row.russian.includes(binding.russianSurface));
    } else if (binding.kind === "printed-title-completion") {
      assertPrintedTitleCompletion(entry,row,printedRegistry);
    } else if (binding.kind === "printed-title-repair") {
      assertPrintedTitleRepair(entry, row, printedRegistry);
    } else if (binding.kind === "printed-ability") {
      assert.equal(row.russianName, entry.russian);
      assert.equal(printedRegistry[row.registryKey].abilities[`${row.ability}\0${row.english}`].name, entry.russian);
    } else if (["feat-reference", "item-reference", "printed-reference", "creature-reference"].includes(binding.kind)) {
      // An inflected term inside a complete source field is not a UI key.
      // The exact approved surface forms and full-field hashes bind it to
      // this publication, without adding competing generic translations.
      assert.ok(row.english.toLowerCase().includes((binding.englishSurface ?? entry.english).toLowerCase()), `${entry.english}: source reference`);
      assert.ok(row.russian.toLowerCase().includes((binding.russianSurface ?? entry.russian).toLowerCase()), `${entry.english}: approved contextual surface form`);
      if (binding.kind === "printed-reference") assert.equal(printedRegistry[row.registryKey].abilities[`${row.ability}\0${row.english}`].desc, row.russian);
      else if (binding.kind === "creature-reference") assert.equal(creatureDescriptionRegistry[row.registryKey].russian, row.russian);
      else assert.equal(display[row.english], row.russian);
    } else {
      assert.equal(binding.kind, "item-property");
      let source = row.english;
      for (const repair of row.sourceStructureRepairs ?? []) {
        assert.ok(source.includes(repair.before));
        source = source.replace(repair.before, repair.after);
      }
      if (binding.headingSyntax === "inline-label") {
        assert.ok(source.includes(` ${entry.english}. `), `${entry.english}: complete source inline property title`);
        assert.ok(row.russian.includes(` ${entry.russian}. `));
      } else {
        assert.equal(binding.headingSyntax, undefined);
        assert.ok(source.includes(`- **${entry.english}.**`), `${entry.english}: complete source property title`);
        assert.ok(row.russian.includes(`- **${entry.russian}.**`));
      }
      assert.equal(display[row.english], row.russian);
    }
    sourceQualifiedGlossaryChecks++;
  }
}
const dice = text => {
  const found = {};
  for (const token of text.match(/\b\d*d\d+\b/gi) ?? []) found[token] = (found[token] ?? 0) + 1;
  return Object.fromEntries(Object.entries(found).sort());
};
const diceExceptions = [];
for (const [i, page] of book.pages.entries()) {
  const before = dice(englishBook.pages[i].md);
  const after = dice(page.md);
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    assert.equal(page.id, "teleport", "Only the documented explanatory d10 may differ");
    assert.deepEqual(after, { ...before, d10: 1 });
    diceExceptions.push({ page: page.id, reason: "Additional explanatory d10; original rolls retained" });
  }
}
const {assertNativeOptionLabels} = await import('./lib/localization-native-options.mjs');
const nativeOptionLabels = assertNativeOptionLabels(read('docs/localization/upgrades/v0.45.0/native-option-labels-review.json'), read('src/lib/i18n/printed-abilities-ru.json'));
const {assertNativeAttackInputs, assertNativeAbilityInputs} = await import('./lib/localization-native-attack-inputs.mjs');
const nativeAttackInputs = assertNativeAttackInputs(read('docs/localization/upgrades/v0.45.0/native-attack-inputs-review.json'), read('src/lib/i18n/printed-abilities-ru.json'));
const nativeAbilityInputs = assertNativeAbilityInputs(read('docs/localization/upgrades/v0.45.0/native-ability-inputs-review.json'), read('src/lib/i18n/printed-abilities-ru.json'), read('src/lib/i18n/printed-source-repairs-ru.json'));
const {assertNativeSpawnAliases} = await import('./lib/localization-native-spawn-aliases.mjs');
const nativeSpawnAliases = assertNativeSpawnAliases(read('docs/localization/upgrades/v0.45.0/native-spawn-aliases-review.json'), read('src/lib/i18n/printed-abilities-ru.json'));
const {assertNativeLairOptions} = await import('./lib/localization-native-lair-options.mjs');
const nativeLairOptions = assertNativeLairOptions(read('docs/localization/upgrades/v0.45.0/native-lair-options-review.json'), read('src/lib/i18n/printed-abilities-ru.json'), read('src/lib/i18n/published-creature-descriptions-ru.json'));
const report = {
  baseCommit: git("rev-parse", "HEAD").trim(),
  upstreamSourceReference: sourceRef,
  scope: "Integration invariants; not a complete editorial/mechanics approval",
  counts: { messages: Object.keys(catalog.messages).length, contextVariants: Object.values(catalog.contexts).reduce((n, v) => n + Object.keys(v).length, 0), pluralPairs: Object.keys(catalog.plurals).length, displayStrings: Object.keys(display).length, names: Object.values(names).reduce((n, v) => n + Object.keys(v).length, 0), resources: Object.keys(resources).length, pages: book.pages.length, glossary: glossary.entries.length },
  recoveredNames: recovered.filter(row => row.status === "recovered").length,
  unresolvedNames: recovered.filter(row => row.status !== "recovered").map(({ table, key }) => ({ table, key })),
  diceExceptions,
  approvedBookLabelChecks,
  conditionImmunityChecks,
  displayNumericChecks,
  sourceQualifiedGlossaryChecks,
  reviewedSpellReferences: spellReferenceReview.checkedReferences.length,
  reviewedResourceGuidance: resourceReview.checkedResources.length,
  nativeOptionLabels,
  nativeAttackInputs,
  nativeAbilityInputs,
  nativeSpawnAliases,
  nativeLairOptions,
  descriptionReviewPending: glossary.entries.filter(row => row.descriptionReviewStatus === "editorial-pending").length,
  unchangedSources: fingerprints,
  foreignCatalogs,
  editorialPending: glossary.entries.filter(row => row.reviewStatus === "editorial-pending").length,
};
fs.writeFileSync(path.join(root, "docs/localization/audit-results.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify({ ...report, unchangedSources: `${Object.keys(fingerprints).length} fingerprints verified` }, null, 2));
