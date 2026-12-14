// Offline source preparation only. Runtime receives complete literal bindings;
// an unfamiliar action, condition, alternative or additional sentence is refused.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { createRequire, register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const hash = text => createHash("sha256").update(text).digest("hex");
const prior = read("docs/localization/upgrades/v0.44.1/complete-trait-projection-review.json");
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
assert.ok(fixture && process.env.CONTENT_DB_PATH, "Explicitly supply the pinned public fixture in both content path variables");
assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
assert.equal(hash(fs.readFileSync(fixture)), prior.publicPackSha256);
const require = createRequire(import.meta.url);
const Database = require("better-sqlite3-multiple-ciphers");
const db = new Database(fixture, { readonly: true, fileMustExist: true });
const { getEntryDetail } = await import("../src/lib/content/index.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const reviewUrl = new URL("../docs/localization/upgrades/v0.44.1/multiattack-projection-review.json", import.meta.url);
const previous = fs.existsSync(reviewUrl) ? JSON.parse(fs.readFileSync(reviewUrl, "utf8")) : { entries: [] };
const prepared = new Set(previous.entries.map(row => `${row.document}\0${row.slug}\0${row.english}`));
const numbers = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const feminine = { one: "одну", two: "две", three: "три", four: "четыре", five: "пять", six: "шесть", seven: "семь", eight: "восемь", nine: "девять", ten: "десять" };
const N = "(?:one|two|three|four|five|six|seven|eight|nine|ten|[0-9]+)";
const number = token => numbers[token.toLowerCase()] ?? Number(token);
const renderNumber = token => feminine[token.toLowerCase()] ?? token;
const form = n => n % 100 >= 11 && n % 100 <= 14 ? 2 : n % 10 === 1 ? 0 : n % 10 >= 2 && n % 10 <= 4 ? 1 : 2;
const identity = text => text.toLowerCase().replace(/^(?:the|an?) /, "").replace(/\s+/g, " ").trim();
const ownActor = (actor, name) => ["it", "the creature", "the monster"].includes(actor.toLowerCase()) || identity(actor) === identity(name) ||
  identity(name).startsWith(`${identity(actor)} `) || identity(name).startsWith(`${identity(actor)},`) || identity(name).endsWith(` ${identity(actor)}`);
const entries = [], seen = new Set(), rejected = {};
const refuse = reason => { rejected[reason] = (rejected[reason] ?? 0) + 1; };
for (const raw of db.prepare("SELECT slug FROM monsters").all()) {
  const entry = getEntryDetail("monsters", raw.slug);
  if (!entry || seen.has(entry.slug) || !prior.documents[entry.documentSlug]) continue;
  seen.add(entry.slug);
  const block = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
  if (!block) continue;
  const owners = Object.entries(registry).filter(([, record]) => record.sourceName === entry.name && record.sourceDocument === entry.document);
  assert.ok(owners.length <= 1, `${entry.slug}: publication identity must be unique`);
  const key = owners[0]?.[0] ?? `pack:${entry.documentSlug}:${entry.slug}`;
  const record = owners[0]?.[1] ?? { sourceName: entry.name, sourceDocument: entry.document, abilities: {}, legendary: {} };
  const aliases = new Map();
  for (const action of block.actions) {
    const translated = record.abilities[`${action.name}\0${action.desc}`];
    if (!translated || action.name === "Multiattack") continue;
    const name = action.name.toLowerCase();
    const variants = [name, `${name}s`, `${name}es`];
    if (name.endsWith("s")) variants.push(name.slice(0, -1));
    if (name.endsWith("y")) variants.push(`${name.slice(0, -1)}ies`);
    for (const variant of variants) {
      const options = aliases.get(variant) ?? new Map();
      options.set(translated.name, { ability: action.name, english: action.desc, sourceSha256: hash(action.desc), russianName: translated.name });
      aliases.set(variant, options);
    }
  }
  for (const [index, ability] of block.actions.entries()) {
    if (ability.name !== "Multiattack") continue;
    const pair = `${ability.name}\0${ability.desc}`;
    if (record.abilities[pair] && !prepared.has(`${entry.documentSlug}\0${entry.slug}\0${ability.desc}`)) continue;
    const frame = /^(.+?) makes (.+)\.$/i.exec(ability.desc);
    if (!frame || !ownActor(frame[1], entry.name)) { refuse("additional-clause-or-unknown-self"); continue; }
    const header = new RegExp(`^(${N}) attacks[:,] (.+)$`, "i").exec(frame[2]);
    const sourceParts = (header ? header[2] : frame[2]).split(new RegExp(`(?:, (?:and )?| and )(?=${N} )`, "i"));
    const part = text => {
      let match = new RegExp(`^(${N}) with (?:(?:its|his|her|the) )?(.+)$`, "i").exec(text);
      if (!match) match = new RegExp(`^(${N})(?: (.+?))? attacks?$`, "i").exec(text);
      if (!match && header) match = new RegExp(`^(${N}) (.+)$`, "i").exec(text);
      if (!match) return null;
      const sourceLabel = match[2] ?? "", what = sourceLabel.toLowerCase();
      const kind = ["", "melee", "ranged", "weapon", "melee weapon", "ranged weapon", "spell", "melee spell", "ranged spell"].includes(what) ? what : null;
      let options = aliases.get(what);
      if (!options) options = aliases.get(what.replace(/ attacks?$/, ""));
      if (kind === null && options?.size !== 1) return null;
      return { sourceNumber: match[1], count: number(match[1]), kind, sourceLabel, reference: kind === null ? [...options.values()][0] : null };
    };
    const parts = sourceParts.map(part);
    if (parts.some(value => !value)) { refuse("unsupported-grammar-or-untranslated-action-reference"); continue; }
    if (header && parts.reduce((sum, value) => sum + value.count, 0) !== number(header[1])) { refuse("source-total-disagrees-with-components"); continue; }
    const phrase = value => {
      const f = form(value.count);
      const adjective = value.kind?.includes("melee") ? ["рукопашную", "рукопашные", "рукопашных"][f] : value.kind?.includes("ranged") ? ["дальнобойную", "дальнобойные", "дальнобойных"][f] : "";
      const type = value.kind?.includes("weapon") ? " оружием" : value.kind?.includes("spell") ? " заклинанием" : "";
      return `${renderNumber(value.sourceNumber)} ${adjective ? `${adjective} ` : ""}${["атаку", "атаки", "атак"][f]}${type}${value.reference ? ` «${value.reference.russianName}»` : ""}`;
    };
    const russian = `Существо совершает ${header ? `${renderNumber(header[1])} ${["атаку", "атаки", "атак"][form(number(header[1]))]}: ` : ""}${parts.map(phrase).join(" и ")}.`;
    if (JSON.stringify(ruleQuantities(russian)) !== JSON.stringify(ruleQuantities(ability.desc))) { refuse("numeric-action-title-needs-separate-review"); continue; }
    assert.doesNotMatch(russian, /[A-Za-z]{3,}/);
    const translated = { name: "Мультиатака", desc: russian };
    if (record.abilities[pair]) assert.deepEqual(record.abilities[pair], translated, "Preparation must not overwrite an edited translation");
    record.abilities[pair] = translated;
    registry[key] = record;
    entries.push({ slug: entry.slug, name: entry.name, document: entry.documentSlug, sourceTitle: entry.document, license: prior.documents[entry.documentSlug].license,
      registryKey: key, field: `printed.actions[${index}]`, ability: ability.name, english: ability.desc, russian, russianName: translated.name,
      sourceSha256: hash(ability.desc), russianSha256: hash(russian), russianNameSha256: hash(translated.name), sourceActor: frame[1],
      total: header ? { sourceNumber: header[1], count: number(header[1]) } : null, parts });
  }
}
db.close();
const counts = { fields: entries.length, creatures: new Set(entries.map(row => row.slug)).size, publications: new Set(entries.map(row => row.document)).size,
  explicitTotals: entries.filter(row => row.total).length, actionReferences: entries.reduce((sum, row) => sum + row.parts.filter(part => part.reference).length, 0) };
console.log(JSON.stringify({ counts, rejected }, null, 2));
if (process.argv.includes("--write")) {
  assert.ok(entries.length > 0);
  const review = { publicPackSha256: prior.publicPackSha256, scope: "Complete single-sentence Multiattack fields only. Named attacks resolve to the already translated full action of this same creature and publication. Unknown clauses, spell-use sequences, alternatives and unrecognized action references remain untranslated for separate review.",
    documents: Object.fromEntries([...new Set(entries.map(row => row.document))].map(key => [key, prior.documents[key]])), counts, rejected, entries };
  fs.writeFileSync(new URL("../src/lib/i18n/printed-abilities-ru.json", import.meta.url), `${JSON.stringify(registry, null, 2)}\n`);
  fs.writeFileSync(reviewUrl, `${JSON.stringify(review, null, 2)}\n`);
}
