#!/usr/bin/env node
// Slims the content pack readings (src/lib/content/reading-<code>/*.json):
// a translator writes each pinned source as its English, then runs this, and
// the English becomes its print (src/lib/content/source-print.ts). The pack
// already ships that English; a reading need not ship it again.
//
//   fields[].english  -> fields[].source
//   witness           -> witnessPrints
//   printed.english   -> printed.sources (each ability as print + engine)
//
// formFields and traits keep their English: the Workshop compares a draft's
// own words against them in the browser. Safe to run again; a converted
// record is left as it is. One record a line, so a change reads as one line.
//
//   node scripts/reading-prints.mjs            convert every reading folder
//   node scripts/reading-prints.mjs --check    fail when any English is left
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { abilityPrint, sourcePrint } from "../src/lib/content/source-print.ts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/lib/content");
const check = process.argv.includes("--check");
const SECTIONS = ["traits", "actions", "bonus", "reactions", "legendary"];

function convert(record) {
  const out = { ...record };
  if (Array.isArray(record.fields)) {
    out.fields = record.fields.map((field) =>
      "english" in field ? { path: field.path, source: sourcePrint(field.english), translated: field.translated } : field);
  }
  if (record.witness) {
    out.witnessPrints = Object.fromEntries(Object.entries(record.witness).map(([key, value]) => [key, sourcePrint(value)]));
    delete out.witness;
  }
  if (record.printed?.english) {
    const { english, translated } = record.printed;
    const sources = {};
    for (const key of SECTIONS) {
      if (english[key]) sources[key] = english[key].map((ability) => ({ print: abilityPrint(ability), engine: ability.engine }));
    }
    if (english.legendaryDesc !== undefined) sources.legendaryDesc = sourcePrint(english.legendaryDesc);
    if (english.source) sources.source = english.source;
    out.printed = { sources, translated };
  }
  return out;
}

const leftover = (record) => (record.fields ?? []).some((field) => "english" in field) || "witness" in record || Boolean(record.printed?.english);

let stale = 0;
for (const folder of readdirSync(root).filter((name) => /^reading-[a-z]{2,3}$/.test(name))) {
  for (const name of readdirSync(path.join(root, folder)).filter((file) => file.endsWith(".json")).sort()) {
    const file = path.join(root, folder, name);
    const table = JSON.parse(readFileSync(file, "utf8"));
    if (check) {
      const left = Object.keys(table).filter((key) => leftover(table[key]));
      if (left.length) console.error(`${folder}/${name}: ${left.length} records still carry English, e.g. ${left[0]}`);
      stale += left.length;
      continue;
    }
    const lines = Object.entries(table).map(([key, record]) => `${JSON.stringify(key)}:${JSON.stringify(convert(record))}`);
    writeFileSync(file, `{\n${lines.join(",\n")}\n}\n`);
    console.log(`${folder}/${name}: ${lines.length} records`);
  }
}
if (stale) {
  console.error("Run node scripts/reading-prints.mjs to turn that English into prints.");
  process.exit(1);
}
