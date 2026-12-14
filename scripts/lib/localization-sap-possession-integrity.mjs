import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ruleQuantities } from './localization-rule-quantities.mjs';
import { assertPublishedSourceFormatting } from './localization-source-formatting.mjs';
const hash = value => createHash('sha256').update(value).digest('hex');

export function assertSapPossessionIntegrity(review, repairs, registry) {
  assert.deepEqual(review.counts, { fields: 1, creatures: 1, publications: 1, titles: 1, sourceRepairs: 1, restoredParagraphs: 3 });
  assert.equal(review.entries.length, 1);
  const row = review.entries[0], block = review.canonicalBlock, witness = review.sourceWitness, fragment = block.actions[3];
  assert.equal(hash(JSON.stringify(block)), '1ab4763c103050e25b121b0ce465d03fd517a7beb96ac8f958f0db7bffe58d92');
  assert.equal(review.canonicalBlockSha256, hash(JSON.stringify(block)));
  assert.equal(row.sourceIndex, 3916);
  assert.equal(row.slug, 'sapdemon-tob1-2023');
  assert.equal(row.name, 'Sap Demon');
  assert.equal(row.document, 'tob-2023');
  assert.equal(row.sourceTitle, 'Tome of Beasts 2023');
  assert.equal(row.registryKey, 'pack:tob-2023:sapdemon-tob1-2023');
  assert.equal(row.field, 'printed.actions[3]');
  assert.equal(row.ability, 'Soul Sap (Recharge 6)');
  assert.equal(row.russianName, 'Вселение (перезарядка 6)');
  assert.equal(row.sourceEngine, 'runs');
  assert.equal(fragment.name, row.ability); assert.equal(fragment.engine, row.sourceEngine);
  assert.equal(witness.url, 'https://5esrd.old.opengamingnetwork.com/database/creature/sap-demon/');
  assert.equal(witness.corroboratingUrl, 'https://geminaea.com/rules/compendium/creatures/sap-demon-tome-of-beasts-2023/');
  assert.equal(witness.completeSourceEdition, 'Tome of Beasts 1 (2023)');
  assert.deepEqual(witness.identity, { armor_class: 13, hit_points: 81, strength: 14, dexterity: 6, constitution: 12, intelligence: 7, wisdom: 14, charisma: 7, cr: 4 });
  assert.equal(hash(witness.missingEnglish), '57e7ab3392174fafcd2340b567e01981a2dbba1ad50f2c958217a758faaac4ad');
  assert.equal(witness.missingEnglishSha256, hash(witness.missingEnglish));
  assert.equal(witness.englishRecoveryKind, 'independent-mechanical-reconstruction');
  assert.equal(witness.mechanicalFacts.length, 3);
  assert.ok(witness.redistributionScope.includes('no copied third-party Russian prose'));
  assert.equal(row.english, fragment.desc + '\n\n' + witness.missingEnglish);
  for (const field of ['english', 'russian', 'russianName']) assert.equal(hash(row[field]), row[field === 'english' ? 'sourceSha256' : field + 'Sha256']);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(ruleQuantities(row.russianName), ruleQuantities(row.ability));
  assertPublishedSourceFormatting(row);
  const paragraphs = row.russian.split('\n\n'); assert.equal(paragraphs.length, 3);
  const englishParagraphs = row.english.split('\n\n');
  for (let index = 0; index < 3; index++) assert.deepEqual(ruleQuantities(paragraphs[index]), ruleQuantities(englishParagraphs[index]));
  const owner = registry[row.registryKey];
  assert.equal(owner.sourceName, row.name); assert.equal(owner.sourceDocument, row.sourceTitle);
  assert.ok(!owner.abilities[row.ability + '\0' + fragment.desc], 'The complete ending cannot be bound to the short prefix alone');
  assert.deepEqual(owner.abilities[row.ability + '\0' + row.english], { name: row.russianName, desc: row.russian });
  const requires = ['traits', 'actions', 'bonus', 'reactions', 'legendary'].flatMap(section => (block[section] ?? []).filter(value => value !== fragment).map(fragment => ({ section, fragment })));
  assert.equal(requires.length, 6); assert.equal(review.existingDependencies.length, 6);
  for (const { fragment } of requires) {
    const words = owner.abilities[fragment.name + '\0' + fragment.desc]; assert.ok(words, fragment.name);
    assert.ok(review.existingDependencies.some(value => value.sourceTitle === fragment.name && value.english === fragment.desc && value.russianName === words.name && value.russian === words.desc));
  }
  const repair = { id: 'sap-demon-2023-possession-complete-ending', sourceName: row.name, sourceDocument: row.sourceTitle, section: 'actions', mode: 'replace', fragments: [fragment], requires, translation: { name: row.russianName, desc: row.russian } };
  assert.deepEqual(review.repairs, [repair]);
  assert.deepEqual(repairs.filter(value => value.id === repair.id), [repair]);
  for (const text of ['гуманоид', 'недееспособен в пределах 5 футов', 'Телосложения Сл 12', 'не лишает цель осознания происходящего', 'кроме восстанавливающих максимум хитов', 'Интеллект, Мудрость, Харизму и иммунитеты к состояниям', 'не получает доступа к её знаниям, классовым умениям или владениям']) assert.ok(paragraphs[0].includes(text), text);
  for (const text of ['В конце каждого часа', '2 (1d4) урона кислотой', 'максимум её хитов уменьшается на ту же величину', 'продолжительного отдыха после окончания одержимости']) assert.ok(paragraphs[1].includes(text), text);
  for (const text of ['до 0', 'бонусным действием', 'Высшее восстановление', 'свободном пространстве в пределах 5 футов', 'После успешного спасброска или окончания одержимости', 'этого демона древесного сока', 'на 24 часа']) assert.ok(paragraphs[2].includes(text), text);
  assert.doesNotMatch(row.russian, /Мудрости Сл 12|слепое зрение|1 урона в час|в течение одного часа|временные хиты|всех демонов/);
}
