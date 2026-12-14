import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseRulesBlocks } from '../../src/lib/help/rules-text.ts';
import { ruleQuantities } from './localization-rule-quantities.mjs';
const hash = text => createHash('sha256').update(text).digest('hex');
const norm = text => text.replace(/\s+/g, ' ').trim();
const expected = {
  'tob:cambium:humors-source-recovery': ['actions', 3, 'Tome of Beasts', '86df0960fcf0193f2d88907efa3016f582bcb6a400c8c280aa6994a4cd4d87eb', 'b6b7a4e1e22f4c2de14a9ae9a465b5b41d84b889063abb38f79ee8939e63f5c1', '16e811c6ba2f9ed47c5626698641a333ea10f28e087b6faa18abeaf5b865c8ad', '3504ceeb90f6a2f09202655b49fba7530c6f1b082819c8373d9d63b7012e11f4'],
  'tob-2023:cambium-tob1-2023:humors-source-recovery': ['bonus', 1, 'Tome of Beasts 2023', '95d20090e780cc9757b20d1147463653e2095562883f40d4df1cf4958c4f03a7', 'dcb8cc908e6c516542b2d63f81a6d8d571c0969c42aaf5c7d8cdf7421d7df057', '065956b6a915d3e7bc11cc396226a0c455a3ee1796061969787c45014d03d6fc', '894d4548f92b86706219dd04d513ac5342ca5286ab229b25d9d2298d80cd8620'],
};
const shortNames = ['Sanguine Flux', 'Choleric Flux', 'Melancholic Flux', 'Phlegmatic Flux'];
const russianNames = ['Сангвинический сдвиг', 'Холерический сдвиг', 'Меланхолический сдвиг', 'Флегматический сдвиг'];

