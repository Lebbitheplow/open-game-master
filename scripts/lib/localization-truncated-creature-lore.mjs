import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {normalizeRulesText, parseRulesBlocks} from '../../src/lib/help/rules-text.ts';
import {ruleQuantities} from './localization-rule-quantities.mjs';
import {assertCreatureLoreNeeds} from './localization-creature-lore-expansion.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');
const guardKeys = ['name','armor_class','hit_points','strength','dexterity','constitution','intelligence','wisdom','charisma','special_abilities','actions','bonus_actions','reactions','legendary_actions'];
const statKeys = ['armor_class','hit_points','challenge_rating','strength','dexterity','constitution','intelligence','wisdom','charisma'];
const normalizedPrefix = value => value.replace(/[_*\\]/g, '').replace(/\s+/g, ' ').trim();
const structured2016Keys = new Set(['tob:monolith-footman','tob:doppelrat','tob:vine-lord','tob:mavka','tob:valkyrie','tob:clurichaun']);
const structured2016Url = 'https://raw.githubusercontent.com/TheGiddyLimit/homebrew/master/creature/Kobold%20Press%3B%20Tome%20of%20Beasts.json';
const excluded2016Sections = {'tob:doppelrat':['Running Doppelrats'], 'tob:mavka':['Mavkas in Midgard'], 'tob:vine-lord':['Vine Lords in Midgard']};

