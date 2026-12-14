import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { parseRulesBlocks, stripMarkdown } from "../../src/lib/help/rules-text.ts";
import { correctedMonsterData } from "../../src/lib/bestiary/pack-corrections.ts";
import { ruleQuantities } from "./localization-rule-quantities.mjs";

const hash = text => createHash("sha256").update(text).digest("hex");
const comparison = text => stripMarkdown(text).replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
const engineWords = (text, document) => correctedMonsterData({ document__slug: document, slug: "__russian_lair_expected_source_only__", actions: [{ name: "Lair option", desc: text }] }).actions[0].desc;

export function assertNativeLairOptions(review, catalog, lore) {
  assert.equal(review.publicPackSha256, "f5538c67290b5b63dba2ace3d3de4b9f7776446aa917228785cd471c541c756c");
  assert.deepEqual(review.counts, { cards: 72, creatures: 25, newTranslations: 0 });
  assert.equal(review.entries.length, 72);assert.equal(new Set(review.entries.map(row => row.slug)).size, 25);
  const expected = new Map();
  for (const row of review.entries) {
    const owner = catalog[row.registryKey];assert.ok(owner);
    assert.ok(owner.sourceSlug === row.slug || row.registryKey === row.slug || row.registryKey === `pack:${row.documentSlug}:${row.slug}`);
    const pointer = row.pointer;assert.ok(["ability", "description"].includes(pointer.source));
    const description = pointer.source === "description" ? lore[pointer.key] : undefined;
    if (description) { assert.equal(description.sourceName, owner.sourceName);assert.equal(description.documentSlug, row.documentSlug);assert.equal(description.slug, row.slug); }
    const english = pointer.source === "ability" ? pointer.key.slice(pointer.key.indexOf("\0") + 1) : description?.english;
    const russian = pointer.source === "ability" ? owner.abilities[pointer.key]?.desc : description?.russian;
    assert.ok(english && russian);assert.equal(hash(russian), row.parentRussianSha256);
    assert.ok(comparison(english).includes(comparison(row.english)) || comparison(engineWords(english, row.documentSlug)).includes(comparison(row.engineEnglish)), row.slug + ": same-owner full published source");
    assert.equal(row.engineEnglish, engineWords(row.english, row.documentSlug));
    assert.ok(comparison(row.line) === comparison(row.english) || comparison(row.line) === comparison(row.engineEnglish), row.slug + ": exact source or original engine save spelling");
    assert.ok(pointer.sourceFormat === undefined || pointer.sourceFormat === "flat-list-separators");
    if (pointer.sourceFormat) { assert.ok(russian.includes(" - "));assert.doesNotMatch(russian, /\n\s*[-*] /); }
    const body = pointer.sourceFormat ? russian.replaceAll(" - ", "\n- ") : russian;
    assert.equal(body.replace(/\s+/g, ""), russian.replace(/\s+/g, ""), "List formatting never changes a source word");
    const block = parseRulesBlocks(body)[pointer.block];assert.equal(block?.kind, "list");assert.equal(block.items[pointer.item], row.russian);
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.line), row.slug + ": exact numbers, dice and durations");
    assert.doesNotMatch(row.russian.replace(/\b\d*d\d+(?:\s*[+-]\s*\d+)?\b/gi, ""), /[A-Za-z]{2,}/);
    const options = expected.get(row.registryKey) ?? {};assert.ok(!Object.hasOwn(options, row.line));options[row.line] = pointer;expected.set(row.registryKey, options);
  }
  for (const [key, owner] of Object.entries(catalog)) assert.deepEqual(owner.lairOptions, expected.get(key), key + ": only reviewed native lair pointers");
  return review.counts;
}