// Full rules survive in the raw name, although the printed name stops at
// 80 characters. Compare quantities with every original rule-bearing field.
export function assertCambiumHumors(review, runtimeRepairs) {
  assert.deepEqual(review.counts, { fields: 17, canonicalFields: 13, creatures: 2, publications: 2, completePublishedAbilities: 5, legacyProjectionBindings: 12, restoredChoiceGroups: 2, restoredChoiceItems: 8, rawNameAliases: 2, sourceRepairs: 3 });
  assert.equal(review.entries.length, 17); assert.equal(review.groups.length, 2); assert.equal(review.repairs.length, 3);
  assert.equal(new Set(review.entries.map(row => `${row.registryKey}\0${row.ability}\0${row.english}`)).size, 17);
  const byGroup = new Map();
  for (const group of review.groups) {
    const proof = expected[group.id]; assert.ok(proof);
    assert.deepEqual([group.section, group.start, group.sourceTitle], proof.slice(0, 3));
    assert.equal(group.name, 'Cambium'); assert.equal(group.registryKey, `pack:${group.document}:${group.slug}`);
    for (const [field, index] of [['canonicalFragments', 3], ['canonicalRawRows', 4], ['canonicalRequirements', 5]]) assert.equal(hash(JSON.stringify(group[field])), proof[index]);
    assert.equal(group.canonicalFragmentsSha256, proof[3]); assert.equal(group.rawRowsSha256, proof[4]); assert.equal(group.requirementsSha256, proof[5]);
    assert.equal(hash(group.english), proof[6]); assert.equal(group.sourceSha256, proof[6]);
    assert.equal(group.canonicalFragments.length, 5); assert.equal(group.sourceOptions.length, 4);
    assert.deepEqual(group.sourceOptions.map(row => row.shortName), shortNames);
    assert.deepEqual(group.sourceOptions.map(row => row.russianName), russianNames);
    assert.deepEqual(group.fragments, group.canonicalFragments.map((row, index) => ({ ...row, ...(group.canonicalRawRows[index].name.trim() !== row.name ? { savedName: group.canonicalRawRows[index].name.trim() } : {}), ...(row.name.trim() !== row.name ? { savedNames: [row.name.trim()] } : {}) })));
    const englishOptions = [];
    for (let index = 0; index < 4; index++) {
      const option = group.sourceOptions[index], raw = group.canonicalRawRows[index + 1], printed = group.canonicalFragments[index + 1];
      assert.deepEqual(option.canonical, printed); assert.equal(option.rawName, raw.name); assert.equal(option.rawDesc, raw.desc);
      assert.equal(printed.name, raw.name.trim().slice(0, 80)); assert.equal(printed.desc, norm(raw.desc));
      assert.equal(option.shortName, raw.name.split(':')[0].trim());
      let desc = norm(raw.desc);
      if (group.document === 'tob-2023' && index === 3) {
        const boundary = '\n\n\nCarrion Beetle\n\n', parts = raw.desc.split(boundary), cleanup = group.sourceCleanup;
        assert.equal(parts.length, 2); assert.equal(parts[0], 'The target is poisoned for 1 minute.');
        assert.equal(cleanup.rawBoundary, boundary); assert.equal(cleanup.sourceHeading, 'Carrion Beetle');
        assert.equal(cleanup.nextCreatureSlug, 'carrionbeetle-tob1-2023'); assert.equal(cleanup.nextCreatureDocument, 'Tome of Beasts 2023');
        assert.equal(cleanup.removedSuffix, desc.slice(norm(parts[0]).length)); assert.equal(cleanup.removedTextSha256, hash(parts[1]));
        desc = norm(parts[0]);
      }
      const heading = raw.name.includes(':') ? raw.name.slice(raw.name.indexOf(':') + 1).trim() : '';
      assert.equal(option.headingRule, heading); assert.equal(option.repeatedHeading, Boolean(heading && desc.startsWith(heading)));
      const english = option.shortName + '. ' + (heading && !option.repeatedHeading ? heading.replace(/\.$/, '') + '. ' : '') + desc;
      assert.equal(option.englishRule, english); assert.deepEqual(ruleQuantities(option.russianBody), ruleQuantities(english)); englishOptions.push(english);
    }
    assert.equal(group.english, group.canonicalFragments[0].desc + '\n\n' + englishOptions.join('\n\n'));
    const parts = parseRulesBlocks(group.russian); assert.deepEqual(parts.map(row => row.kind), ['paragraph', 'list']); assert.equal(parts[1].items.length, 4);
    for (let index = 0; index < 4; index++) assert.equal(parts[1].items[index], `${russianNames[index]}. ${group.sourceOptions[index].russianBody}`);
    assert.deepEqual(ruleQuantities(group.russian), ruleQuantities(group.english));
    const baseRepair = { id: group.id, sourceName: group.name, sourceDocument: group.sourceTitle, section: group.section, mode: 'replace', fragments: group.fragments, requires: group.canonicalRequirements, translation: { name: group.russianName, desc: group.russian } };
    assert.deepEqual(review.repairs.find(row => row.id === group.id), baseRepair);
    if (group.sourceCleanup) {
      const fragments = structuredClone(group.fragments); fragments[4].desc = 'The target is poisoned for 1 minute.';
      assert.deepEqual(review.repairs.find(row => row.id === group.id + ':saved-clean-option'), { ...baseRepair, id: group.id + ':saved-clean-option', fragments });
    }
    byGroup.set(group.id, group);
  }
  for (const row of review.entries) {
    assert.equal(hash(row.english), row.sourceSha256); assert.equal(hash(row.russian), row.russianSha256); assert.equal(hash(row.russianName), row.russianNameSha256);
    assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ''), /[A-Za-z]{3,}/);
    if (row.definitionScope === 'complete-exact-published-ability') {
      const group = review.groups.find(group => group.registryKey === row.registryKey); assert.ok(group);
      const matches = group.canonicalRequirements.filter(value => value.fragment.name === row.ability && value.fragment.desc === row.english && value.fragment.engine === row.sourceEngine);
      assert.equal(matches.length, 1); assert.ok([847, 848, 854].includes(row.sourceIndex));
      assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english)); assert.deepEqual(ruleQuantities(row.russianName), ruleQuantities(row.ability)); continue;
    }
    const group = byGroup.get(row.groupId); assert.ok(group); assert.equal(row.registryKey, group.registryKey); assert.equal(row.sourceTitle, group.sourceTitle);
    if (row.definitionScope === 'complete-published-rule-reassembled-from-five-exported-fields') {
      assert.equal(row.ability, group.canonicalFragments[0].name); assert.equal(row.english, group.english); assert.equal(row.russian, group.russian); assert.equal(row.russianName, group.russianName); continue;
    }
    if (row.definitionScope === 'legacy-exported-parent-introduction-not-an-extra-ability') {
      assert.equal(row.ability, group.canonicalFragments[0].name); assert.equal(row.english, group.canonicalFragments[0].desc); assert.equal(row.russian, parseRulesBlocks(group.russian)[0].text); assert.equal(row.russianName, group.russianName);
      assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english)); continue;
    }
    assert.ok(['legacy-exported-option-fragment-not-an-extra-ability', 'canonical-raw-name-alias-before-print-cap-not-an-extra-ability'].includes(row.definitionScope));
    const option = group.sourceOptions[row.optionIndex]; assert.ok(option);
    assert.equal(row.ability, row.definitionScope.startsWith('canonical-raw') ? option.rawName.trim() : option.canonical.name);
    assert.equal(row.english, option.canonical.desc); assert.equal(row.russian, option.russianBody); assert.equal(row.russianName, option.russianName); assert.equal(row.completeEnglishDefinition, option.englishRule);
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.completeEnglishDefinition)); assert.equal(row.sourceEngine, option.canonical.engine);
  }
  assert.deepEqual(runtimeRepairs.filter(row => row.id.includes(':humors-source-recovery')), review.repairs);
}
