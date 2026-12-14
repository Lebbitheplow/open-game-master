import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseRulesBlocks } from '../../src/lib/help/rules-text.ts';
import { ruleQuantities } from './localization-rule-quantities.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');

// The 2016 export makes four numbered effects look like separate actions.
// This receipt joins only that exact source and retains its runnable flags.
export function assertBloodHagOptions(review, repair) {
  assert.equal(review.entries.length, 6);
  assert.deepEqual(review.counts, { fields: 6, creatures: 1, publications: 1, titles: 6, completeNewPublishedAbilities: 1, canonicalFragments: 5, legacyFragmentBindings: 5 });
  const [parent, ...legacy] = review.entries;
  assert.equal(parent.id, 'tob:blood-hag:published-option-join');
  assert.equal(parent.field, 'publishedWitness.actions[3]');
  assert.equal(parent.canonicalField, 'printed.actions[3]');
  assert.equal(parent.section, 'actions');
  assert.equal(parent.mode, 'replace');
  assert.equal(parent.ability, 'Call the Blood');
  assert.equal(parent.russianName, 'Зов крови');
  assert.equal(parent.sourceEngine, 'runs');
  assert.equal(parent.definitionScope, 'complete-published-rule-restored-from-five-exported-fields');
  assert.equal(parent.fragments.length, 5);
  assert.deepEqual(parent.fragments.map(row => row.name), ['Call the Blood', '1', '2', '3', '4']);
  assert.deepEqual(parent.fragments.map(row => row.engine), ['runs', 'text', 'text', 'text', 'runs']);
  assert.equal(hash(JSON.stringify(parent.fragments)), 'e72b85b274330d46e6451248ffb68b5ea9d80dc94e9fab1a36cd73cf47bbbe55');
  assert.equal(parent.canonicalFragmentsSha256, hash(JSON.stringify(parent.fragments)));
  assert.equal(hash(JSON.stringify(parent.canonicalRequirements)), 'ca80f32e300d7d5dc7beae556ef1790e19b77b8f9a492db10211e468d516b5e2');
  assert.equal(parent.english, parent.fragments[0].desc + '\n\n' + parent.fragments.slice(1).map(row => row.name + '. ' + row.desc).join('\n\n'));
  assert.equal(parent.sourceSha256, '6ba866a1bec9e6ce4f1a2a6db62bd051de6db70ea44330456911c5b98a5127d9');
  const parts = parseRulesBlocks(parent.russian);
  assert.deepEqual(parts.map(row => row.kind), ['paragraph', 'list']);
  assert.equal(parts[1].items.length, 4);
  for (const [index, row] of review.entries.entries()) {
    assert.equal(row.slug, 'blood-hag');
    assert.equal(row.name, 'Blood Hag');
    assert.equal(row.document, 'tob');
    assert.equal(row.sourceTitle, 'Tome of Beasts');
    assert.equal(row.registryKey, 'pack:tob:blood-hag');
    assert.equal(hash(row.english), row.sourceSha256);
    assert.equal(hash(row.russian), row.russianSha256);
    assert.equal(hash(row.russianName), row.russianNameSha256);
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
    assert.deepEqual(ruleQuantities(row.russianName), ruleQuantities(row.ability));
    assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ''), /[A-Za-z]{3,}/);
    if (index === 0) continue;
    const fragment = parent.fragments[index - 1];
    assert.equal(row.field, `printed.actions[${index + 2}]`);
    assert.deepEqual({ name: row.ability, desc: row.english, engine: row.sourceEngine }, fragment);
    assert.equal(row.definitionScope, 'legacy-exported-option-fragment-not-an-additional-complete-ability');
    assert.deepEqual(row.publishedParent, { id: parent.id, sourceSha256: parent.sourceSha256, canonicalFragmentsSha256: parent.canonicalFragmentsSha256, fragmentIndex: index - 1 });
    assert.deepEqual(parseRulesBlocks(row.russian).map(value => value.kind), parseRulesBlocks(row.english).map(value => value.kind));
    if (index === 1) assert.equal(parts[0].text, row.russian);
    else assert.equal(parts[1].items[index - 2], `${fragment.name}. ${row.russian}`);
  }
  assert.deepEqual(repair, { id: parent.id, sourceName: parent.name, sourceDocument: parent.sourceTitle, section: 'actions', mode: 'replace', fragments: parent.fragments, requires: parent.canonicalRequirements, translation: { name: parent.russianName, desc: parent.russian } });
  assert.match(legacy[0].russian, /спасброске Телосложения со Сл 16.*24 часов/);
  assert.match(legacy[1].russian, /не может говорить или накладывать заклинания с вербальными компонентами/);
  assert.match(legacy[2].russian, /ослеплена на 1 минуту/);
  assert.match(legacy[3].russian, /оглохшей на 1 минуту/);
  assert.match(legacy[4].russian, /7 \(2d6\) рубящего.*в начале каждого своего хода.*3 \(1d6\) урона некротической энергией/s);
  assert.doesNotMatch(parent.russian, /задых|удуш|d4|случайн|в конце каждого|ошеломл/);
}
