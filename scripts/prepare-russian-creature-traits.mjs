// Offline preparation of complete, source-qualified published definitions.
// It never runs in the app and refuses any database except the pinned public
// pack. Unknown clauses stay untouched; --write is an explicit data operation.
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
assert.ok(fixture, "Supply the pinned public fixture explicitly; never use a campaign database");
assert.ok(process.env.CONTENT_DB_PATH, "Also point CONTENT_DB_PATH at that same public fixture");
assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
assert.equal(hash(fs.readFileSync(fixture)), prior.publicPackSha256);
const require = createRequire(import.meta.url);
const Database = require("better-sqlite3-multiple-ciphers");
const db = new Database(fixture, { readonly: true, fileMustExist: true });
const { getEntryDetail } = await import("../src/lib/content/index.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const reviewUrl = new URL("../docs/localization/upgrades/v0.44.1/additional-creature-traits-review.json", import.meta.url);
const previous = fs.existsSync(reviewUrl) ? JSON.parse(fs.readFileSync(reviewUrl, "utf8")) : { entries: [] };
const previouslyPrepared = new Set(previous.entries.map(row => `${row.document}\0${row.slug}\0${row.ability}\0${row.english}`));
const manual = [
  { slug: "coastline-reaper", ability: "Hold Breath", english: "While out of water can hold its breath for 30 min.", russian: "Вне воды существо может задерживать дыхание на 30 минут.", note: "The out-of-water condition is preserved; this is not water breathing." },
  { slug: "deep-one-hybrid-priest", ability: "Amphibious", english: "A deep one priest can breathe air or water with equal ease.", russian: "Существо может дышать воздухом и под водой с одинаковой лёгкостью.", note: "The published self-name omits Hybrid; the complete intrinsic trait remains air and water breathing." },
  { slug: "giant-water-scorpion", ability: "Hold Breath", english: "The scorpion can hold its breath for 1 hour. If it is within 15 feet of the water's surface, it can use its tail as a breathing tube and doesn't need to hold its breath.", russian: "Существо может задерживать дыхание на 1 час. Находясь в пределах 15 футов от поверхности воды, оно может использовать хвост как дыхательную трубку и не нуждается в задержке дыхания.", note: "Both complete sentences are retained, including the conditional tail breathing tube and its distance." },
  { slug: "siren-a5e", ability: "Amphibious", english: "The sirencan breathe and sing both in air and underwater.", russian: "Существо может дышать и петь как в воздухе, так и под водой.", note: "The source's missing space is a spelling defect. Singing is an additional capability and is not dropped or replaced with a spellcasting rule." },
];
const seen = new Set(), entries = [], unrecognized = [];
const identity = text => text.trim().toLowerCase().replace(/^(?:the|an?|it)\s+/, "");
const ownActor = (actor, name) => !actor || ["it", "the creature", "this creature"].includes(actor.toLowerCase()) ||
  identity(name) === identity(actor) || identity(name).endsWith(` ${identity(actor)}`) || identity(name).startsWith(`${identity(actor)} `) || identity(name).startsWith(`${identity(actor)},`);
const countForms = (n, one, few, many) => n % 100 >= 11 && n % 100 <= 14 ? many : n % 10 === 1 ? one : n % 10 >= 2 && n % 10 <= 4 ? few : many;
for (const raw of db.prepare("SELECT slug FROM monsters").all()) {
  const entry = getEntryDetail("monsters", raw.slug);
  if (!entry || seen.has(entry.slug) || !prior.documents[entry.documentSlug]) continue;
  seen.add(entry.slug);
  const block = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
  if (!block) continue;
  for (const [index, ability] of block.traits.entries()) {
    if (!["Amphibious", "Hold Breath"].includes(ability.name)) continue;
    const pair = `${ability.name}\0${ability.desc}`;
    const owners = Object.entries(registry).filter(([, record]) => record.sourceName === entry.name && record.sourceDocument === entry.document);
    assert.ok(owners.length <= 1, `${entry.slug}: a single publication record must own the binding`);
    if (owners.some(([, record]) => record.abilities[pair]) && !previouslyPrepared.has(`${entry.documentSlug}\0${entry.slug}\0${ability.name}\0${ability.desc}`)) continue;
    let russian, russianName, parameters;
    if (ability.name === "Amphibious") {
      const match = /^(?:(.+?) )?[Cc]an breathe (?:both )?air (and|or) water( with equal ease)?\.?$/.exec(ability.desc);
      if (match && ownActor(match[1], entry.name)) {
        russian = `Существо может дышать воздухом и под водой${match[3] ? " с одинаковой лёгкостью" : ""}.`;
        russianName = "Земноводный";
        parameters = { rule: "whole-amphibious", actor: match[1] ?? null, equalEase: Boolean(match[3]) };
      }
    } else {
      const match = /^(?:(.+?) )?[Cc]an hold (?:its )?breath for (up to )?(\d+) (minutes?|min\.?|hours?|hr\.?|days?)\.$/.exec(ability.desc);
      if (match && ownActor(match[1], entry.name)) {
        const n = Number(match[3]);
        const unit = match[4].startsWith("min") ? "minute" : match[4].startsWith("h") ? "hour" : "day";
        const forms = unit === "minute" ? ["минуту", "минуты", "минут"] : unit === "hour" ? ["час", "часа", "часов"] : ["день", "дня", "дней"];
        const genitive = unit === "minute" ? ["минуты", "минут"] : unit === "hour" ? ["часа", "часов"] : ["дня", "дней"];
        const upper = Boolean(match[2]);
        const duration = upper ? `на срок до ${n} ${n % 10 === 1 && n % 100 !== 11 ? genitive[0] : genitive[1]}` : `на ${n} ${countForms(n, ...forms)}`;
        russian = `Существо может задерживать дыхание ${duration}.`;
        russianName = "Задержка дыхания";
        parameters = { rule: "whole-hold-breath", actor: match[1] ?? null, count: n, unit, upperBoundExplicit: upper };
      }
    }
    if (!russian) {
      const exact = manual.find(row => row.slug === entry.slug && row.ability === ability.name && row.english === ability.desc);
      if (exact) {
        russian = exact.russian;
        russianName = ability.name === "Amphibious" ? "Земноводный" : "Задержка дыхания";
        parameters = { rule: "manual-complete-source", note: exact.note };
      }
    }
    if (!russian) { unrecognized.push({ slug: entry.slug, name: entry.name, ability: ability.name, english: ability.desc }); continue; }
    assert.deepEqual(ruleQuantities(russian), ruleQuantities(ability.desc), entry.slug);
    assert.deepEqual(russian.match(/\d+/g), ability.desc.match(/\d+/g), entry.slug);
    const key = owners[0]?.[0] ?? `pack:${entry.documentSlug}:${entry.slug}`;
    registry[key] ??= { sourceName: entry.name, sourceDocument: entry.document, abilities: {}, legendary: {} };
    if (registry[key].abilities[pair]) assert.deepEqual(registry[key].abilities[pair], { name: russianName, desc: russian }, "An edited translation must not be overwritten by preparation");
    registry[key].abilities[pair] = { name: russianName, desc: russian };
    const document = prior.documents[entry.documentSlug];
    entries.push({ slug: entry.slug, name: entry.name, document: entry.documentSlug, sourceTitle: entry.document, license: document.license,
      field: `printed.traits[${index}]`, ability: ability.name, english: ability.desc, russian, russianName,
      sourceSha256: hash(ability.desc), russianSha256: hash(russian), russianNameSha256: hash(russianName), registryKey: key, parameters });
  }
}
db.close();
const counts = { fields: entries.length, creatures: new Set(entries.map(row => row.slug)).size, publications: new Set(entries.map(row => row.document)).size,
  amphibious: entries.filter(row => row.ability === "Amphibious").length, holdBreath: entries.filter(row => row.ability === "Hold Breath").length };
console.log(JSON.stringify({ counts, unrecognized }, null, 2));
if (process.argv.includes("--write")) {
  assert.ok(entries.length > 0);
  const review = { publicPackSha256: prior.publicPackSha256, scope: "Complete intrinsic breathing traits in named published definitions only. Two finite full-sentence rules are prepared offline; the app receives literal name/source/whole-English bindings and never translates arbitrary prose with these rules.",
    documents: Object.fromEntries([...new Set(entries.map(row => row.document))].map(key => [key, prior.documents[key]])), counts, entries, unrecognized };
  fs.writeFileSync(new URL("../src/lib/i18n/printed-abilities-ru.json", import.meta.url), `${JSON.stringify(registry, null, 2)}\n`);
  fs.writeFileSync(reviewUrl, `${JSON.stringify(review, null, 2)}\n`);
}
