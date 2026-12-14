import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ruleQuantities } from './localization-rule-quantities.mjs';
import { parseRulesBlocks } from '../../src/lib/help/rules-text.ts';

export function assertCaveTrollSourceTable(row, repair) {
  assert.equal(row.slug, 'cave-troll-a5e');
  return assertTrollSourceTable(row, repair);
}

export function assertTrollSourceTable(row, repair) {
  const identities = {
    'cave-troll-a5e': ['Cave Troll', 1807, 18, 84],
    'dread-troll-a5e': ['Dread Troll', 1808, 15, 105],
    'faerie-eater-troll-a5e': ['Faerie Eater Troll', 1809, 15, 84],
    'scrag-a5e': ['Scrag', 1810, 15, 84],
  };
  assert.ok(Object.hasOwn(identities, row.slug));
  const [name, node, armor_class, hit_points] = identities[row.slug];
  const hash = value => createHash('sha256').update(value).digest('hex');
  assert.equal(row.id, `menagerie:${row.slug}:severed-limbs-table`);
  assert.equal(row.name, name);
  assert.equal(row.document, 'menagerie');
  assert.equal(row.sourceTitle, 'Level Up Advanced 5e Monstrous Menagerie');
  assert.equal(row.registryKey, `pack:menagerie:${row.slug}`);
  assert.equal(row.reconstruction, 'same-publication-flattened-severed-limbs-table');
  assert.equal(row.section, 'traits');
  assert.equal(row.mode, 'join');
  assert.deepEqual(row.fragments.map(value => value.name), ['Severed Limbs', '1-4: Arm', '5-6: Head']);
  assert.ok(row.fragments.every(value => value.engine === 'text'));
  assert.deepEqual(row.requires, []);
  assert.equal(hash(JSON.stringify(row.requires)), row.requiresSha256);
  assert.equal(row.rawTrigger.desc, row.fragments[0].desc);
  assert.equal(row.rawTrigger.name, row.fragments[0].name);
  assert.equal(row.sourceWitness.url, `https://a5e.tools/node/${node}`);
  assert.equal(row.sourceWitness.publication, row.sourceTitle);
  assert.equal(row.sourceWitness.license, 'OGL-1.0a');
  assert.deepEqual(row.sourceWitness.identity, { armor_class, hit_points, strength: 18, dexterity: 12, constitution: 20, intelligence: 8, wisdom: 12, charisma: 8 });
  assert.equal(row.english, row.sourceWitness.english);
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(row.sourceWitness.englishSha256, row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.equal(row.russianName, row.approvedRussianParent.name);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(row.variants.map(value => value.index), ['1–4', '5–6']);
  assert.deepEqual(row.variants.map(value => value.englishTitle), ['Arm', 'Head']);
  assert.deepEqual(row.variants.map(value => value.russianTitle), ['Рука', 'Голова']);
  for (const [index, variant] of row.variants.entries()) {
    assert.equal(variant.english, row.fragments[index + 1].desc);
    assert.equal(variant.russian, row.approvedRussianOutcomes[index].desc);
    assert.deepEqual(ruleQuantities(variant.russian), ruleQuantities(variant.english));
  }
  for (const locale of ['english', 'russian']) {
    const blocks = parseRulesBlocks(row[locale]);
    assert.equal(blocks.length, 2);
    assert.equal(blocks[0].kind, 'paragraph');
    assert.equal(blocks[1].kind, 'table');
    assert.equal(blocks[1].rows.length, 4);
    const parent = locale === 'english' ? row.fragments[0].desc : row.approvedRussianParent.desc;
    assert.ok(row[locale].startsWith(parent + '\n\n'));
    assert.equal(row[locale].split(parent).length - 1, 1);
    const cells = blocks[1].rows.slice(2).map(line => line.split('|').slice(1, -1).map(value => value.trim()));
    assert.deepEqual(cells.map(value => value.length), [2, 2]);
    for (const [index, variant] of row.variants.entries()) {
      assert.equal(cells[index][0], variant.index);
      assert.equal(cells[index][1], `**${variant[locale + 'Title']}.** ${variant[locale]}`);
      assert.equal(row[locale].split(variant[locale]).length - 1, 1);
    }
  }
  assert.deepEqual(repair, { id: row.id, sourceName: row.name, sourceDocument: row.sourceTitle, section: 'traits', fragments: row.fragments, translation: { name: row.russianName, desc: row.russian } });
}
