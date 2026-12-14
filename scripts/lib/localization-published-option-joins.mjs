import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ruleQuantities } from './localization-rule-quantities.mjs';
import { parseRulesBlocks } from '../../src/lib/help/rules-text.ts';
const definitions = {
  'faerie-noble-a5e': {
    name: 'Faerie Noble', document: 'menagerie', sourceTitle: 'Level Up Advanced 5e Monstrous Menagerie', section: 'actions',
    ability: 'Evil Eye (Gaze)', russianName: 'Дурной глаз (взгляд)', count: 4, start: 3,
    titles: ['Evil Eye (Gaze)', 'The target falls asleep', 'The target is frightened', 'The target is poisoned'],
    fragmentsSha256: '677e3538ed28922bf83d5bf29725877def9d60b174e219a675cd125c6d466787',
    englishSha256: '46ed9831dc5322265210c5eac26e921f1d7d9b8c3fae5f2f5c5a05bc5e454e63',
  },
  'archfey-a5e': {
    name: 'Archfey', document: 'menagerie', sourceTitle: 'Level Up Advanced 5e Monstrous Menagerie', section: 'actions',
    ability: 'Evil Eye (Gaze)', russianName: 'Дурной глаз (взгляд)', count: 4, start: 3,
    titles: ['Evil Eye (Gaze)', 'The target falls asleep', 'The target is frightened', 'The target is poisoned'],
    fragmentsSha256: '70773c06637165217de5ce6695903f6cabc537e51ad0b378260d84d7a5e23b78',
    englishSha256: 'fc9986039ef11838df7802204bbc2d8b7313240e6322632eb4392dde865f4c08',
  },
  'aridni-tob1-2023': {
    name: 'Aridni', document: 'tob-2023', sourceTitle: 'Tome of Beasts 2023', section: 'bonus',
    ability: 'Enchanted Arrows', russianName: 'Зачарованные стрелы', count: 5, start: 0,
    titles: ['Enchanted Arrows', 'Confusion', 'Fear', 'Laughter', 'Sleep'],
    fragmentsSha256: '9d3ddab1aa39e69aec05b72d0724997cf27d7e55f3a1ffb4bf2072677219f71c',
    englishSha256: 'dd7ea6fa5f9899291d89436eeafb1da46fffe85a56088d9a91a1b8c850603c02',
  },
};
// Closed exact source cases. No rule is chosen from a substring of its name.
export function assertPublishedOptionJoin(row, repair) {
  const expected = definitions[row.slug]; assert.ok(expected);
  const hash = value => createHash('sha256').update(value).digest('hex');
  for (const field of ['name', 'document', 'sourceTitle', 'section', 'ability', 'russianName']) assert.equal(row[field], expected[field]);
  assert.equal(row.id, `${row.document}:${row.slug}:published-option-join`);
  assert.equal(row.registryKey, `pack:${row.document}:${row.slug}`);
  assert.equal(row.field, `publishedWitness.${row.section}[${expected.start}]`);
  assert.equal(row.canonicalField, `printed.${row.section}[${expected.start}]`);
  assert.equal(row.mode, 'replace');
  assert.equal(row.sourceEngine, 'runs');
  assert.equal(row.fragments.length, expected.count);
  assert.deepEqual(row.fragments.map(value => value.name), expected.titles);
  assert.equal(row.fragments[0].engine, 'runs');
  assert.ok(row.fragments.slice(1).every(value => value.engine === 'text'));
  assert.equal(hash(JSON.stringify(row.fragments)), expected.fragmentsSha256);
  assert.equal(row.canonicalFragmentsSha256, expected.fragmentsSha256);
  let english = row.fragments[0].desc + '\n\n' + row.fragments.slice(1).map(value => value.name + '. ' + value.desc).join('\n\n');
  if (row.slug === 'aridni-tob1-2023') {
    assert.equal(row.completeSection, true);
    assert.deepEqual(row.sourceCleanup, {
      removedSuffix: ' Aridni in Midgard',
      reason: 'The next lore heading follows the complete Sleep rule; independently attested as a heading, not an effect.',
      witness: 'https://www.5esrd.com/database/creature/aridni-3pp/',
    });
    assert.ok(english.endsWith(row.sourceCleanup.removedSuffix));
    english = english.slice(0, -row.sourceCleanup.removedSuffix.length);
  } else {
    assert.equal(row.completeSection, undefined); assert.equal(row.sourceCleanup, undefined);
  }
  assert.equal(row.english, english);
  assert.equal(hash(english), expected.englishSha256);
  assert.equal(row.sourceSha256, expected.englishSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(english));
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ''), /[A-Za-z]{3,}/);
  const parts = parseRulesBlocks(row.russian);
  assert.deepEqual(parts.map(value => value.kind), ['paragraph', 'list']);
  assert.equal(parts[1].items.length, expected.count - 1);
  assert.deepEqual(ruleQuantities(parts[0].text), ruleQuantities(row.fragments[0].desc));
  for (let index = 1; index < expected.count; index++) {
    let source = row.fragments[index].desc;
    if (row.slug === 'aridni-tob1-2023' && index === 4) source = source.slice(0, -row.sourceCleanup.removedSuffix.length);
    assert.deepEqual(ruleQuantities(parts[1].items[index - 1]), ruleQuantities(source));
  }
  assert.deepEqual(repair, {
    id: row.id, sourceName: row.name, sourceDocument: row.sourceTitle, section: row.section, mode: 'replace',
    ...(row.completeSection ? { completeSection: true } : {}), fragments: row.fragments,
    translation: { name: row.russianName, desc: row.russian },
  });
}
