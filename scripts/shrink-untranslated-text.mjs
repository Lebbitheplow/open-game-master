// Strikes off scripts/untranslated-text.json every text that is translated or
// gone, and files the ones that moved under their new module:
//   node scripts/shrink-untranslated-text.mjs
// It never adds a text: a new one goes through t() or requestT() instead
// (docs/translation.md, "When you write new English").
import fs from "node:fs";
import { baselinePath, compareWithBaseline, readBaseline, scanSource, shrink } from "./lib/untranslated-text.mjs";

const baseline = readBaseline();
const difference = compareWithBaseline(scanSource(), baseline.texts);
const { added, gone, moved } = difference;
if (gone.length || moved.length) {
  fs.writeFileSync(baselinePath, `${JSON.stringify({ ...baseline, texts: shrink(baseline.texts, difference) }, null, 2)}\n`);
}
console.log(`${gone.length} struck off, ${moved.length} moved to another file.`);
if (added.length) {
  console.error(`${added.length} not listed and not added; put each through t() or requestT():`);
  for (const { file, line, text } of added) console.error(`  src/${file}:${line}: ${JSON.stringify(text)}`);
  process.exit(1);
}
