import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { register } from 'node:module';
import { assertBroodmotherRecovery } from './lib/localization-broodmother-recovery.mjs';
register('./lib/register-alias.mjs', import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const { printedBlockDisplay } = await import('../src/lib/i18n/printed-ability-display-logic.ts');
const { normalizePrintedBlock, printedBlockOf } = await import('../src/lib/bestiary/printed-block.ts');
const read = file => JSON.parse(fs.readFileSync(new URL('../' + file, import.meta.url)));
const hash = text => createHash('sha256').update(text).digest('hex');
const review = read('docs/localization/upgrades/v0.44.1/broodmother-published-recovery-review.json');
assert.equal(review.entries.length, 1);
const row = review.entries[0];
const repair = read('src/lib/i18n/printed-source-repairs-ru.json').find(value => value.id === row.id);
assertBroodmotherRecovery(row, repair);
const base = { source: { name: row.name, document: row.sourceTitle }, traits: [], actions: [...row.canonicalRequirements.filter(value => value.section === 'actions').map(value => structuredClone(value.fragment)), structuredClone(row.canonicalFragment)], bonus: [], reactions: row.canonicalRequirements.filter(value => value.section === 'reactions').map(value => structuredClone(value.fragment)), legendary: [] };
const before = JSON.stringify(base), displayed = printedBlockDisplay(base, 'ru');
assert.equal(displayed.actions.length, 4);
assert.deepEqual(displayed.actions[3], { name: row.russianName, desc: row.russian, engine: row.sourceEngine });
assert.equal(printedBlockDisplay(normalizePrintedBlock(base), 'ru').actions[3].desc, row.russian, 'Existing full saved source snapshots use the same guarded recovery');
assert.equal(JSON.stringify(base), before);
for (const locale of ['en', 'fr', 'es', 'de', 'zh']) assert.strictEqual(printedBlockDisplay(base, locale), base);
const registry = read('src/lib/i18n/printed-abilities-ru.json');
assert.deepEqual(registry[row.registryKey].abilities[row.ability + '\0' + row.english], { name: row.russianName, desc: row.russian });
const historicalComplete = { ...base, actions: [{ name: row.ability, desc: row.english, engine: row.sourceEngine }] };
assert.equal(printedBlockDisplay(historicalComplete, 'ru').actions[0].desc, row.russian, 'A saved complete published definition retains its translation');
let negativeCases = 0;
const refuse = block => { const before = JSON.stringify(block); assert.ok(!printedBlockDisplay(block, 'ru').actions.some(value => value.desc === row.russian)); assert.equal(JSON.stringify(block), before); negativeCases++; };
for (const section of ['actions', 'reactions']) for (let index = 0; index < base[section].length; index++) {
  for (const field of ['name', 'desc', 'engine']) { const block = structuredClone(base); block[section][index][field] = field === 'engine' ? block[section][index].engine === 'runs' ? 'text' : 'runs' : block[section][index][field] + ' Authored edit.'; refuse(block); }
  const missing = structuredClone(base); missing[section].splice(index, 1); refuse(missing);
  const duplicate = structuredClone(base); duplicate[section].push(structuredClone(base[section][index])); refuse(duplicate);
}
for (const source of [undefined, { name: 'Captain_Willow', document: row.sourceTitle }, { name: row.name, document: 'Tome of Beasts 2023' }, { name: row.name, document: 'My notebook' }]) refuse({ ...base, source });
refuse({ ...base, actions: [structuredClone(row.canonicalFragment)] });
const sentinel = { name: 'Captain_Willow', desc: 'My authored English rule · Авторское правило.', engine: 'runs' };
assert.strictEqual(printedBlockDisplay({ ...base, actions: [...base.actions, sentinel] }, 'ru').actions.at(-1), sentinel);
let proofNegativeCases = 0;
for (const mutate of [value => { value.slug = 'another-source'; }, value => { value.sourceWitness.license = 'unknown'; }, value => { value.sourceWitness.role = 'publisher-page'; }, value => { value.sourceWitness.identity.hit_points++; }, value => { value.canonicalFragment.desc += ' Edited.'; }, value => { value.canonicalRequirements[0].fragment.name += ' Edited.'; }, value => { value.russian = value.russian.replace('3d6', '2d4'); }, value => { value.russian = value.russian.replace('устным', 'телепатическим'); }, value => { value.english += ' An invented rule.'; }]) { const changed = structuredClone(row); mutate(changed); assert.throws(() => assertBroodmotherRecovery(changed, repair)); proofNegativeCases++; }
let liveSource = false;
if (process.env.OGM_UPGRADE_PUBLIC_FIXTURE) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(process.env.OGM_UPGRADE_PUBLIC_FIXTURE));
  assert.equal(hash(fs.readFileSync(process.env.CONTENT_DB_PATH)), review.publicPackSha256);
  const { getEntryDetail } = await import('../src/lib/content/index.ts');
  const entry = getEntryDetail('monsters', row.slug), before = JSON.stringify(entry);
  for (const [key, value] of Object.entries(row.sourceWitness.identity)) assert.equal(entry.data[key], value);
  const block = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
  block.source = { name: entry.name, document: entry.document };
  assert.deepEqual(block.actions, base.actions); assert.deepEqual(block.reactions, base.reactions);
  assert.equal(printedBlockDisplay(block, 'ru').actions[3].desc, row.russian);
  assert.equal(JSON.stringify(entry), before);
  assert.equal(hash(fs.readFileSync(process.env.CONTENT_DB_PATH)), review.publicPackSha256);
  liveSource = true;
}
console.log(JSON.stringify({ completePublishedRules: 1, recoveredAlternatives: 1, negativeCases, proofNegativeCases, liveSource, canonicalActionsAndSavedDataUnchanged: true, foreignLocalesUnchanged: 5 }));
