import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ruleQuantities } from './localization-rule-quantities.mjs';
import { assertPublishedSourceFormatting } from './localization-source-formatting.mjs';
const hash = value => createHash('sha256').update(value).digest('hex');
export function assertSathaqSwallowIntegrity(review, repairs, registry) {
  assert.deepEqual(review.counts, { fields: 1, creatures: 1, publications: 1, titles: 1, sourceRepairs: 1, restoredParagraphs: 2 });
  assert.equal(review.entries.length, 1);
  const row = review.entries[0], block = review.canonicalBlock, witness = review.sourceWitness, fragment = block.actions[3];
  assert.equal(hash(JSON.stringify(block)), 'a8193e979eb4497676537a2b5d1eb9961b5b4e7302b948cb2bdbf82fdbc7ce4f');
  assert.equal(review.canonicalBlockSha256, hash(JSON.stringify(block)));
  assert.equal(row.sourceIndex, 3930); assert.equal(row.slug, 'sathaqworm-tob1-2023'); assert.equal(row.name, 'Sathaq Worm'); assert.equal(row.document, 'tob-2023'); assert.equal(row.sourceTitle, 'Tome of Beasts 2023'); assert.equal(row.registryKey, 'pack:tob-2023:sathaqworm-tob1-2023'); assert.equal(row.field, 'printed.actions[3]'); assert.equal(row.ability, 'Swallow'); assert.equal(row.russianName, 'Проглатывание'); assert.equal(row.sourceEngine, 'runs');
  assert.equal(fragment.name, 'Swallow'); assert.equal(fragment.engine, row.sourceEngine);
  assert.equal(witness.url, 'https://5esrd.old.opengamingnetwork.com/database/creature/sathaq-worm-3pp/');
  assert.equal(witness.completeSourceEdition, 'Tome of Beasts 1 (2023)');
  assert.deepEqual(witness.identity, { armor_class: 16, hit_points: 149, strength: 22, dexterity: 6, constitution: 20, intelligence: 5, wisdom: 12, charisma: 9, cr: 10 });
  assert.equal(hash(witness.missingEnglish), '75dc72574536733c55fdc9bab9f8bcb60e9cc58b9537c603e06aceb3f8c985c3');
  assert.equal(witness.missingEnglishSha256, hash(witness.missingEnglish));
  assert.equal(witness.englishRecoveryKind, 'independent-mechanical-reconstruction'); assert.equal(witness.mechanicalFacts.length, 2);
  assert.ok(witness.redistributionScope.includes('no copied third-party Russian prose'));
  assert.equal(row.english, fragment.desc + '\n\n' + witness.missingEnglish);
  for (const field of ['english', 'russian', 'russianName']) assert.equal(hash(row[field]), row[field === 'english' ? 'sourceSha256' : field + 'Sha256']);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assertPublishedSourceFormatting(row); assert.equal(row.russian.split('\n\n').length, 2);
  const owner = registry[row.registryKey]; assert.equal(owner.sourceName, row.name); assert.equal(owner.sourceDocument, row.sourceTitle);
  assert.ok(!owner.abilities['Swallow\0' + fragment.desc], 'A truncated Swallow cannot receive the complete ending without source and sibling guards');
  assert.deepEqual(owner.abilities['Swallow\0' + row.english], { name: row.russianName, desc: row.russian });
  const requires = ['traits', 'actions', 'bonus', 'reactions', 'legendary'].flatMap(section => (block[section] ?? []).filter(value => value !== fragment).map(fragment => ({ section, fragment })));
  assert.equal(requires.length, 7); assert.equal(review.existingDependencies.length, 7);
  for (const { fragment } of requires) {
    const words = owner.abilities[fragment.name + '\0' + fragment.desc]; assert.ok(words, fragment.name);
    assert.ok(review.existingDependencies.some(value => value.sourceTitle === fragment.name && value.english === fragment.desc && value.russianName === words.name && value.russian === words.desc));
  }
  const repair = { id: 'sathaq-2023-swallow-complete-ending', sourceName: row.name, sourceDocument: row.sourceTitle, section: 'actions', mode: 'replace', fragments: [fragment], requires, translation: { name: row.russianName, desc: row.russian } };
  assert.deepEqual(review.repairs, [repair]); assert.deepEqual(repairs.filter(value => value.id === repair.id), [repair]);
  for (const text of ['одну атаку Укусом','Большого или меньшего','держит в захвате','Если атака попадает','захват оканчивается','ослеплена и опутана','полное укрытие','включая его Мучительную ауру','10 (3d6) колющего урона и 10 (3d6) урона кислотой','только одно проглоченное существо','за один ход не менее 30 урона','Телосложения Сл 15 в конце этого хода','падает ничком в пределах 5 футов','больше не опутано','10 футов перемещения']) assert.ok(row.russian.includes(text), text);
  assert.doesNotMatch(row.russian,/Ловкости Сл 18|не менее 20 урона|7 \(2d6\)|30 футов перемещения/);
}
