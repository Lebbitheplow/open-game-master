import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ruleQuantities } from './localization-rule-quantities.mjs';
import { assertPublishedSourceFormatting } from './localization-source-formatting.mjs';
const hash = value => createHash('sha256').update(value).digest('hex');
export function assertQorgethBiteIntegrity(review, repairs, registry) {
  assert.deepEqual(review.counts, { fields: 1, creatures: 1, publications: 1, titles: 1, sourceRepairs: 1, restoredParagraphs: 2 });
  assert.equal(review.entries.length, 1);
  const row = review.entries[0], block = review.canonicalBlock, witness = review.sourceWitness, fragment = block.actions[1];
  assert.equal(hash(JSON.stringify(block)), 'cf18f418d3e8bd790ae8d8a04bb4163d07f51c2bea75b5abd6b3b7d773121620');
  assert.equal(review.canonicalBlockSha256, hash(JSON.stringify(block)));
  assert.equal(row.sourceIndex, 3665); assert.equal(row.slug, 'qorgeth-tob1-2023'); assert.equal(row.name, 'Qorgeth'); assert.equal(row.document, 'tob-2023'); assert.equal(row.sourceTitle, 'Tome of Beasts 2023'); assert.equal(row.registryKey, 'pack:tob-2023:qorgeth-tob1-2023'); assert.equal(row.field, 'printed.actions[1]'); assert.equal(row.ability, 'Bite'); assert.equal(row.russianName, 'Укус'); assert.equal(row.sourceEngine, 'runs');
  assert.equal(fragment.name, 'Bite'); assert.equal(fragment.engine, row.sourceEngine);
  assert.equal(witness.url, 'https://www.5esrd.com/database/npc/demon-lord-qorgeth/');
  assert.equal(witness.corroboratingUrl, 'https://www.dndbeyond.com/posts/1702-the-writhing-decay-of-demon-lord-qorgeth-from-tome');
  assert.equal(witness.completeSourceEdition, 'Tome of Beasts 1 (2023)');
  assert.deepEqual(witness.identity, { armor_class: 21, hit_points: 370, strength: 29, dexterity: 6, constitution: 26, intelligence: 9, wisdom: 22, charisma: 18, cr: 23 });
  assert.equal(hash(witness.missingEnglish), '26e6ea3547798405cb58e5e1f19d8550c01bc6ef6cbaf50e89c3c0dd1c50c601');
  assert.equal(witness.missingEnglishSha256, hash(witness.missingEnglish));
  assert.equal(witness.englishRecoveryKind, 'independent-mechanical-reconstruction'); assert.equal(witness.mechanicalFacts.length, 3);
  assert.ok(witness.redistributionScope.includes('no copied third-party Russian prose'));
  assert.equal(row.english, fragment.desc + '\n\n' + witness.missingEnglish);
  for (const field of ['english', 'russian', 'russianName']) assert.equal(hash(row[field]), row[field === 'english' ? 'sourceSha256' : field + 'Sha256']);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assertPublishedSourceFormatting(row); assert.equal(row.russian.split('\n\n').length, 2);
  const owner = registry[row.registryKey]; assert.equal(owner.sourceName, row.name); assert.equal(owner.sourceDocument, row.sourceTitle);
  assert.ok(!owner.abilities['Bite\0' + fragment.desc], 'A truncated bite cannot receive the complete ending without source and sibling guards');
  assert.deepEqual(owner.abilities['Bite\0' + row.english], { name: row.russianName, desc: row.russian });
  const requires = ['traits', 'actions', 'bonus', 'reactions', 'legendary'].flatMap(section => (block[section] ?? []).filter(value => value !== fragment).map(fragment => ({ section, fragment })));
  assert.equal(requires.length, 11); assert.equal(review.existingDependencies.length, 11);
  for (const { fragment } of requires) {
    const words = owner.abilities[fragment.name + '\0' + fragment.desc]; assert.ok(words, fragment.name);
    assert.ok(review.existingDependencies.some(value => value.sourceTitle === fragment.name && value.english === fragment.desc && value.russianName === words.name && value.russian === words.desc));
  }
  const repair = { id: 'qorgeth-2023-bite-complete-ending', sourceName: row.name, sourceDocument: row.sourceTitle, section: 'actions', mode: 'replace', fragments: [fragment], requires, translation: { name: row.russianName, desc: row.russian } };
  assert.deepEqual(review.repairs, [repair]); assert.deepEqual(repairs.filter(value => value.id === repair.id), [repair]);
  for (const text of ['+16 к попаданию', '22 (2d12 + 9)', 'Большого или меньшего', 'Ловкости Сл 21', 'ослеплено и опутано', 'полное укрытие', '16 (3d10)', 'в начале каждого хода Коргета', 'за один ход', 'от находящегося внутри существа 50 или больше урона', 'Телосложения Сл 25 в конце этого хода', 'всех проглоченных существ', 'падают ничком в пределах 10 футов', 'больше не опутано', '30 футов перемещения', 'появляясь лежащим ничком']) assert.ok(row.russian.includes(text), text);
  assert.doesNotMatch(row.russian, /Ловкости Сл 24|Телосложения Сл 20|урона кислотой|20 футов перемещения|может проглотить не более/);
}
