// Offline, complete-field preparation from the explicitly pinned public pack.
// Preview by default; only --write updates literal Russian display bindings.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire, register } from "node:module";
import { pathToFileURL } from "node:url";
const root = path.resolve(import.meta.dirname, "..");
const read = file => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
const hash = text => createHash("sha256").update(text).digest("hex");
register(pathToFileURL(`${root}/scripts/lib/register-alias.mjs`), import.meta.url);
await import(pathToFileURL(`${root}/src/lib/i18n/ru-catalog.ts`));
const { ruTables } = await import(pathToFileURL(`${root}/src/lib/i18n/ru-tables.ts`));
const { printedBlockDisplay } = await import(pathToFileURL(`${root}/src/lib/i18n/printed-ability-display-logic.ts`));
const { getEntryDetail } = await import(pathToFileURL(`${root}/src/lib/content/index.ts`));
const { contentName } = await import(pathToFileURL(`${root}/src/lib/content/names.ts`));
const { abilityDisplayName } = await import(pathToFileURL(`${root}/src/lib/i18n/game-terms-logic.ts`));
const { printedBlockOf } = await import(pathToFileURL(`${root}/src/lib/bestiary/printed-block.ts`));
const { parseRulesBlocks } = await import(pathToFileURL(`${root}/src/lib/help/rules-text.ts`));
const { ruleQuantities } = await import(pathToFileURL(`${root}/scripts/lib/localization-rule-quantities.mjs`));
const prior = read("docs/localization/upgrades/v0.44.1/complete-trait-projection-review.json");
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
assert.ok(fixture && process.env.CONTENT_DB_PATH);
assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
assert.equal(hash(fs.readFileSync(fixture)), prior.publicPackSha256);
const require = createRequire(path.join(root, "package.json"));
const db = new (require("better-sqlite3-multiple-ciphers"))(fixture, { readonly: true, fileMustExist: true });
const normalize = text => text.replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
const spells = new Map(), seenSpells = new Set();
for (const raw of db.prepare("SELECT slug FROM spells").all()) {
  const entry = getEntryDetail("spells", raw.slug);
  if (!entry || seenSpells.has(entry.slug)) continue;
  seenSpells.add(entry.slug);
  const russianName = contentName("spells", { name: entry.name, slug: entry.slug, source: entry.source }, "ru");
  if (russianName === entry.name) continue;
  const key = normalize(entry.name), variants = spells.get(key) ?? new Map();
  const source = variants.get(russianName) ?? { englishName: entry.name, russianName, sourceSlugs: [] };
  source.sourceSlugs.push(entry.slug); variants.set(russianName, source); spells.set(key, variants);
}
const byFirst = new Map();
for (const [key, variants] of spells) {
  if (variants.size !== 1) continue;
  const first = key.split(" ")[0];
  const candidates = byFirst.get(first) ?? [];
  candidates.push({ key, reference: [...variants.values()][0] }); byFirst.set(first, candidates);
}
function parseSpellList(source) {
  const text = normalize(source).replace(/\.$/, "");
  if (/[()[\]{}<>*_]/.test(text)) return null;
  const memo = new Map();
  function at(start) {
    let position = start;
    while (/[\s,;]/.test(text[position] ?? "") && position < text.length) position++;
    if (text.startsWith("and ", position) && start > 0) position += 4;
    if (position === text.length) return [[]];
    if (memo.has(position)) return memo.get(position);
    const first = /^[^\s,;]+/.exec(text.slice(position))?.[0];
    const out = [];
    for (const candidate of byFirst.get(first) ?? []) {
      if (!text.startsWith(candidate.key, position)) continue;
      const end = position + candidate.key.length;
      if (end < text.length && !/[\s,;]/.test(text[end])) continue;
      for (const rest of at(end)) {
        out.push([candidate.reference, ...rest]);
        if (out.length > 1) break;
      }
      if (out.length > 1) break;
    }
    memo.set(position, out); return out;
  }
  const alternatives = at(0);
  return alternatives.length === 1 && alternatives[0].length ? alternatives[0] : null;
}
const identity = text => normalize(text).replace(/^(?:the|an?) /, "");
const selfAliases = {
 "adult-black-dragon-lich-a5e": ["dragon"], "cloud-giant-noble-a5e": ["giant"], "stone-giant-stonetalker-a5e": ["giant"], "storm-giant-monarch-a5e": ["giant"],
 "deep-one-hybrid-priest": ["deep one priest"], "labyrinth-keeper": ["minotaur labyrinth keeper"], "ahu-nixta-drudge": ["ahu-nixta", "ahunixta"]
};
function own(actor, name, slug) {
  const n = identity(name), words = n.split(/,\s*/);
  const names = [n, ...(selfAliases[slug] ?? []), ...(words.length === 2 ? [`${words[1]} ${words[0]}`] : [])];
  const raw = identity(actor);
  const candidates = [raw, raw.replace(/'s$/, ""), raw.replace(/'$/, ""), raw.replace(/s'$/, ""), raw.replace(/s$/, "")];
  return candidates.some(a => ["it", "its", "she", "he", "the creature", "this creature"].includes(a) || names.some(value => value === a || value.startsWith(`${a} `) || value.startsWith(`${a},`) || value.endsWith(` ${a}`)));
}
const reviewFile = path.join(root, "docs/localization/upgrades/v0.44.1/innate-spellcasting-review.json");
const previous = fs.existsSync(reviewFile) ? JSON.parse(fs.readFileSync(reviewFile, "utf8")) : { entries: [] };
const prepared = new Set(previous.entries.map(row => `${row.document}\0${row.slug}\0${row.ability}\0${row.english}`));
const entries = [], rejected = [], seen = new Set();
const registry = ruTables().printedAbilities;
for (const raw of db.prepare("SELECT slug FROM monsters").all()) {
  const entry = getEntryDetail("monsters", raw.slug);
  if (!entry || seen.has(entry.slug) || !prior.documents[entry.documentSlug]) continue;
  seen.add(entry.slug);
  const block = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
  if (!block) continue;
  block.source = { name: entry.name, document: entry.document };
  const owners = Object.entries(registry).filter(([, record]) => record.sourceName === entry.name && record.sourceDocument === entry.document);
  assert.ok(owners.length <= 1);
  const key = owners[0]?.[0] ?? `pack:${entry.documentSlug}:${entry.slug}`;
  const record = owners[0]?.[1] ?? { sourceName: entry.name, sourceDocument: entry.document, abilities: {}, legendary: {} };
  for (const section of ["traits", "actions"]) for (const [index, ability] of block[section].entries()) {
    if (ability.name !== "Innate Spellcasting" || (record.abilities[`${ability.name}\0${ability.desc}`] && !prepared.has(`${entry.documentSlug}\0${entry.slug}\0${ability.name}\0${ability.desc}`))) continue;
    const refuse = reason => rejected.push({ slug: entry.slug, reason, english: ability.desc });
    const shape = parseRulesBlocks(ability.desc);
    if (shape.length !== 1 || shape[0].kind !== "paragraph" || /[*_<>[\]{}]/.test(ability.desc)) { refuse("formatting-needs-separate-complete-review"); continue; }
    let text = ability.desc.replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
    let introductorySpellcaster = false;
    const intro = /^(.+?) is an innate spellcaster\. (.+)$/.exec(text);
    if (intro && own(intro[1], entry.name, entry.slug)) { introductorySpellcaster = true; text = intro[2]; }
    const prefix = /^(.*?)\s+(?:innate )?(?:spellcasting|casting) (?:ability(?: score)?|attribute) is (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)(?: \((?:spell )?save DC (\d+)(?:, ([+-]\d+) to hit with spell attacks)?\))?\. (.+?) can (?:innately cast|cast) the following spells?(?: innately)?(?:,? (?:requiring|without requiring) (no material or somatic components|no verbal or material components|no material components|no components|material or somatic components|only verbal components|only somatic components|only alcohol as a component))?[:.]?\s*(.+)$/i.exec(text);
    if (!prefix || !own(prefix[1], entry.name, entry.slug) || !own(prefix[5], entry.name, entry.slug)) { refuse("unknown-full-prefix-or-self-reference"); continue; }
    const list = prefix[7];
    const headers = [...list.matchAll(/(constant|at will|\d+\/(?:day|week|month)(?: each)?)\s*:/gi)];
    if (!headers.length || headers[0].index !== 0) { refuse("unknown-rate-or-additional-prose"); continue; }
    const groups = headers.map((header, i) => {
      const source = list.slice(header.index + header[0].length, headers[i + 1]?.index ?? list.length).trim();
      const refs = parseSpellList(source);
      return refs ? { rate: normalize(header[1]), source, references: refs } : null;
    });
    if (groups.some(group => !group)) { refuse("unknown-spell-qualifier-or-ambiguous-spell-segmentation"); continue; }
    const components = { "": "", "only alcohol as a component": "используя в качестве компонента только алкоголь", "no material or somatic components": "без материальных и соматических компонентов", "material or somatic components": "без материальных и соматических компонентов", "no verbal or material components": "без вербальных и материальных компонентов", "only somatic components": "используя только соматические компоненты", "no material components": "без материальных компонентов", "no components": "без компонентов", "only verbal components": "используя только вербальные компоненты" }[normalize(prefix[6] ?? "")];
    const statistics = prefix[3] ? ` (Сл спасброска от заклинаний ${prefix[3]}${prefix[4] ? `, ${prefix[4]} к броскам атаки заклинаниями` : ""})` : "";
    const rate = value => {
      if (value === "constant") return "Постоянно";
      if (value === "at will") return "Неограниченно";
      const [, n, unit, each] = /^(\d+)\/(day|week|month)( each)?$/.exec(value);
      const v = Number(n), form = v % 100 >= 11 && v % 100 <= 14 ? "раз" : v % 10 >= 2 && v % 10 <= 4 ? "раза" : each && v % 10 === 1 ? "разу" : "раз";
      return `${each ? "По " : ""}${n} ${form} в ${unit === "day" ? "день" : unit === "week" ? "неделю" : "месяц"}${each ? " каждое" : ""}`;
    };
    const russianName = "Врождённое колдовство";
    const russian = `${introductorySpellcaster ? "Существо обладает врождённым колдовством. " : ""}Базовая характеристика врождённого колдовства существа — ${abilityDisplayName(prefix[2], "ru")}${statistics}. Существо может накладывать следующие заклинания${prefix[6] ? (/^only/.test(prefix[6]) ? ", " : " ") + components : ""}: ${groups.map(group => `${rate(group.rate)}: ${group.references.map(ref => `«${ref.russianName}»`).join(", ")}`).join("; ")}.`;
    if (JSON.stringify(ruleQuantities(russian)) !== JSON.stringify(ruleQuantities(ability.desc))) { refuse("source-numeric-qualifier-needs-separate-review"); continue; }
    assert.doesNotMatch(russian, /[A-Za-z]{3,}/);
    assert.deepEqual(parseRulesBlocks(russian).map(value => value.kind), shape.map(value => value.kind));
    const frozen = JSON.stringify(block);
    const value = { name: russianName, desc: russian };
    if (record.abilities[`${ability.name}\0${ability.desc}`]) assert.deepEqual(record.abilities[`${ability.name}\0${ability.desc}`], value, "Do not overwrite a reviewed translation");
    record.abilities[`${ability.name}\0${ability.desc}`] = value; registry[key] = record;
    assert.equal(printedBlockDisplay(block, "ru")[section][index].desc, russian);
    assert.equal(JSON.stringify(block), frozen);
    for (const locale of ["en", "fr", "es", "de"]) assert.equal(printedBlockDisplay(block, locale), block);
    const edited = { ...block, [section]: block[section].map((row, i) => i === index ? { ...row, desc: `${row.desc} My own rule.` } : row) };
    assert.equal(printedBlockDisplay(edited, "ru")[section][index], edited[section][index]);
    entries.push({ slug: entry.slug, name: entry.name, document: entry.documentSlug, sourceTitle: entry.document, license: prior.documents[entry.documentSlug].license,
      registryKey: key, field: `printed.${section}[${index}]`, ability: ability.name, english: ability.desc, russian, russianName,
      parameters: { rule: "complete-innate-spellcasting", sourceActors: [prefix[1], prefix[5]], ability: prefix[2], saveDc: prefix[3] ?? null, spellAttack: prefix[4] ?? null, components: normalize(prefix[6] ?? ""), introductorySpellcaster, groups },
      sourceSha256: hash(ability.desc), russianSha256: hash(russian), russianNameSha256: hash(russianName) });
  }
}
db.close();
const counts = { fields: entries.length, creatures: new Set(entries.map(row => row.slug)).size, publications: new Set(entries.map(row => row.document)).size,
  spellReferences: entries.reduce((sum, row) => sum + row.parameters.groups.reduce((n, group) => n + group.references.length, 0), 0) };
const result = { publicPackSha256: prior.publicPackSha256,
  scope: "Complete source-qualified one-paragraph Innate Spellcasting fields with unambiguous canonical spell lists. Unknown actors, additional prose, qualifications and formatting remain explicit review work. No parser from this script runs in the application.",
  documents: Object.fromEntries([...new Set(entries.map(row => row.document))].map(key => [key, prior.documents[key]])), counts, rejected, entries };
if (process.argv.includes("--write")) {
  assert.ok(entries.length > 0);
  fs.writeFileSync(reviewFile, `${JSON.stringify(result, null, 2)}\n`);
  fs.writeFileSync(path.join(root, "src/lib/i18n/printed-abilities-ru.json"), `${JSON.stringify(registry, null, 2)}\n`);
}
console.log(JSON.stringify({ counts, rejected: rejected.reduce((r, row) => ({ ...r, [row.reason]: (r[row.reason] ?? 0) + 1 }), {}), written: process.argv.includes("--write") }, null, 2));
