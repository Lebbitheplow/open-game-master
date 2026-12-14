import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ruleQuantities } from './localization-rule-quantities.mjs';
import { assertPublishedSourceFormatting } from './localization-source-formatting.mjs';
const hash = value => createHash('sha256').update(value).digest('hex');
export function assertPhoenixbornMultiattackIntegrity(review, repairs, registry) {
  assert.deepEqual(review.counts, { fields: 2, creatures: 1, publications: 1, titles: 2, sourceRepairs: 1, canonicalFragments: 2, reconstructedAbilities: 1 });
  assert.equal(review.entries.length, 2);
  const [row, jet] = review.entries, block = review.canonicalBlock, fragments = block.actions.slice(0, 2);
  assert.equal(review.canonicalBlockSha256, 'fa05f694674a43d18023497a199ddfc0b6b089231a372b604f55ea3a370729b3');
  assert.equal(hash(JSON.stringify(block)), review.canonicalBlockSha256);
  assert.equal(block.actions.length, 6);
  assert.deepEqual(fragments.map(value => value.name), ['Multiattack', 'Flame attacks']);
  assert.deepEqual(fragments.map(value => value.engine), ['runs', 'text']);
  assert.equal(fragments[0].desc, 'Two Talon or Hurl');
  assert.equal(fragments[1].desc, 'It can replace one attack with use of Spellcasting.');
  assert.equal(row.english, fragments[0].desc + ' ' + fragments[1].name + '. ' + fragments[1].desc);
  assert.equal(row.sourceIndex, 3571); assert.equal(row.ability, 'Multiattack'); assert.equal(row.field, 'printed.actions[0]'); assert.equal(row.russianName, 'Мультиатака');
  assert.equal(jet.sourceIndex, 3573); assert.equal(jet.ability, 'Fire Jet (Recharge 6)'); assert.equal(jet.field, 'printed.actions[4]'); assert.equal(jet.english, block.actions[4].desc);
  assert.equal(jet.russianName, 'Огненная струя (перезарядка 6)');
  assert.equal(review.sourceWitness.url, 'https://5esrd.old.opengamingnetwork.com/database/creature/phoenixborn-sorcerer/');
  assert.equal(review.sourceWitness.completeSourceEdition, 'Tome of Beasts 3 (2022)');
  assert.equal(review.sourceWitness.bridge, 'Flame attacks. ');
  assert.deepEqual(review.sourceWitness.originalFragmentIndices, [0, 1]);
  assert.deepEqual(review.sourceWitness.identity, { armor_class: 13, hit_points: 60, strength: 12, dexterity: 16, constitution: 13, intelligence: 10, wisdom: 10, charisma: 17, cr: 3 });
  const owner = registry['pack:tob3:phoenixborn-sorcerer'];
  for (const entry of review.entries) {
    assert.equal(entry.slug, 'phoenixborn-sorcerer'); assert.equal(entry.name, 'Phoenixborn Sorcerer'); assert.equal(entry.document, 'tob3'); assert.equal(entry.sourceTitle, 'Tome of Beasts 3'); assert.equal(entry.registryKey, 'pack:tob3:phoenixborn-sorcerer'); assert.equal(entry.sourceEngine, 'runs');
    for (const field of ['english', 'russian', 'russianName']) assert.equal(hash(entry[field]), entry[field === 'english' ? 'sourceSha256' : field + 'Sha256']);
    assert.deepEqual(ruleQuantities(entry.russian), ruleQuantities(entry.english));
    assert.deepEqual(ruleQuantities(entry.russianName), ruleQuantities(entry.ability));
    assertPublishedSourceFormatting(entry);
    assert.doesNotMatch(entry.russian.replace(/\b\d*d\d+\b/gi, ''), /[A-Za-z]{3,}/);
    assert.deepEqual(owner.abilities[entry.ability + '\0' + entry.english], { name: entry.russianName, desc: entry.russian });
  }
  assert.equal(owner.sourceName, row.name); assert.equal(owner.sourceDocument, row.sourceTitle);
  for (const fragment of fragments) assert.ok(!owner.abilities[fragment.name + '\0' + fragment.desc], 'No separate clipped prefix receives a longer translation');
  const requires = ['traits', 'actions', 'bonus', 'reactions', 'legendary'].flatMap(section => (block[section] ?? []).filter(fragment => !fragments.includes(fragment)).map(fragment => ({ section, fragment })));
  const normalized = review.sourceWitness.normalizedSpellcasting;
  assert.equal(normalized.kind, 'same-source-comma-and-spacing-only-spell-list');
  assert.equal(normalized.desc, 'Cha (DC 13): At will: mage hand, minor illusion, light, prestidigitation 2/day ea: charm person, continual flame, mage armor 1/day: dispel magic');
  assert.equal(normalized.engine, 'text'); assert.equal(normalized.sha256, hash(normalized.desc));
  const spellRequirement = requires.find(value => value.fragment.name === 'Spellcasting');
  assert.equal(spellRequirement.fragment.desc.replace(/[\s,]/g, ''), normalized.desc.replace(/[\s,]/g, ''));
  assert.deepEqual(owner.abilities['Spellcasting\0' + spellRequirement.fragment.desc], owner.abilities['Spellcasting\0' + normalized.desc]);
  spellRequirement.fragment = { ...spellRequirement.fragment, engineNormalized: { desc: normalized.desc, engine: normalized.engine } };
  assert.equal(requires.length, 5); assert.equal(review.existingDependencies.length, 4);
  for (const { fragment } of requires) {
    const words = owner.abilities[fragment.name + '\0' + fragment.desc]; assert.ok(words, fragment.name);
    if (fragment.name !== jet.ability) assert.ok(review.existingDependencies.some(value => value.sourceTitle === fragment.name && value.english === fragment.desc && value.russianName === words.name && value.russian === words.desc));
  }
  const repair = { id: 'phoenixborn-sorcerer-multiattack-sentence-boundary', sourceName: row.name, sourceDocument: row.sourceTitle, section: 'actions', mode: 'replace', fragments, requires, translation: { name: row.russianName, desc: row.russian } };
  assert.deepEqual(review.repairs, [repair]); assert.deepEqual(repairs.filter(value => value.id === repair.id), [repair]);
  assert.equal(row.russian, 'Фениксорождённый чародей совершает две атаки Когтем или Броском пламени. Он может заменить одну атаку использованием Колдовства.');
  for (const phrase of ['30 футов', '5 футов', '14 (4d6)', 'если не преуспеет в спасброске Ловкости Сл 13']) assert.ok(jet.russian.includes(phrase), phrase);
  assert.doesNotMatch(jet.russian, /половин/);
  assert.ok(review.sourceIssues.some(value => value.sourceIndices.includes(3573) && value.policy.includes('no damage on a success')));
}
