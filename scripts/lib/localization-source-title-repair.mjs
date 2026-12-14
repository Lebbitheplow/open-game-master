import assert from "node:assert/strict";
import { createHash } from "node:crypto";

// A source exporter split one heading across a name and a bracket-marked
// body prefix. This verifies that precise reconstruction; it never waives
// a full source hash, publication owner or translated title check.
export function assertPrintedTitleRepair(entry, row, registry) {
  const binding = entry.definitionBinding;
  assert.equal(binding?.kind, "printed-title-repair");
  assert.equal(binding.sourceTitle, row.ability);
  assert.equal(binding.registryKey, row.registryKey);
  assert.equal(createHash("sha256").update(row.english).digest("hex"), binding.sourceSha256);
  assert.equal(row.sourceStructureRepairs?.length, 1);
  const repair = row.sourceStructureRepairs[0];
  assert.deepEqual(entry.sourceTitleRepair, repair);
  assert.equal(repair.kind, "split-title-marker");
  assert.equal(repair.sourceTitle, row.ability);
  const marker = /^\[\+\]([^]*?)\[\/\+\]\s*/.exec(row.english);
  assert.ok(marker, "The exact source begins with the split heading marker");
  assert.equal(marker[0], repair.sourcePrefix);
  assert.equal(`${row.ability} ${marker[1]}`, entry.english);
  assert.equal(repair.combinedEnglishTitle, entry.english);
  assert.equal(repair.russianTitle, entry.russian);
  assert.equal(row.russianName, entry.russian);
  const owner = registry[row.registryKey];
  assert.equal(owner.sourceName, row.name);
  assert.equal(owner.sourceDocument, row.sourceTitle);
  assert.equal(owner.abilities[`${row.ability}\0${row.english}`].name, entry.russian);
  assert.equal(owner.abilities[`${row.ability}\0${row.english}`].desc, row.russian);
}
