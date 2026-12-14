// Supply the pinned public pack explicitly. Only --write persists complete
// literal display bindings; neither this script nor its helper runs in OGM.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { createRequire, register } from "node:module";
import { translatePublishedTrait } from "./lib/localization-published-traits.mjs";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const hash = text => createHash("sha256").update(text).digest("hex");
const prior = read("docs/localization/upgrades/v0.44.1/complete-trait-projection-review.json");
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
assert.ok(fixture && process.env.CONTENT_DB_PATH, "Explicitly supply the same pinned public fixture in both path variables");
assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
assert.equal(hash(fs.readFileSync(fixture)), prior.publicPackSha256);
const require = createRequire(import.meta.url);
const db = new (require("better-sqlite3-multiple-ciphers"))(fixture, { readonly: true, fileMustExist: true });
const { getEntryDetail } = await import("../src/lib/content/index.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const reviewUrl = new URL("../docs/localization/upgrades/v0.44.1/supplemental-published-traits-review.json", import.meta.url);
const previous = fs.existsSync(reviewUrl) ? JSON.parse(fs.readFileSync(reviewUrl, "utf8")) : { entries: [] };
const prepared = new Set(previous.entries.map(row => `${row.document}\0${row.slug}\0${row.ability}\0${row.english}`));
const entries = [], seen = new Set();
for (const raw of db.prepare("SELECT slug FROM monsters").all()) {
  const entry = getEntryDetail("monsters", raw.slug);
  if (!entry || seen.has(entry.slug) || !prior.documents[entry.documentSlug]) continue;
  seen.add(entry.slug);
  const block = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
  if (!block) continue;
  const owners = Object.entries(registry).filter(([, record]) => record.sourceName === entry.name && record.sourceDocument === entry.document);
  assert.ok(owners.length <= 1, `${entry.slug}: source ownership is unambiguous`);
  const key = owners[0]?.[0] ?? `pack:${entry.documentSlug}:${entry.slug}`;
  const record = owners[0]?.[1] ?? { sourceName: entry.name, sourceDocument: entry.document, abilities: {}, legendary: {} };
  for (const [index, ability] of block.traits.entries()) {
    const pair = `${ability.name}\0${ability.desc}`;
    if (record.abilities[pair] && !prepared.has(`${entry.documentSlug}\0${entry.slug}\0${pair}`)) continue;
    const translated = translatePublishedTrait(ability, entry.name, entry.slug, entry.documentSlug);
    if (!translated) continue;
    assert.deepEqual(ruleQuantities(translated.russian), ruleQuantities(ability.desc), entry.slug);
    const value = { name: translated.russianName, desc: translated.russian };
    if (record.abilities[pair]) assert.deepEqual(record.abilities[pair], value, "Do not overwrite an edited translation");
    record.abilities[pair] = value;
    entries.push({ slug: entry.slug, name: entry.name, document: entry.documentSlug, sourceTitle: entry.document, license: prior.documents[entry.documentSlug].license,
      registryKey: key, field: `printed.traits[${index}]`, ability: ability.name, english: ability.desc, ...translated,
      sourceSha256: hash(ability.desc), russianSha256: hash(translated.russian), russianNameSha256: hash(translated.russianName) });
  }
  if (entries.some(row => row.registryKey === key)) registry[key] = record;
}
db.close();
const byRule = {};
for (const row of entries) byRule[row.parameters.rule] = (byRule[row.parameters.rule] ?? 0) + 1;
const counts = { fields: entries.length, creatures: new Set(entries.map(row => row.slug)).size, publications: new Set(entries.map(row => row.document)).size, byRule };
console.log(JSON.stringify(counts, null, 2));
if (process.argv.includes("--write")) {
  assert.ok(entries.length > 0);
  fs.writeFileSync(new URL("../src/lib/i18n/printed-abilities-ru.json", import.meta.url), `${JSON.stringify(registry, null, 2)}\n`);
  fs.writeFileSync(reviewUrl, `${JSON.stringify({ publicPackSha256: prior.publicPackSha256,
    scope: "Complete published intrinsic traits prepared offline from finite whole-field rules. Unknown actors, extra sentences, conditions and altered mechanics are refused. Runtime only uses canonical publication/name/full-English literal bindings.",
    documents: Object.fromEntries([...new Set(entries.map(row => row.document))].map(key => [key, prior.documents[key]])), counts, entries }, null, 2)}\n`);
}
