import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { register } from 'node:module';
import { assertBloodHagOptions } from './lib/localization-blood-hag-options.mjs';
register('./lib/register-alias.mjs', import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const { printedBlockDisplay } = await import('../src/lib/i18n/printed-ability-display-logic.ts');
const { normalizePrintedBlock, printedBlockOf } = await import('../src/lib/bestiary/printed-block.ts');
const { translate } = await import('../src/lib/i18n/translate.ts');
const { abilityDisplayName } = await import('../src/lib/i18n/game-terms-logic.ts');
const read = file => JSON.parse(fs.readFileSync(new URL('../' + file, import.meta.url)));
const hash = text => createHash('sha256').update(text).digest('hex');
const review = read('docs/localization/upgrades/v0.44.1/blood-hag-options-review.json');
const parent = review.entries[0];
const repair = read('src/lib/i18n/printed-source-repairs-ru.json').find(row => row.id === parent.id);
const registry = read('src/lib/i18n/printed-abilities-ru.json');
assertBloodHagOptions(review, repair);
const block = { source: { name: parent.name, document: parent.sourceTitle }, traits: [], actions: [...parent.canonicalRequirements.slice(0, 3).map(row => structuredClone(row.fragment)), ...structuredClone(parent.fragments), structuredClone(parent.canonicalRequirements[3].fragment)], bonus: [], reactions: [], legendary: [] };
const frozen = JSON.stringify(block);
const shown = printedBlockDisplay(block, 'ru');
assert.equal(block.actions.length, 9);
assert.equal(shown.actions.length, 5);
assert.deepEqual(shown.actions[3], { name: parent.russianName, desc: parent.russian, engine: 'runs' });
assert.equal(shown.actions[4].name, 'Сдирание лица', 'The already approved 2016 sibling remains visible once');
assert.equal(printedBlockDisplay(normalizePrintedBlock(block), 'ru').actions[3].desc, parent.russian, 'Stored canonical blocks use the same display projection');
assert.equal(JSON.stringify(block), frozen);
for (const locale of ['en', 'fr', 'es', 'de', 'zh']) assert.strictEqual(printedBlockDisplay(block, locale), block);
let legacyBindings = 0;
for (const row of review.entries) {
  assert.deepEqual(registry[row.registryKey].abilities[row.ability + '\0' + row.english], { name: row.russianName, desc: row.russian });
  const saved = { ...block, actions: [{ name: row.ability, desc: row.english, engine: row.sourceEngine }] };
  assert.deepEqual(printedBlockDisplay(saved, 'ru').actions[0], { name: row.russianName, desc: row.russian, engine: row.sourceEngine });
  if (row.ability.match(/^\d$/)) {
    assert.equal(translate('ru', row.ability), row.ability);
    assert.equal(abilityDisplayName(row.ability, 'ru'), row.ability, 'A numeric command must not acquire an unrelated global name');
  }
  legacyBindings++;
}
let negativeSourceCases = 0;
const refused = candidate => {
  const before = JSON.stringify(candidate);
  assert.ok(!printedBlockDisplay(candidate, 'ru').actions.some(row => row.desc === parent.russian));
  assert.equal(JSON.stringify(candidate), before);
  negativeSourceCases++;
};
for (let index = 0; index < block.actions.length; index++) {
  for (const field of ['name', 'desc', 'engine']) {
    const changed = structuredClone(block);
    const row = changed.actions[index];
    row[field] = field === 'engine' ? row.engine === 'runs' ? 'text' : 'runs' : row[field] + ' Authored edit.';
    refused(changed);
  }
  const missing = structuredClone(block); missing.actions.splice(index, 1); refused(missing);
  const duplicate = structuredClone(block); duplicate.actions.push(structuredClone(block.actions[index])); refused(duplicate);
}
for (const source of [undefined, { name: 'Captain_Willow', document: parent.sourceTitle }, { name: parent.name, document: 'Tome of Beasts 2023' }, { name: parent.name, document: 'My notebook' }]) refused({ ...block, source });
const reordered = structuredClone(block); [reordered.actions[4], reordered.actions[5]] = [reordered.actions[5], reordered.actions[4]]; refused(reordered);
const authored = { name: 'Captain_Willow', desc: 'My own rule · Авторское правило.', engine: 'runs' };
const withAuthored = { ...block, actions: [...block.actions, authored] };
assert.strictEqual(printedBlockDisplay(withAuthored, 'ru').actions.at(-1), authored, 'An additional authored action survives the display join');
let negativeReceipts = 0;
for (const mutate of [
  value => { value.entries[0].document = 'tob-2023'; },
  value => { value.entries[0].fragments[4].engine = 'text'; },
  value => { value.entries[0].canonicalRequirements[0].fragment.desc += ' Changed.'; },
  value => { value.entries[0].russian = value.entries[0].russian.replaceAll('\n', ' '); },
  value => { value.entries[0].russian += ' 99'; },
  value => { value.entries[2].ability = 'My own number'; },
]) { const changed = structuredClone(review); mutate(changed); assert.throws(() => assertBloodHagOptions(changed, repair)); negativeReceipts++; }
let liveSource = false;
if (process.env.OGM_UPGRADE_PUBLIC_FIXTURE) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(process.env.OGM_UPGRADE_PUBLIC_FIXTURE));
  assert.equal(hash(fs.readFileSync(process.env.CONTENT_DB_PATH)), review.publicPackSha256);
  const { getEntryDetail } = await import('../src/lib/content/index.ts');
  const entry = getEntryDetail('monsters', 'blood-hag');
  const before = JSON.stringify(entry);
  const actual = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
  actual.source = { name: entry.name, document: entry.document };
  assert.deepEqual(actual.actions, block.actions);
  assert.equal(printedBlockDisplay(actual, 'ru').actions[3].desc, parent.russian);
  assert.equal(JSON.stringify(entry), before);
  assert.equal(hash(fs.readFileSync(process.env.CONTENT_DB_PATH)), review.publicPackSha256);
  liveSource = true;
}
console.log(JSON.stringify({ completePublishedRules: 1, exactBindings: legacyBindings, numberedLegacyEffects: 4, negativeSourceCases, negativeReceipts, liveSource, allCanonicalActionsAndCommandsUnchanged: true, foreignLocalesUnchanged: 5 }));
