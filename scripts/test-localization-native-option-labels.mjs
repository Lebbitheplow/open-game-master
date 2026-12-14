import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {register} from 'node:module';
register('./lib/register-alias.mjs', import.meta.url);
const {assertNativeOptionLabels} = await import('./lib/localization-native-options.mjs');
const read = file => JSON.parse(fs.readFileSync(new URL('../' + file, import.meta.url)));
const review = read('docs/localization/upgrades/v0.45.0/native-option-labels-review.json');
const catalog = read('src/lib/i18n/printed-abilities-ru.json');
assert.deepEqual(assertNativeOptionLabels(review, catalog), {parents:51,labels:124});
assert.equal(review.previous44EntriesSha256, 'bf6fadfe79962640d725937e7a5490f5a775456995a44771b76e3ba4ae57f720');
assert.equal(createHash('sha256').update(JSON.stringify(review.entries.slice(0,44))).digest('hex'), review.previous44EntriesSha256);
let negativeProofs = 0;
for (const edit of [
  r => { delete r.entries[0].labels['Fire Breath']; },
  r => { r.entries[0].labels['Fire Breath'] = 'Моя способность'; },
  r => { r.entries[0].labels['Fire Breath'] = 'Усыпляющее дыхание'; },
  r => { r.entries[0].sourceName = 'My own creature'; },
  r => { r.entries[0].sourceDocument = 'My own book'; },
  r => { r.entries[0].sourceOptions[0].desc += ' My new rule.'; },
  r => { r.entries[0].labelAnchors.reverse(); },
  r => { r.entries.pop(); },
  r => { delete r.entries[44].formattingSource; },
  r => { r.entries[44].formattingSource.desc += ' An invented rule.'; },
]) {
  const changed = structuredClone(review);
  edit(changed);
  assert.throws(() => assertNativeOptionLabels(changed, catalog));
  negativeProofs++;
}
const changed = {...catalog, [review.entries[0].registryKey]:{...catalog[review.entries[0].registryKey],optionNames:{}}};
assert.throws(() => assertNativeOptionLabels(review, changed));negativeProofs++;
console.log(JSON.stringify({parents:51,labels:124,negativeProofs,approvedProseReused:true,canonicalDataChanged:0}));
