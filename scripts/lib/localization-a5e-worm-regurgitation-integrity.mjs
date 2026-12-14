import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ruleQuantities } from './localization-rule-quantities.mjs';
import { assertPublishedSourceFormatting } from './localization-source-formatting.mjs';
const hash = value => createHash('sha256').update(value).digest('hex');

export function assertA5eWormRegurgitationIntegrity(review, repairs, registry) {
  assert.deepEqual(review.counts, { fields: 2, creatures: 2, publications: 1, titles: 1, sourceRepairs: 2, restoredParagraphs: 4 });
  assert.equal(review.entries.length, 2); assert.equal(review.owners.length, 2); assert.equal(review.repairs.length, 2);
  const witness = review.sourceWitness;
  assert.equal(hash(witness.missingEnglish), '648ba5b9583aef884b32b6d0148c0bde518195363fd6fca88b5cda28c69de35e');
  assert.equal(witness.missingEnglishSha256, hash(witness.missingEnglish));
  assert.equal(hash(witness.missingRussian), 'b1aa1fede70fb0dd9658675a88282c511d0b75ae5c19fdae4e4631ebab077387');
  assert.equal(witness.missingRussianSha256, hash(witness.missingRussian));
  assert.equal(witness.englishRecoveryKind, 'independent-mechanical-reconstruction');
  assert.equal(witness.completeSourceEdition, 'Level Up: Monstrous Menagerie (2021), source-specific A5E extension');
  assert.equal(witness.mechanicalFacts.length, 2);
  assert.ok(witness.redistributionScope.includes('no copied third-party Russian prose'));
  const expectedOwners = [
    ['ice-worm-a5e', 'Ice Worm', 2496, 'a5e-ice-worm-bite-complete-ending', 'https://www.a5e.tools/node/1767', '142057f4cba6feee45cd79b11b5342c9699654037ce6942bd7197f081f6be630'],
    ['sand-worm-a5e', 'Sand Worm', 3893, 'a5e-sand-worm-bite-complete-ending', 'https://a5e.tools/node/1768', '5bee5bfc4f7952414d1dc7dd7053dc96f4de2920c785d1ae91271aa425a5f3f0'],
  ];
  assert.deepEqual(review.entries.map(row => row.slug), expectedOwners.map(row => row[0]));
  assert.deepEqual(review.owners.map(row => row.slug), expectedOwners.map(row => row[0]));
  assert.equal(review.existingDependencies.length, 10);
  for (const [slug, name, sourceIndex, id, url, blockHash] of expectedOwners) {
    const row = review.entries.find(value => value.slug === slug), owner = review.owners.find(value => value.slug === slug);
    const block = owner.canonicalBlock, fragment = block.actions[1], record = registry[row.registryKey];
    assert.equal(hash(JSON.stringify(block)), blockHash); assert.equal(owner.canonicalBlockSha256, blockHash);
    assert.deepEqual(owner.identity, { armor_class: 18, hit_points: 247, strength: 28, dexterity: 8, constitution: 22, intelligence: 2, wisdom: 10, charisma: 4, cr: 15 });
    assert.equal(owner.url, url); assert.equal(row.name, name); assert.equal(row.sourceIndex, sourceIndex);
    assert.equal(row.document, 'menagerie'); assert.equal(row.sourceTitle, 'Level Up Advanced 5e Monstrous Menagerie');
    assert.equal(row.registryKey, `pack:menagerie:${slug}`); assert.equal(owner.registryKey, row.registryKey);
    assert.equal(row.field, 'printed.actions[1]'); assert.equal(row.ability, 'Bite'); assert.equal(row.sourceEngine, 'runs');
    assert.equal(row.russianName, 'Укус'); assert.equal(fragment.name, 'Bite'); assert.equal(fragment.engine, row.sourceEngine);
    assert.equal(owner.oldPrefixBinding.english, fragment.desc); assert.equal(owner.oldPrefixBinding.russianName, 'Укус');
    assert.equal(hash(owner.oldPrefixBinding.russian), 'bb1bec5269b11e3a03c30c8a740bb9c7ef3d68d34ab147c12f1650f982e94276');
    assert.equal(owner.oldPrefixBinding.russianSha256, hash(owner.oldPrefixBinding.russian));
    assert.deepEqual(record.abilities['Bite\0' + fragment.desc], { name: owner.oldPrefixBinding.russianName, desc: owner.oldPrefixBinding.russian });
    assert.equal(row.english, fragment.desc + '\n\n' + witness.missingEnglish);
    assert.equal(row.russian, owner.oldPrefixBinding.russian + '\n\n' + witness.missingRussian);
    for (const field of ['english', 'russian', 'russianName']) assert.equal(hash(row[field]), row[field === 'english' ? 'sourceSha256' : field + 'Sha256']);
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english)); assertPublishedSourceFormatting(row);
    assert.equal(row.russian.split('\n\n').length, 2);
    for (const text of ['25 (3d10 + 9)', 'Ловкости Сл 19', '24 (7d6) урона кислотой', 'за один ход', '35 или больше урона либо червь погибнет', 'всех проглоченных существ']) assert.ok(row.russian.includes(text), text);
    assert.doesNotMatch(witness.missingRussian, /спасброс|проверк|ничком|футов|перемещения/);
    assert.deepEqual(record.abilities['Bite\0' + row.english], { name: row.russianName, desc: row.russian });
    const requires = ['traits', 'actions', 'bonus', 'reactions', 'legendary'].flatMap(section => (block[section] ?? []).filter(value => value !== fragment).map(fragment => ({ section, fragment })));
    assert.equal(requires.length, 5);
    const dependencies = review.existingDependencies.filter(value => value.registryKey === row.registryKey); assert.equal(dependencies.length, 5);
    for (const { fragment } of requires) {
      const words = record.abilities[fragment.name + '\0' + fragment.desc]; assert.ok(words, `${slug}/${fragment.name}`);
      assert.ok(dependencies.some(value => value.sourceTitle === fragment.name && value.english === fragment.desc && value.russianName === words.name && value.russian === words.desc));
    }
    const expected = { id, sourceName: row.name, sourceDocument: row.sourceTitle, section: 'actions', mode: 'replace', fragments: [fragment], requires, translation: { name: row.russianName, desc: row.russian } };
    assert.deepEqual(review.repairs.filter(value => value.id === id), [expected]);
    assert.deepEqual(repairs.filter(value => value.id === id), [expected]);
  }
  assert.deepEqual(review.excludedAlias, { requestedSlug: 'purple-worm-a5e', resolvedSlug: 'purple-worm', sourceDocument: '5e Core Rules', documentSlug: 'wotc-srd', canonicalBlockSha256: 'b60452b5a176eaff3d0157bb393452b100705e5a2508c7144915816b81eb413e' });
}
