import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { queryContentRows } from "./lib/read-content-fixture.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { contentName, subclassName } = await import("../src/lib/content/names.ts");
for (const [slug, name, russian] of [["mi-go", "Mi-Go", "Ми-го"], ["mi-go-tob1-2023", "Mi-Go", "Ми-го"], ["púca", "Púca", "Пука"]]) {
  assert.equal(contentName("monsters", { slug, name, source: "open5e" }, "ru"), russian);
  assert.equal(contentName("monsters", { slug, name, source: "homebrew" }, "ru"), name);
  assert.equal(contentName("monsters", { slug, name, source: "open5e" }, "en"), name);
}
const counts = {};
if (process.env.OGM_UPGRADE_PUBLIC_FIXTURE) {
  const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(createHash("sha256").update(fs.readFileSync(fixture)).digest("hex"), "f5538c67290b5b63dba2ace3d3de4b9f7776446aa917228785cd471c541c756c", "Only the exact reviewed public release pack is accepted");
  const { getEntryDetail } = await import("../src/lib/content/index.ts");
  const tables = { classes: "classes", archetypes: "subclasses", races: "species", feats: "feats", backgrounds: "backgrounds", items: "items", spells: "spells", monsters: "monsters" };
  for (const [kind, table] of Object.entries(tables)) {
    const raw = queryContentRows(`SELECT slug${kind === "archetypes" ? ",class_slug" : ""} FROM ${kind}`);
    const parents = new Map(raw.map(row => [row.slug, row.class_slug]));
    const seen = new Set();
    for (const row of raw) {
      const entry = getEntryDetail(kind, row.slug);
      if (!entry || seen.has(entry.slug)) continue;
      seen.add(entry.slug);
      const snapshot = JSON.stringify(entry);
      const parent = parents.get(entry.slug);
      if (kind === "archetypes") assert.ok(parent, `${entry.slug}: the actual source row supplies its parent class`);
      const russian = kind === "archetypes" ? subclassName(parent, entry.name, "ru") : contentName(table, entry, "ru");
      assert.match(russian, /[А-Яа-яЁё]/, `${kind}/${entry.slug}: every complete published name needs a Russian label, including short/accented names`);
      assert.notEqual(russian, entry.name);
      assert.equal(kind === "archetypes" ? subclassName(parent, entry.name, "en") : contentName(table, entry, "en"), entry.name);
      assert.equal(contentName(table, { ...entry, source: "homebrew" }, "ru"), entry.name, "A user-owned namesake keeps its own name");
      assert.equal(JSON.stringify(entry), snapshot);
    }
    counts[kind] = seen.size;
  }
  assert.deepEqual(counts, { classes: 14, archetypes: 219, races: 95, feats: 146, backgrounds: 52, items: 1692, spells: 1482, monsters: 2907 });
}
console.log(`Complete published-name audit: short/accented regressions passed; pinned actual definitions checked: ${Object.values(counts).reduce((sum, count) => sum + count, 0)}; ${JSON.stringify(counts)}. Canonical and homebrew names preserved.`);
