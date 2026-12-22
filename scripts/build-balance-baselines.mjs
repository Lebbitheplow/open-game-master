#!/usr/bin/env node
// Writes src/lib/workshop/balance-baselines.json: what the workshop's balance
// advisor compares a homebrew spell, item or feat with
// (src/lib/workshop/balance-spell-logic.ts, balance-item-logic.ts,
// balance-feat-logic.ts). Built once from the content pack and shipped, so
// the editor reads it on every keystroke without asking the server, and a
// server with no pack advises the same.
//
// - spells: SRD 5.1's own (the pack's wotc-srd rows), with the mechanics
//   block the engine casts each by, as "Copy one that exists" hands them over;
// - magic items: every 5e book in the pack (Level Up's are another ruleset),
//   with what the engine runs each by (catalog-mechanics.ts itemMechanicsOf);
// - feats: the same books' feats, SRD 5.1's Grappler among them.
//
//   CONTENT_DB_PATH=<pack> node scripts/build-balance-baselines.mjs          write the file
//   CONTENT_DB_PATH=<pack> node scripts/build-balance-baselines.mjs --check  exit 1 when it is stale
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "src", "lib", "workshop", "balance-baselines.json");
process.env.CONTENT_DB_PATH ??= path.join(root, "data", "content", "open5e.sqlite");
register("./lib/register-alias.mjs", import.meta.url);

const SOURCE = "the content pack";

export async function balanceBaselines(dbPath = process.env.CONTENT_DB_PATH) {
  const { DatabaseSync } = await import("node:sqlite");
  const { LEVEL_UP_DOCUMENTS } = await import("../src/lib/content/needs-logic.ts");
  const { spellMechFor, parseSpellMech } = await import("../src/lib/srd/spell-mechanics.ts");
  const { itemMechanicsOf } = await import("../src/lib/workshop/catalog-mechanics.ts");
  const { packFeatText } = await import("../src/lib/srd/feat-text.ts");
  const { buildSpellBaselines } = await import("../src/lib/workshop/balance-spell-logic.ts");
  const { buildItemBaselines } = await import("../src/lib/workshop/balance-item-logic.ts");
  const { buildFeatBaselines } = await import("../src/lib/workshop/balance-feat-logic.ts");
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const fifthEdition = (row) => !LEVEL_UP_DOCUMENTS.has(row.document_slug);
  const byName = (a, b) => a.name.localeCompare(b.name) || a.document_slug.localeCompare(b.document_slug);

  const spells = db
    .prepare("SELECT name, level, concentration, document_slug, data_json FROM spells WHERE document_slug = 'wotc-srd'")
    .all()
    .sort(byName)
    .map((row) => {
      const data = JSON.parse(row.data_json);
      const mech = spellMechFor([row.name]) ?? parseSpellMech({ desc: data.desc ?? "", higherLevel: data.higher_level ?? "", duration: data.duration ?? "" });
      return {
        level: row.level,
        desc: String(data.desc ?? ""),
        higher_level: String(data.higher_level ?? ""),
        range: String(data.range ?? ""),
        duration: String(data.duration ?? ""),
        concentration: row.concentration === 1,
        runsAs: row.name,
        ...(mech ? { mech } : {}),
      };
    });

  const items = db
    .prepare("SELECT name, kind, rarity, document_slug, data_json FROM items WHERE kind = 'magic_item'")
    .all()
    .filter(fifthEdition)
    .sort(byName)
    .map((row) => {
      const data = JSON.parse(row.data_json);
      const mechanics = itemMechanicsOf({ name: row.name, source: row.document_slug, kind: row.kind, data }) ?? {};
      return { name: row.name, data: { desc: String(data.desc ?? ""), rarity: row.rarity, ...mechanics } };
    });

  const feats = db
    .prepare("SELECT name, document_slug, data_json FROM feats")
    .all()
    .filter(fifthEdition)
    .sort(byName)
    .map((row) => {
      const text = packFeatText(JSON.parse(row.data_json));
      return { name: row.name, srd: row.document_slug === "wotc-srd", data: { desc: text.desc, prerequisite: text.prerequisite } };
    });

  return {
    spells: buildSpellBaselines(spells, SOURCE),
    items: buildItemBaselines(items, SOURCE),
    feats: buildFeatBaselines(feats, SOURCE),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!fs.existsSync(process.env.CONTENT_DB_PATH)) {
    console.error(`No content pack at ${process.env.CONTENT_DB_PATH}: set CONTENT_DB_PATH.`);
    process.exit(1);
  }
  const text = `${JSON.stringify(await balanceBaselines(), null, 1)}\n`;
  if (process.argv.includes("--check")) {
    const current = fs.existsSync(out) ? fs.readFileSync(out, "utf8") : "";
    if (current !== text) {
      console.error("src/lib/workshop/balance-baselines.json is stale: run node scripts/build-balance-baselines.mjs");
      process.exit(1);
    }
    console.log("balance baselines are current.");
  } else {
    fs.writeFileSync(out, text);
    console.log(`wrote ${path.relative(root, out)} (${text.length} bytes)`);
  }
}
