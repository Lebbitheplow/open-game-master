// Optional Open5e source audit, independent of any installed/game database.
// node scripts/audit-russian-gameplay.mjs /path/to/open5e-api/data
// --language-only fails on English gaps while retaining source-rule issues.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { displayRulesText } = await import("../src/lib/i18n/rules-display-logic.ts");
const { spellMetadataText, spellDisplayData, spellDisplayFlag } = await import("../src/lib/i18n/spell-display-logic.ts");
const { spellSummary } = await import("../src/lib/help/index.ts");
const { servedSpellRow, servedSpellRows } = await import("../src/lib/content/spell-overrides.ts");
const { bundledSpellRows } = await import("../src/lib/rulebook/catalog-rows.ts");
const root = path.resolve(import.meta.dirname, "..");
const languageOnly = process.argv.includes("--language-only");
const positional = process.argv.slice(2).filter(value => value !== "--language-only");
const source = positional[0];
const outputPath = positional[1] ? path.resolve(positional[1]) : path.join(root, "docs/localization/open5e-display-gaps.json");
if (!source) throw new Error("Pass a read-only Open5e source data directory; no game database is used.");
const files = [];
const walk = dir => { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) { const file = path.join(dir, entry.name); if (entry.isDirectory()) walk(file); else if (entry.name === "Spell.json") files.push(file); } };
walk(source);
const rows = [];
const engineRows = [];
const hash = text => createHash("sha256").update(text).digest("hex");
const sourceIssues = JSON.parse(fs.readFileSync(path.join(root, "docs/localization/open5e-source-issues-review.json"), "utf8")).issues
  .filter(issue => issue.status === "needs-source-reconciliation");
