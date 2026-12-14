// Whole-book structural regression. Typography may differ; source sections,
// paragraphs, table cells, quantities and link targets must remain complete.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { pathToFileURL } from "node:url";
register("./lib/register-alias.mjs", import.meta.url);
const { parseRulesBlocks } = await import("../src/lib/help/rules-text.ts");
const { ruleQuantities } = await import("./lib/localization-rule-quantities.mjs");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const hash = text => createHash("sha256").update(text).digest("hex");
const logicalKind = block => block.kind === "paragraph" && /^\*\*[^*\n]+\*\*$/.test(block.text) ? "heading" : block.kind;
const cells = row => row.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(cell => cell.trim());

export function auditRussianRulebookIntegrity() {
  const source = read("src/lib/rulebook/srd-5.1.json");
  const translated = read("src/lib/rulebook/srd-5.1-ru.json");
  const approved = read("docs/localization/upgrades/v0.43.2/rulebook-source-exceptions.json").entries;
  assert.equal(source.pages.length, 933);
  assert.deepEqual(translated.pages.map(page => page.id), source.pages.map(page => page.id));
  const exceptionsSeen = new Set();
  let pages = 0, tables = 0, numericCells = 0, linkTargets = 0;
  for (const [index, page] of source.pages.entries()) {
    const ru = translated.pages[index];
    if (page.id === "legal-information") continue;
    pages++;
    const before = parseRulesBlocks(page.md), after = parseRulesBlocks(ru.md);
    assert.deepEqual(after.map(logicalKind), before.map(logicalKind), `${page.id}: every logical section and paragraph retained`);
    assert.deepEqual(ruleQuantities(ru.md), ruleQuantities(page.md), `${page.id}: all numbers, ranges and dice`);
    const anchors = text => [...text.matchAll(/\{#([^}]+)\}/g)].map(([, id]) => id);
    for (const anchor of anchors(page.md)) {
      assert.ok(anchors(ru.md).includes(anchor), `${page.id}: source link target ${anchor}`);
      linkTargets++;
    }
    const a = before.filter(block => block.kind === "table"), b = after.filter(block => block.kind === "table");
    assert.equal(b.length, a.length, `${page.id}: complete table set`);
    const exception = approved.find(row => row.page === page.id);
    if (exception) {
      assert.equal(hash(page.md), exception.sourceSha256);
      assert.equal(hash(ru.md), exception.russianSha256);
      exceptionsSeen.add(page.id);
    }
    for (const [tableIndex, table] of a.entries()) {
      tables++;
      const current = b[tableIndex];
      if (exception) continue; // Entire exact pair and every quantity are pinned above.
      assert.equal(current.rows.length, table.rows.length, `${page.id}: table ${tableIndex} row count`);
      for (const [rowIndex, line] of table.rows.entries()) {
        const x = cells(line), y = cells(current.rows[rowIndex]);
        assert.equal(y.length, x.length, `${page.id}: table ${tableIndex}, row ${rowIndex} columns`);
        for (const [column, value] of x.entries()) {
          if (value && !/^:?-+:?$/.test(value)) assert.ok(y[column], `${page.id}: no emptied cell ${rowIndex}/${column}`);
          if (/\d/.test(value) && /^[+\d\s/d,.-]+$/i.test(value)) {
            assert.deepEqual(ruleQuantities(y[column]), ruleQuantities(value), `${page.id}: numeric cell ${rowIndex}/${column}`);
            numericCells++;
          }
        }
      }
    }
  }
  assert.deepEqual([...exceptionsSeen].sort(), approved.map(row => row.page).sort(), "No untested table exception");
  return { sourcePages: source.pages.length, mechanicalPages: pages, tables, numericCells, sourceLinkTargets: linkTargets, exactSourceExtractionExceptions: [...exceptionsSeen], missingSections: 0, changedRuleQuantities: 0 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = auditRussianRulebookIntegrity();
  fs.writeFileSync(new URL("../docs/localization/upgrades/v0.43.2/rulebook-integrity.json", import.meta.url), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
}