// Render only the reviewed monster-description nodes. Images and setting
// sidebars are not imported from the separate 2016 transcription.
export function truncatedLoreStructured2016Text(entries) {
  function render(node) {
    if (typeof node === 'string') {
      assert.doesNotMatch(node.replace(/\{@(?:i|spell|creature) [^{}]+\}/g, ''), /\{@/);
      return [node.replace(/\{@(i|spell|creature) ([^{}]+)\}/g, (_, tag, text) => tag === 'i' ? '_' + text + '_' : text.split('|')[2] ?? text.split('|')[0])];
    }
    assert.equal(node.type, 'entries');
    const parts = node.entries.flatMap(render);
    if (node.name) parts[0] = '**' + node.name.replace(/\.$/, '') + '.** ' + parts[0];
    return parts;
  }
  return entries.flatMap(render).join('\n\n');
}
const blockText = block => block.kind === 'list' ? block.items.join('\n') : block.kind === 'table' ? block.rows.join('\n') : block.text;
const structureRepairs = {'tob2:kaveph': {
  kind:'restore-exact-split-plateau-of-leng-name', fragment:'the\n\n**Plateau of Leng.**', replacement:'the Plateau of Leng.',
  reason:'The public English source splits one place name across paragraphs and treats its final words as a bold lead-in. Joining this exact Kaveph boundary preserves every word and restores its sentence; canonical source data is untouched.'
}, 'tob2:thrummren': {
  kind:'restore-exact-split-upper-planes-name', fragment:'the\n\n**Upper Planes.**', replacement:'the Upper Planes.',
  reason:'The public English source splits one plane-group name across paragraphs. Joining this exact Thrummren boundary preserves every word and restores its sentence; canonical source data is untouched.'
}};

export function truncatedLoreStructureRepair(registryKey) {
  return structureRepairs[registryKey];
}

const lunarKeys = new Set(['tob2:greater-lunarchidna', 'tob2:lesser-lunarchidna', 'tob2:transcendent-lunarchida']);
const lunarTable = '| Moon Phase | Statistics |\n| --- | --- |\n| Daytime, new, or crescent moon | Lesser lunarchidna |\n| Quarter or half moon | Greater lunarchidna |\n| Gibbous or full moon | Transcendent lunarchidna |';

// Only this identified table lost its cell separators in the pinned source.
// Compare the flattened cells to its original prefix without changing the table.
export function truncatedLorePrefixRecovery(registryKey, original, english) {
  if (!lunarKeys.has(registryKey)) return undefined;
  assert.equal(english.split(lunarTable).length, 2);
  const cells = lunarTable.split('\n').filter(line => !line.includes('---')).flatMap(line => line.slice(1, -1).split('|').map(cell => cell.trim()));
  assert.ok(normalizedPrefix(english.replace(lunarTable, cells.join('\n\n'))).startsWith(normalizedPrefix(original.slice(0, -'Open Game License'.length))));
  return {kind:'restore-exact-flattened-lunarchidna-table', sourceTable:lunarTable, sourceTableShape:[4,2],
    reason:'The original description ends after the first data cell of this exact table, with cells flattened into paragraphs. All known words and all recovered cells are retained; creature ids and phase-dependent statistics are unchanged.'};
}

export function truncatedLoreSourceUrl(registryKey) {
  if (structured2016Keys.has(registryKey)) return structured2016Url;
  const slug = registryKey === 'tob2:transcendent-lunarchida' ? 'transcendent-lunarchidna' : registryKey.slice(registryKey.indexOf(':') + 1);
  return 'https://kpogl.wikidot.com/monster:' + slug;
}

export function assertTruncatedCreatureLore(review, registry) {
  assert.equal(review.publicPackSha256, 'f5538c67290b5b63dba2ace3d3de4b9f7776446aa917228785cd471c541c756c');
  assert.equal(new Set(review.entries.map(row => row.registryKey)).size, review.entries.length);
  assert.deepEqual(review.counts, {fields:review.entries.length, creatures:review.entries.length,
    uniqueDefinitions:new Set(review.entries.map(row => row.english)).size, publications:new Set(review.entries.map(row => row.document)).size});
  let explicitNeedClauses = 0, restoredSourceBoundaries = 0;
  for (const row of review.entries) {
    const witness = row.witness, recovery = row.sourceRecovery, canonical = row.canonicalEntry;
    assert.ok(['tob','tob2'].includes(row.document));
    assert.equal(row.registryKey, row.document + ':' + row.slug);
    assert.equal(row.sourceTitle, review.documents[row.document].title);
    assert.equal(row.sourceSha256, hash(row.english));
    assert.equal(row.russianSha256, hash(row.russian));
    assert.equal(row.originalSha256, hash(row.originalEnglish));
    assert.ok(row.originalEnglish.endsWith('Open Game License'));
    assert.doesNotMatch(row.english, /Open Game License/);
    assert.doesNotMatch(row.russian, /[A-Za-z]{3,}/);
    assert.equal(witness.recoveredEnglish, row.english);
    assert.equal(witness.originalEnglish, row.originalEnglish);
    assert.equal(witness.originalSha256, row.originalSha256);
    assert.equal(witness.slug, row.slug);
    assert.equal(witness.document, row.document);
    assert.equal(witness.name, row.name);
    assert.equal(witness.statblockTitle, row.name);
    assert.equal(witness.approved, true);
    assert.equal(witness.readyForManualReview, true);
    assert.equal(witness.publicationMatches, true);
    const structured2016 = structured2016Keys.has(row.registryKey);
    const prefixRecovery = truncatedLorePrefixRecovery(row.registryKey, row.originalEnglish, row.english);
    if (prefixRecovery) {
      assert.deepEqual(row.sourcePrefixRecovery, prefixRecovery);
      assert.equal(witness.originalPrefixMatches, false);
      assert.deepEqual(witness.sourceTableShapes, [[4,2]]);
    } else {
      assert.equal(row.sourcePrefixRecovery, undefined);
      assert.equal(witness.originalPrefixMatches, true);
      const fold = value => normalizedPrefix(value).replace(/’/g, "'");
      const normalize = structured2016 ? fold : normalizedPrefix;
      assert.ok(normalize(row.english).startsWith(normalize(row.originalEnglish.slice(0, -'Open Game License'.length))));
    }
    if (structured2016) {
      assert.equal(witness.kind, 'same-edition-structured-2016');
      assert.equal(witness.publicationSource, 'ToB');
      assert.equal(witness.publicationMetadata.full, 'Tome of Beasts');
      assert.equal(witness.publicationMetadata.json, 'ToB');
      assert.equal(witness.publicationMetadata.url, 'https://koboldpress.com/kpstore/product/tome-of-beasts-for-5th-edition/');
      assert.equal(witness.prefixComparison, 'literal-prefix-with-apostrophe-typography-only');
      assert.equal(truncatedLoreStructured2016Text(witness.fluffEntries), row.english);
      assert.deepEqual(witness.excludedSections.map(section => section.heading), excluded2016Sections[row.registryKey] ?? []);
      for (const section of witness.excludedSections) {
        assert.match(section.sha256, /^[a-f0-9]{64}$/);
        assert.equal(section.reason, 'Separate setting or GM sidebar outside the canonical monster-description field; not imported.');
        assert.ok(!row.english.includes(section.heading));
      }
      assert.ok(witness.licenseLinks.includes('https://open5e.com/sources/tob'));
    } else {
      assert.equal(witness.kind, undefined);
      assert.ok(witness.publicationTags.includes(row.document === 'tob2' ? 'tome-of-beasts-2' : 'tome-of-beasts'));
      assert.ok(witness.licenseLinks.includes('https://kpogl.wikidot.com/legal:ogl'));
    }
    assert.equal(witness.url, truncatedLoreSourceUrl(row.registryKey));
    assert.equal(witness.resolvedUrl, witness.url);
    assert.match(witness.responseSha256, /^[a-f0-9]{64}$/);
    assert.equal(witness.matchedStatFields.length, 9);
    assert.deepEqual(witness.mismatchedStatFields, []);
    for (const key of statKeys) {
      assert.equal(String(witness.sourceStats[key]), String(canonical.data[key]), row.slug + ': ' + key);
      assert.equal(String(witness.canonicalStats[key]), String(canonical.data[key]));
    }
    assert.equal(canonical.source, 'open5e');
    assert.equal(canonical.slug, row.slug);
    assert.equal(canonical.name, row.name);
    assert.equal(canonical.documentSlug, row.document);
    assert.equal(canonical.data.desc, row.originalEnglish);
    assert.equal(recovery.description, row.originalEnglish);
    assert.deepEqual(Object.keys(recovery.fields), guardKeys);
    for (const key of guardKeys) {
      assert.ok(Object.hasOwn(canonical.data, key));
      assert.deepEqual(recovery.fields[key], canonical.data[key]);
    }
    const additionalReaders = [...new Set([row.originalEnglish, normalizeRulesText(row.originalEnglish)])].filter(text => text !== recovery.reader);
    assert.deepEqual(recovery.additionalReaders ?? [], additionalReaders);
    assert.deepEqual(registry[row.registryKey], {sourceName:row.name, documentSlug:row.document, slug:row.slug,
      english:row.english, russian:row.russian, sourceRecovery:recovery});
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
    const repair = truncatedLoreStructureRepair(row.registryKey);
    if (repair) {
      assert.deepEqual(row.sourceStructureRepair, repair);
      assert.equal(row.english.split(repair.fragment).length, 2);
      assert.equal(row.displayStructureSource, row.english.replace(repair.fragment, repair.replacement));
      if (row.slug === 'kaveph') assert.match(row.russian, /из безсветных подземелий Плато Ленг\./);
      if (row.slug === 'thrummren') assert.match(row.russian, /по обширным областям Верхних планов\./);
      restoredSourceBoundaries++;
    } else {
      assert.equal(row.sourceStructureRepair, undefined);
      assert.equal(row.displayStructureSource, undefined);
    }
    const before = parseRulesBlocks(row.displayStructureSource ?? row.english), after = parseRulesBlocks(row.russian);
    assert.deepEqual(after.map(block => block.kind), before.map(block => block.kind), row.slug);
    before.forEach((block, index) => {
      assert.deepEqual(ruleQuantities(blockText(block)), ruleQuantities(blockText(after[index])), row.slug + ':paragraph' + index);
      explicitNeedClauses += assertCreatureLoreNeeds(blockText(block), blockText(after[index]), row.slug);
      if (block.kind === 'table') {
        const cells = table => table.rows.map(line => line.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).length);
        assert.deepEqual(cells(block), cells(after[index]), row.slug + ':table cells');
      }
    });
  }
  return {explicitNeedClauses, restoredSourceBoundaries};
}
