import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {entryOptions} from '../../src/lib/dm/ability-entries.ts';
import {normalizedPublishedAbility, publishedOptionLineBreaks} from '../../src/lib/i18n/published-ability-normalization.ts';

const hash = text => createHash('sha256').update(text).digest('hex');

export function assertNativeOptionLabels(review, catalog) {
  assert.equal(review.publicPackSha256, 'f5538c67290b5b63dba2ace3d3de4b9f7776446aa917228785cd471c541c756c');
  const expected = new Map();
  let labels = 0;
  for (const row of review.entries) {
    const owner = catalog[row.registryKey];
    assert.ok(owner);
    assert.equal(owner.sourceName, row.sourceName);
    assert.equal(owner.sourceDocument, row.sourceDocument);
    const parent = owner.abilities[row.parentKey];
    assert.ok(parent);
    const boundary = row.parentKey.indexOf('\0');
    assert.equal(row.parentKey.slice(boundary + 1), row.english);
    assert.equal(parent.desc, row.russian);
    assert.equal(hash(row.english), row.sourceSha256);
    assert.equal(hash(row.russian), row.russianParentSha256);
    const normalized = normalizedPublishedAbility(owner, row.parentKey);
    if (row.normalizedSource) assert.deepEqual(row.normalizedSource, normalized);
    const baseSource = row.normalizedSource ?? {name:row.parentKey.slice(0, boundary), desc:row.english};
    if (row.formattingSource) assert.deepEqual(row.formattingSource, {...baseSource,desc:publishedOptionLineBreaks(baseSource.desc)});
    const source = row.formattingSource ?? baseSource;
    assert.deepEqual(entryOptions(source.desc), row.sourceOptions);
    assert.deepEqual(Object.keys(row.labels), row.sourceOptions.map(option => option.name));
    assert.equal(row.labelAnchors.length, row.sourceOptions.length);
    let position = -1;
    row.sourceOptions.forEach((option, index) => {
      const label = row.labels[option.name], anchor = row.labelAnchors[index];
      assert.match(label, /[А-Яа-яЁё]/);
      assert.doesNotMatch(label, /[A-Za-z]/);
      assert.ok(anchor.includes(label));
      const next = row.russian.indexOf(anchor);
      assert.ok(next > position, row.registryKey + ': exact ordered parent heading');
      position = next;
      labels++;
    });
    const byParent = expected.get(row.registryKey) ?? {};
    assert.ok(!Object.hasOwn(byParent, row.parentKey));
    byParent[row.parentKey] = row.labels;
    expected.set(row.registryKey, byParent);
  }
  for (const [key, owner] of Object.entries(catalog)) {
    assert.deepEqual(owner.optionNames, expected.get(key), key + ': only explicitly reviewed source options');
  }
  assert.deepEqual(review.counts, {parents:review.entries.length, labels});
  return review.counts;
}
