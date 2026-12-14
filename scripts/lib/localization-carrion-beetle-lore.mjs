import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const hash = value => createHash('sha256').update(value).digest('hex');

// The foreign heading in the same 2023 export establishes the owner. This
// is a closed display recovery, never a guess about an empty description.
export function assertCarrionBeetleLore(review, registry, printed) {
  assert.equal(review.entries.length, 1);
  assert.deepEqual(review.counts, {fields:1, creatures:1, publications:1, foreignOwnerTexts:1});
  const [row] = review.entries;
  assert.equal(row.registryKey, 'tob-2023:carrionbeetle-tob1-2023');
  assert.equal(row.name, 'Carrion Beetle');
  assert.equal(row.document, 'tob-2023');
  assert.equal(row.slug, 'carrionbeetle-tob1-2023');
  assert.equal(row.origin.slug, 'cambium-tob1-2023');
  assert.equal(row.origin.document, row.document);
  assert.equal(row.origin.heading, row.name);
  assert.equal(row.origin.section, 'bonus_actions');
  assert.equal(row.origin.fragment.name, 'Phlegmatic Flux');
  assert.equal(row.origin.mechanicEnglish, 'The target is poisoned for 1 minute.');
  const parts = row.origin.fragment.desc.split('\n\nCarrion Beetle\n\n');
  assert.equal(parts.length, 2);
  assert.equal(parts[0].trim(), row.origin.mechanicEnglish);
  assert.equal(parts[1].trim(), row.english);
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.doesNotMatch(row.russian, /[A-Za-z]{2,}|\d/);
  assert.equal(row.sourceRecovery.description, 'False');
  assert.equal(row.sourceRecovery.reader, 'False');
  assert.equal(Object.keys(row.sourceRecovery.fields).length, 14);
  for (const [field, value] of Object.entries(row.sourceRecovery.fields)) assert.deepEqual(value, row.canonicalEntry.data[field]);
  assert.equal(row.canonicalEntry.data.desc, 'False');
  assert.equal(row.canonicalEntry.documentSlug, row.document);
  assert.equal(row.canonicalEntry.name, row.name);
  assert.equal(row.origin.canonicalEntry.documentSlug, row.document);
  assert.deepEqual(row.origin.canonicalEntry.data.bonus_actions.find(value=>value.name==='Phlegmatic Flux'), row.origin.fragment);
  assert.deepEqual(registry[row.registryKey], {sourceName:row.name, documentSlug:row.document, slug:row.slug, english:row.english, russian:row.russian, sourceRecovery:row.sourceRecovery});
  const previous = {...registry}; delete previous[row.registryKey];
  assert.equal(Object.keys(previous).length, 733);
  assert.equal(hash(JSON.stringify(previous)), review.previous733BindingsSha256);
  const donor = Object.values(printed).filter(owner=>owner.sourceName==='Cambium'&&owner.sourceDocument==='Tome of Beasts 2023');
  assert.equal(donor.length, 1);
  const rules = Object.entries(donor[0].abilities).filter(([key])=>key.startsWith('Phlegmatic Flux\0'));
  assert.equal(rules.length, 1);
  assert.deepEqual(rules[0][1], {name:'Флегматический сдвиг', desc:'Цель отравлена на 1 минуту.'});
  return {fields:1, previousBindings:733, guardFields:14, donorMechanicUnchanged:true};
}
