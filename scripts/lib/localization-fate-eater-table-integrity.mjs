import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { assertPublishedSourceFormatting } from './localization-source-formatting.mjs';
const hash = text => createHash('sha256').update(text).digest('hex');

export function assertFateEaterTableIntegrity(review, registry) {
  assert.equal(review.publicPackSha256, 'f5538c67290b5b63dba2ace3d3de4b9f7776446aa917228785cd471c541c756c');
  assert.deepEqual(review.counts, { fields: 2, creatures: 2, publications: 2, titles: 2, tableRows: 12, recoveredTableRows: 6 });
  assert.equal(review.entries.length, 2);
  const expected = [
    ['fate-eater', 'tob', 182, '8fe76a6e8d0bbaadec9554a506deeeaa8068a7d2ee14b547e92cddae867e860b'],
    ['fateeater-tob1-2023', 'tob-2023', 130, '5b70832f3605ebc1fd5f1103cbc26fa3a5ed4900afa2950817f51d90af6f8246'],
  ];
  for (const [index, [slug, document, hp, englishHash]] of expected.entries()) {
    const row = review.entries[index], witness = review.sourceWitnesses[index], block = review.canonicalBlocks[slug];
    assert.equal(row.slug, slug); assert.equal(row.document, document); assert.equal(row.name, 'Fate Eater');
    assert.equal(row.registryKey, `pack:${document}:${slug}`);
    assert.equal(hash(row.english), englishHash); assert.equal(row.sourceSha256, englishHash);
    assert.equal(hash(row.russian), row.russianSha256); assert.equal(hash(row.russianName), row.russianNameSha256);
    assertPublishedSourceFormatting(row);
    assert.equal(witness.slug, slug); assert.equal(witness.publication, row.sourceTitle);
    assert.equal(hash(JSON.stringify(block)), witness.canonicalBlockSha256);
    assert.equal(hash(witness.availableCanonicalText), witness.canonicalTextSha256);
    assert.equal(row.english, witness.availableCanonicalText + (witness.verifiedMissingTail ?? ''));
    assert.deepEqual(witness.identity, { armor_class: 16, hit_points: hp, strength: 18, dexterity: 12, constitution: 14, intelligence: 18, wisdom: 16, charisma: 9, cr: 6 });
    const position = index === 0 ? 1 : 2;
    assert.equal(row.canonicalField, `printed.actions[${position}]`);
    assert.equal(block.actions[position].name, row.ability);
    assert.equal(block.actions[position].desc, witness.availableCanonicalText);
    assert.equal(block.actions[position].engine, row.sourceEngine);
  }
  const newer = review.entries[1], witness = review.sourceWitnesses[1], block = review.canonicalBlocks[newer.slug];
  assert.equal(witness.url, 'https://5esrd.old.opengamingnetwork.com/database/creature/fate-eater-3pp/');
  assert.equal(hash(witness.verifiedMissingTail), '9f1f4e85ac9b01cb2e2314315b8894222681a23d8186115c0a702b6e37380974');
  const requires = ['traits', 'actions', 'bonus', 'reactions', 'legendary'].flatMap(section => (block[section] ?? []).filter((_, index) => section !== 'actions' || index !== 2).map(fragment => ({ section, fragment })));
  assert.equal(requires.length, 3);
  const repair = { id: 'fate-eater-2023-complete-alter-fate-table', sourceName: newer.name, sourceDocument: newer.sourceTitle, section: 'actions', mode: 'replace', fragments: [block.actions[2]], requires, translation: { name: newer.russianName, desc: newer.russian } };
  assert.deepEqual(review.repairs, [repair]);
  assert.deepEqual(registry.filter(row => row.id === repair.id), [repair]);
  assert.equal(review.engineCompatibility.status, 'display-only-no-canonical-command-or-numeric-changes');
}
