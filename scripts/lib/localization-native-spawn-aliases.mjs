import assert from "node:assert/strict";

export function assertNativeSpawnAliases(review, catalog) {
  assert.equal(review.publicPackSha256, "f5538c67290b5b63dba2ace3d3de4b9f7776446aa917228785cd471c541c756c");
  assert.deepEqual(review.counts, { publicRefs: 3207, resolved: 2847, unresolved: 360, storedSlugDifferentFromServed: 300, missingDisplayOwner: 300, provableAliases: 300 });
  assert.equal(review.rows.length, 300);assert.deepEqual(review.unknown, []);assert.deepEqual(review.conflicts, []);
  const expected = new Map(), aliases = new Set();
  for (const row of review.rows) {
    const owner = catalog[row.registryKey];assert.ok(owner);
    assert.equal(owner.sourceName, row.sourceName);assert.equal(owner.sourceDocument, row.sourceDocument);
    assert.equal(row.resolvedBaseName, row.sourceName);
    assert.notEqual(row.alias, row.canonicalEntrySlug);assert.ok(row.inputRefs.includes(row.alias));
    assert.doesNotMatch(row.alias, /^(?:homebrew:|custom$)/);assert.match(row.canonicalStatsSha256, /^[a-f0-9]{64}$/);
    assert.ok(!aliases.has(row.alias));aliases.add(row.alias);
    for (const [key, other] of Object.entries(catalog)) {
      assert.notEqual(key, row.alias);assert.notEqual(other.sourceSlug, row.alias);
      assert.ok(!key.startsWith("pack:") || key.slice(key.indexOf(":", 5) + 1) !== row.alias);
    }
    expected.set(row.registryKey, [...(expected.get(row.registryKey) ?? []), row.alias]);
  }
  for (const [key, owner] of Object.entries(catalog)) assert.deepEqual(owner.sourceAliases, expected.get(key), key + ": only exact reviewed real-resolver aliases");
  return aliases.size;
}