const pendingSourceFields = [];
// Any remaining Latin word needs review, including table headings such as
// Size and HP. Dice notation remains unchanged and is not a prose word.
const literalApprovals = JSON.parse(fs.readFileSync(path.join(root, "docs/localization/open5e-prose-review.json"), "utf8")).entries.filter(row => row.preservedLiterals?.length);
const stillEnglish = (text, sourceText) => {
  // A quoted canonical password is not English prose. The exception only
  // applies to its reviewed complete source and complete Russian rendering.
  const approved = literalApprovals.find(row => row.english === sourceText && row.russian === text);
  for (const literal of approved?.preservedLiterals ?? []) text = text.replaceAll(literal, "");
  // Markdown destinations are source identifiers, not display prose.
  return /[A-Za-z]{2,}/.test(text.replace(/\]\(https?:\/\/[^)\s]+\)/g, "]()"));
};
function untranslatedFields(f, originalName, slug) {
  const name = contentName("spells", { name: originalName, slug, source: "open5e" }, "ru");
  const sourceDescription = typeof f.desc === "string" ? f.desc : "";
  const desc = displayRulesText("ru", sourceDescription);
  const higher = f.higher_level ? displayRulesText("ru", f.higher_level) : "";
  const metadata = [spellMetadataText(f, "ru"), spellSummary(f, "ru")].join("\n");
  return [(!/[А-Яа-яЁё]/.test(name) || stillEnglish(name)) && "name", (!sourceDescription.trim() || desc === sourceDescription || stillEnglish(desc, sourceDescription)) && "description", f.higher_level && (higher === f.higher_level || stillEnglish(higher, f.higher_level)) && "higher_level", stillEnglish(metadata) && "metadata"].filter(Boolean);
}
const summary = values => ({
  definitions: values.length,
  completeDefinitions: values.filter(row => !row.untranslatedFields.length).length,
  missingNames: values.filter(row => row.untranslatedFields.includes("name")).length,
  missingDescriptions: values.filter(row => row.untranslatedFields.includes("description")).length,
  missingScaling: values.filter(row => row.untranslatedFields.includes("higher_level")).length,
  missingMetadata: values.filter(row => row.untranslatedFields.includes("metadata")).length,
  localizationComplete: values.every(row => !row.untranslatedFields.length),
  definitionsWithGaps: values.filter(row => row.untranslatedFields.length),
});
for (const file of files.sort()) {
  if (/srd-2024|open5e-2024/.test(file)) continue;
  for (const row of JSON.parse(fs.readFileSync(file, "utf8"))) {
    const f = row.fields ?? row;
    if (!f.name) continue;
    const slug = String(row.pk ?? f.key ?? f.slug ?? "");
    // Ingredient names need checking too: "a silver coin" contains none
    // of the prose keywords above, yet is still untranslated metadata.
    // Single-letter V/S/M and dice notation are protocol/notation, not prose.
    const identity = { source: path.relative(source, file).split(path.sep).join("/"), id: slug, name: f.name, documentId: f.document ?? null, sourceSha256: hash(JSON.stringify(f)) };
    const unresolved = [];
    for (const issue of sourceIssues) for (const field of issue.sources) {
      if (field.file !== identity.source || field.id !== slug) continue;
      if (hash(f[field.field] ?? "") !== field.englishSha256) throw new Error(`Reconcile changed source issue ${issue.id}/${identity.source}/${slug}`);
      unresolved.push(field.field === "desc" ? "description" : field.field);
      pendingSourceFields.push({ issueId: issue.id, ...field });
    }
    // Cyrillic alone must not approve a damaged source with missing rules.
    // Resolution requires an explicit source review, not a passing word scan.
    const languageFields = untranslatedFields(f, f.name, slug);
    rows.push({ ...identity, languageFields, untranslatedFields: [...new Set([...languageFields, ...unresolved])] });
    const canonical = servedSpellRow({ slug, name: f.name, documentSlug: path.basename(path.dirname(file)), level: Number(f.level_int ?? f.spell_level ?? f.level ?? 0), school: typeof f.school === "string" ? f.school : f.school?.name ?? "", classes: [], ritual: spellDisplayFlag(f.can_be_cast_as_ritual ?? f.ritual), concentration: spellDisplayFlag(f.requires_concentration ?? f.concentration), aliases: [], data: f });
    const effectiveData = spellDisplayData(canonical);
    const engineLanguageFields = untranslatedFields(effectiveData, canonical.name, canonical.slug);
    engineRows.push({ ...identity, displaySourceSha256: hash(JSON.stringify(effectiveData)), languageFields: engineLanguageFields, untranslatedFields: [...new Set([...engineLanguageFields, ...unresolved])] });
    if (hash(JSON.stringify(f)) !== identity.sourceSha256) throw new Error(`Display mutated source ${identity.source}/${slug}`);
  }
}
const localRows = [...bundledSpellRows(), ...servedSpellRows([])].map(entry => {
  const data = spellDisplayData(entry);
  return { source: entry.source === "srd" ? "bundled-srd-5.1" : "authored-spells", id: entry.slug, name: entry.name, documentId: entry.documentSlug, sourceSha256: hash(JSON.stringify(data)), untranslatedFields: untranslatedFields(data, entry.name, entry.slug) };
});
const result = {
  scope: "Read-only official Open5e source snapshot; versioned definitions, not the absent installed content pack. Duplicate names in different documents remain separate definitions. No 2024 rows.",
  definitions: rows.length,
  names: new Set(rows.map(row => row.name.toLowerCase())).size,
  sourceFiles: files.sort().map(file => ({ path: path.relative(source, file).split(path.sep).join("/"), sha256: hash(fs.readFileSync(file, "utf8")) })),
  namesWithGaps: new Set(rows.filter(row => row.untranslatedFields.length).map(row => row.name.toLowerCase())).size,
  uniqueNameGaps: Object.fromEntries(["name", "description", "higher_level", "metadata"].map(field => [field, new Set(rows.filter(row => row.untranslatedFields.includes(field)).map(row => row.name.toLowerCase())).size])),
  pendingSourceFields,
  ...summary(rows),
  engineVariants: summary(engineRows),
  // Keep translation coverage separate from source-rule completeness.
  // A Russian rendering of a broken field never clears its source issue.
  languageOnly: summary(rows.map(row => ({ ...row, untranslatedFields: row.languageFields }))),
  engineLanguageOnly: summary(engineRows.map(row => ({ ...row, untranslatedFields: row.languageFields }))),
  localDefinitions: summary(localRows),
  localizationComplete: [...rows, ...engineRows, ...localRows].every(row => !row.untranslatedFields.length),
};
fs.writeFileSync(outputPath, JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify({ ...result, definitionsWithGaps: result.definitionsWithGaps.length, engineVariants: { ...result.engineVariants, definitionsWithGaps: result.engineVariants.definitionsWithGaps.length }, localDefinitions: { ...result.localDefinitions, definitionsWithGaps: result.localDefinitions.definitionsWithGaps.length } }, null, 2));
// The default audit still rejects incomplete rules. CI can separately catch
// new English text without disguising known source problems as complete.
const languageComplete = result.languageOnly.localizationComplete && result.engineLanguageOnly.localizationComplete && result.localDefinitions.localizationComplete;
if (languageOnly ? !languageComplete : !result.localizationComplete) process.exitCode = 1;
