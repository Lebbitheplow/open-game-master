import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ruleQuantities } from './localization-rule-quantities.mjs';
import { assertPublishedSourceFormatting } from './localization-source-formatting.mjs';
const hash = value => createHash('sha256').update(value).digest('hex');
export function assertSparkInhabitIntegrity(review, repairs, registry) {
  assert.deepEqual(review.counts, { fields: 1, creatures: 1, publications: 1, titles: 1, sourceRepairs: 1, restoredParagraphs: 5 });
  assert.equal(review.entries.length, 1);
  const row = review.entries[0], block = review.canonicalBlock, witness = review.sourceWitness, fragment = block.actions[2];
  assert.equal(hash(JSON.stringify(block)), '4e5a220afe9d5df14dafabb97ef5f5b39f72a2746b97ec6e2bd4b6ab60e93643');
  assert.equal(review.canonicalBlockSha256, hash(JSON.stringify(block)));
  assert.equal(row.sourceIndex, 4228); assert.equal(row.slug, 'spark-tob1-2023'); assert.equal(row.name, 'Spark'); assert.equal(row.document, 'tob-2023'); assert.equal(row.sourceTitle, 'Tome of Beasts 2023'); assert.equal(row.registryKey, 'pack:tob-2023:spark-tob1-2023'); assert.equal(row.field, 'printed.actions[2]'); assert.equal(row.ability, 'Inhabit'); assert.equal(row.russianName, 'Вселение'); assert.equal(row.sourceEngine, 'runs');
  assert.equal(fragment.name, 'Inhabit'); assert.equal(fragment.engine, row.sourceEngine);
  assert.equal(witness.url, 'https://5esrd.old.opengamingnetwork.com/database/creature/spark-3pp/');
  assert.equal(witness.completeSourceEdition, 'Tome of Beasts 1 (2023)');
  assert.deepEqual(witness.identity, {"armor_class": 15, "hit_points": 104, "strength": 4, "dexterity": 20, "constitution": 18, "intelligence": 10, "wisdom": 12, "charisma": 17, "cr": 7});
  assert.equal(hash(witness.missingEnglish), 'ca819a82b59a9b72a37f75acfce8f587ec00a68df67463e974185090778d8e36');
  assert.equal(witness.missingEnglishSha256, hash(witness.missingEnglish));
  assert.equal(witness.englishRecoveryKind, 'independent-mechanical-reconstruction'); assert.equal(witness.mechanicalFacts.length, 3);
  assert.ok(witness.redistributionScope.includes('no copied third-party Russian prose'));
  assert.equal(witness.prefixParagraphMarker,"The spark can't be targeted");assert.equal(fragment.desc.split(witness.prefixParagraphMarker).length,2);assert.equal(row.english,fragment.desc.replace(witness.prefixParagraphMarker,'\n\n'+witness.prefixParagraphMarker)+'\n\n'+witness.missingEnglish);
  for (const field of ['english', 'russian', 'russianName']) assert.equal(hash(row[field]), row[field === 'english' ? 'sourceSha256' : field + 'Sha256']);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assertPublishedSourceFormatting(row); assert.equal(row.russian.split('\n\n').length, 5);
  const owner = registry[row.registryKey]; assert.equal(owner.sourceName, row.name); assert.equal(owner.sourceDocument, row.sourceTitle);
  assert.ok(!owner.abilities['Inhabit\0' + fragment.desc], 'A truncated Inhabit cannot receive the complete ending without source and sibling guards');
  assert.deepEqual(owner.abilities['Inhabit\0' + row.english], { name: row.russianName, desc: row.russian });
  const requires = ['traits', 'actions', 'bonus', 'reactions', 'legendary'].flatMap(section => (block[section] ?? []).filter(value => value !== fragment).map(fragment => ({ section, fragment })));
  assert.equal(requires.length, 3); assert.equal(review.existingDependencies.length, 3);
  for (const { fragment } of requires) {
    const words = owner.abilities[fragment.name + '\0' + fragment.desc]; assert.ok(words, fragment.name);
    assert.ok(review.existingDependencies.some(value => value.sourceTitle === fragment.name && value.english === fragment.desc && value.russianName === words.name && value.russian === words.desc));
  }
  const repair = { id: 'spark-2023-inhabit-complete-ending', sourceName: row.name, sourceDocument: row.sourceTitle, section: 'actions', mode: 'replace', fragments: [fragment], requires, translation: { name: row.russianName, desc: row.russian } };
  assert.deepEqual(review.repairs, [repair]); assert.deepEqual(repairs.filter(value => value.id === repair.id), [repair]);
  assert.equal(row.russianSha256,'5111b826db77a6c4af0023280b5c186d66c344cc520ea91d87d7d46b016b1eda');
  for(const text of ['видимый искре гуманоид','5 футов','Харизмы Сл 14','недееспособной и теряет контроль','не лишает цель осознания','нельзя выбрать целью атаки, заклинания или другого эффекта','мировоззрение, Интеллект, Мудрость, Харизму','параличу, окаменению и бессознательности','Электрическое прикосновение','знаниям, классовым умениям или владениям','Каждые 24 часа','Телосложения Сл 14','7 (2d6) урона электричеством','максимум её хитов уменьшается на ту же величину','продолжительного отдыха после того, как искра покинет её','максимум хитов уменьшается до 0','Каждый раз, когда искра совершает атаку Электрическим прикосновением','в конце каждого продолжительного отдыха','покинуть тело цели бонусным действием','Защита от энергии','После успешного спасброска или изгнания','этой искры на 24 часа','Согласная цель сохраняет полный контроль','не должна совершать спасбросок Телосложения каждые 24 часа','иммунитетом к урону электричеством','телепатически общаться','ход одновременно с целью','может атаковать только реакцией','существо перемещается в пределы 5 футов от цели','цель атакует существо в пределах 5 футов от себя'])assert.ok(row.russian.includes(text),text);
  assert.doesNotMatch(row.russian,/бонус \+4|пассивной Внимательностью|Телосложения Сл 15|Врождённое колдовство|появляется в свободном пространстве|каждого часа/);
}
