import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseRulesBlocks } from '../../src/lib/help/rules-text.ts';
import { ruleQuantities } from './localization-rule-quantities.mjs';
const hash = text => createHash('sha256').update(text).digest('hex');

// The pack splices the two different summons together and loses a clause.
// This is an exact same-publication recovery, never a generic prose repair.
export function assertBroodmotherRecovery(row, repair) {
  assert.equal(row.id, 'tob2:broodmother-of-leng:call-brood-recovery');
  assert.equal(row.slug, 'broodmother-of-leng');
  assert.equal(row.name, 'Broodmother of Leng');
  assert.equal(row.document, 'tob2');
  assert.equal(row.sourceTitle, 'Tome of Beasts 2');
  assert.equal(row.registryKey, 'pack:tob2:broodmother-of-leng');
  assert.equal(row.field, 'publishedWitness.actions[3]');
  assert.equal(row.canonicalField, 'printed.actions[3]');
  assert.equal(row.ability, 'Call Brood (1/Day)');
  assert.equal(row.russianName, 'Призыв выводка (1/день)');
  assert.equal(row.sourceEngine, 'runs');
  assert.equal(row.section, 'actions');
  assert.equal(row.mode, 'replace');
  assert.equal(hash(JSON.stringify(row.canonicalFragment)), '0d1004574aab69ab7e790d9f324609dcf0c0d1075970f6eddcdeb00c77258a36');
  assert.equal(row.canonicalFragmentSha256, hash(JSON.stringify(row.canonicalFragment)));
  assert.equal(hash(JSON.stringify(row.canonicalRequirements)), '071758e32315fbecde9bfda7be25a3584150e6b403dace085d9d24a26ef0e9a8');
  assert.equal(row.canonicalRequirementsSha256, hash(JSON.stringify(row.canonicalRequirements)));
  const witness = row.sourceWitness;
  assert.deepEqual(witness.urls, ['https://www.5esrd.com/database/creature/broodmother-of-leng/', 'https://kpogl.wikidot.com/monster:broodmother-of-leng']);
  assert.equal(witness.role, 'independent-open-game-content-witnesses');
  assert.equal(witness.license, 'Open Game License 1.0a');
  assert.equal(witness.publication, 'Tome of Beasts 2');
  assert.deepEqual(witness.identity, { size: 'Huge', type: 'Aberration', armor_class: 17, hit_points: 161, hit_dice: '17d12+51', challenge_rating: '11', strength: 18, dexterity: 14, constitution: 16, intelligence: 17, wisdom: 10, charisma: 10 });
  assert.equal(row.canonicalFragment.desc.split(witness.corruptSpan).length, 2);
  assert.equal(row.english, row.canonicalFragment.desc.replace(witness.corruptSpan, witness.completeSpan));
  assert.equal(row.sourceSha256, 'c2b04ca8bfd2f3e7970abd6c87cad74fa5ebbc2c88151c977ddff6ad0bf1912b');
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.equal(witness.verifiedMissingAlternative, '3d6 young spiders of Leng (treat as giant wolf spider)');
  assert.ok(row.english.includes(witness.verifiedMissingAlternative));
  assert.ok(!row.canonicalFragment.desc.includes('3d6'));
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(ruleQuantities(row.russianName), ruleQuantities(row.ability));
  assert.deepEqual(parseRulesBlocks(row.russian).map(value => value.kind), ['paragraph']);
  assert.deepEqual(parseRulesBlocks(row.english).map(value => value.kind), ['paragraph']);
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ''), /[A-Za-z]{3,}/);
  for (const clause of ['порождает 2d4 роёв паучат', 'параметры Роя пауков', 'Вместо этого', '3d6 молодых пауков Ленга', 'параметры Гигантского паука-волка', '1d4 раундов', 'устным приказам', 'на 1 час', 'до смерти матки', 'бонусным действием']) assert.ok(row.russian.includes(clause), clause);
  assert.deepEqual(repair, { id: row.id, sourceName: row.name, sourceDocument: row.sourceTitle, section: 'actions', mode: 'replace', fragments: [row.canonicalFragment], requires: row.canonicalRequirements, translation: { name: row.russianName, desc: row.russian } });
}
