// These examples need no installed pack. Check the public registry and the
// same fields that the reference page and Workshop read, not just the JSON.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
register("./lib/register-routes.mjs", import.meta.url);
const { publicationCatalog } = await import("../src/lib/content/publication-catalogs.ts");
const { hasPublicationKind } = await import("../src/lib/content/publication-locales.ts");
const { contentReadingData, readingField } = await import("../src/lib/content/published-reading-logic.ts");

assert.equal(publicationCatalog("en"), undefined);
assert.equal(publicationCatalog("constructor"), undefined);
assert.ok(hasPublicationKind("ru", "monsters"));
const zh = publicationCatalog("zh");
// The production loaders keep whole-book JSON out of TypeScript's type graph.
// Check each table's shape here and reach a real record through each loader.
for (const kind of ["conditions", "spells", "items", "monsters", "classes", "archetypes", "races", "backgrounds", "feats"]) {
  assert.ok(hasPublicationKind("zh", kind));
  const file = new URL(`../src/lib/content/reading-zh/${kind}.json`, import.meta.url);
  const table = JSON.parse(readFileSync(file, "utf8"));
  for (const [key, record] of Object.entries(table)) {
    assert.ok(Array.isArray(record.fields) && record.fields.every(field =>
      Array.isArray(field.path) && field.path.length && field.path.every(part => typeof part === "string") &&
      typeof field.source === "string" && typeof field.translated === "string"
    ), `${kind} ${key}`);
  }
  const [key, record] = Object.entries(table).find(([, row]) => !row.witnessPrints);
  const [documentSlug, slug] = key.split(":");
  const sample = { source: "open5e", documentSlug, slug, name: record.name, data: {} };
  assert.ok((await zh.entry(kind, sample)).reading, `Missing loader for ${kind}`);
}
assert.equal(hasPublicationKind("zh", "hazards"), false);
assert.equal(hasPublicationKind("en", "spells"), false);
const row = {
  name: "Fire Bolt", documentSlug: "wotc-srd", slug: "fire-bolt", source: "open5e",
  data: {
    desc: "You hurl a mote of fire at a creature or object within range. Make a ranged spell attack against the target. On a hit, the target takes 1d10 fire damage. A flammable object hit by this spell ignites if it isn't being worn or carried.",
    higher_level: "This spell's damage increases by 1d10 when you reach 5th level (2d10), 11th level (3d10), and 17th level (4d10).",
    level_int: 0, requires_verbal_components: true,
  },
};
const snapshot = structuredClone(row);
const detail = await zh.entry("spells", row);
const view = contentReadingData(detail);
assert.match(view.desc, /1d10 点火焰伤害/);
assert.match(view.higher_level, /17 级.*4d10/);
assert.equal(view.level_int, 0);
assert.equal(view.requires_verbal_components, true);
assert.equal(readingField(detail.reading, "desc", row.data.desc), view.desc);
assert.equal(readingField(detail.reading, "desc", "A player edit."), "A player edit.");
for (const mechanical of [false, true]) {
  const [entry] = await zh.entries("spells", [row], true, mechanical);
  assert.equal(entry.data, row.data);
  assert.deepEqual(contentReadingData(entry), view);
}
for (const change of [{ source: "homebrew" }, { name: "My spell" }, { documentSlug: "different" }, { slug: "other" }]) {
  const other = { ...row, ...change };
  assert.equal(await zh.entry("spells", other), other);
}
const newer = { ...row, data: { ...row.data, desc: row.data.desc.replace("1d10", "2d10") } };
const changedView = contentReadingData(await zh.entry("spells", newer));
assert.equal(changedView.desc, newer.data.desc);
assert.equal(changedView.higher_level, view.higher_level);
assert.equal((await zh.entry("monsters", row)), row);
assert.deepEqual(row, snapshot);

const condition = { source: "open5e", name: "Incapacitated", documentSlug: "wotc-srd", slug: "incapacitated",
  data: { desc: "* An incapacitated creature can't take actions or reactions." } };
const [listed] = await zh.entries("conditions", [condition]);
assert.match(contentReadingData(listed).desc, /失能.*动作或反应/);
assert.equal(listed.data, condition.data);
assert.equal((await publicationCatalog("ru").entry("conditions", condition)), condition);
const ring = { source: "open5e", name: "Ring of Swimming", documentSlug: "wotc-srd", slug: "ring-of-swimming",
  data: { desc: "You have a swimming speed of 40 feet while wearing this ring." } };
const [worn] = await zh.entries("items", [ring], false, true);
assert.equal(worn.data, ring.data);
assert.match(contentReadingData(worn).desc, /40 英尺的游泳速度/);
const altered = { ...ring, data: { desc: ring.data.desc.replace("40", "60") } };
assert.equal(contentReadingData(await zh.entry("items", altered)).desc, altered.data.desc);
const creature = {
  source: "open5e", documentSlug: "wotc-srd", slug: "aboleth", name: "Aboleth",
  data: { special_abilities: [{ name: "Amphibious", desc: "The aboleth can breathe air and water." }] },
};
const original = structuredClone(creature);
const details = await zh.entry("monsters", creature);
const [short] = await zh.entries("monsters", [creature]);
for (const result of [details, short]) {
  assert.equal(result.data, creature.data);
  const shown = contentReadingData(result).special_abilities[0];
  assert.match(shown.name, /两栖/);
  assert.match(shown.desc, /呼吸/);
}
assert.deepEqual(creature, original);
const changed = structuredClone(creature);
changed.data.special_abilities[0].desc = "Modified by a player.";
assert.equal(contentReadingData(await zh.entry("monsters", changed)).special_abilities[0].desc, changed.data.special_abilities[0].desc);
const homemade = { ...creature, source: "homebrew" };
assert.equal(await zh.entry("monsters", homemade), homemade);
console.log("Chinese readings keep mechanics, edited fields, other sources and other locales intact.");
