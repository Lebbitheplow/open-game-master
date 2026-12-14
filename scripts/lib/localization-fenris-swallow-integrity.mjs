import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ruleQuantities } from './localization-rule-quantities.mjs';
import { assertPublishedSourceFormatting } from './localization-source-formatting.mjs';
const hash = value => createHash('sha256').update(value).digest('hex');
export function assertFenrisSwallowIntegrity(review, repairs, registry) {
  assert.deepEqual(review.counts, { fields: 1, creatures: 1, publications: 1, titles: 1, sourceRepairs: 1, restoredParagraphs: 2 });
  assert.equal(review.entries.length, 1);
  const row = review.entries[0], block = review.canonicalBlock, witness = review.sourceWitness, fragment = block.actions[1];
  assert.equal(hash(JSON.stringify(block)), '77d2ee7c4f40df46ad17cca36d74d426c2f3d2cb6f5ee0f10f642dc3a2c39576');
  assert.equal(review.canonicalBlockSha256, hash(JSON.stringify(block)));
  assert.equal(row.sourceIndex, 4215); assert.equal(row.slug, 'sonoffenris-tob1-2023'); assert.equal(row.name, 'Son of Fenris'); assert.equal(row.document, 'tob-2023'); assert.equal(row.sourceTitle, 'Tome of Beasts 2023'); assert.equal(row.registryKey, 'pack:tob-2023:sonoffenris-tob1-2023'); assert.equal(row.field, 'printed.actions[1]'); assert.equal(row.ability, 'Bite'); assert.equal(row.russianName, 'Укус'); assert.equal(row.sourceEngine, 'runs');
  assert.equal(fragment.name, 'Bite'); assert.equal(fragment.engine, row.sourceEngine);
  assert.equal(witness.url, 'https://www.5esrd.com/database/creature/son-of-fenris-3pp');
  assert.equal(witness.completeSourceEdition, 'Tome of Beasts 1 (2023)');
  assert.deepEqual(witness.identity, {"armor_class": 17, "hit_points": 175, "strength": 26, "dexterity": 16, "constitution": 23, "intelligence": 16, "wisdom": 18, "charisma": 14, "cr": 12});
  assert.equal(hash(witness.missingEnglish), '1fff3adfb6132d4b402e1b22c737809d53d34415a0783a3af44363d2d8634d2f');
  assert.equal(witness.missingEnglishSha256, hash(witness.missingEnglish));
  assert.equal(witness.englishRecoveryKind, 'independent-mechanical-reconstruction'); assert.equal(witness.mechanicalFacts.length, 2);
  assert.ok(witness.redistributionScope.includes('no copied third-party Russian prose'));
  assert.equal(row.english, fragment.desc + '\n\n' + witness.missingEnglish);
  for (const field of ['english', 'russian', 'russianName']) assert.equal(hash(row[field]), row[field === 'english' ? 'sourceSha256' : field + 'Sha256']);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assertPublishedSourceFormatting(row); assert.equal(row.russian.split('\n\n').length, 2);
  const owner = registry[row.registryKey]; assert.equal(owner.sourceName, row.name); assert.equal(owner.sourceDocument, row.sourceTitle);
  assert.ok(!owner.abilities['Bite\0' + fragment.desc], 'A truncated Bite cannot receive the complete ending without source and sibling guards');
  assert.deepEqual(owner.abilities['Bite\0' + row.english], { name: row.russianName, desc: row.russian });
  const requires = ['traits', 'actions', 'bonus', 'reactions', 'legendary'].flatMap(section => (block[section] ?? []).filter(value => value !== fragment).map(fragment => ({ section, fragment })));
  assert.equal(requires.length, 6); assert.equal(review.existingDependencies.length, 6);
  for (const { fragment } of requires) {
    const words = owner.abilities[fragment.name + '\0' + fragment.desc]; assert.ok(words, fragment.name);
    assert.ok(review.existingDependencies.some(value => value.sourceTitle === fragment.name && value.english === fragment.desc && value.russianName === words.name && value.russian === words.desc));
  }
  const repair = { id: 'fenris-2023-bite-complete-ending', sourceName: row.name, sourceDocument: row.sourceTitle, section: 'actions', mode: 'replace', fragments: [fragment], requires, translation: { name: row.russianName, desc: row.russian } };
  assert.deepEqual(review.repairs, [repair]); assert.deepEqual(repairs.filter(value => value.id === repair.id), [repair]);
  for (const text of ['19 (2d10 + 8)','10 (3d6)','некротической энергией или излучением','по выбору сына Фенриса','Большого или меньшего','Ловкости Сл 18','ослеплено и опутано','полное укрытие','21 (6d6) урона кислотой','в начале каждого хода сына Фенриса','только одно проглоченное существо','за один ход не менее 30 урона','от находящегося внутри существа','Телосложения Сл 20 в конце этого хода','падает ничком в пределах 10 футов','больше не опутано','10 футов перемещения'])assert.ok(row.russian.includes(text),text);
  assert.doesNotMatch(row.russian,/Сл высвобождения 18|5 \(1d10\)|45 или больше урона|Телосложения Сл 17|15 футов перемещения/);
}
