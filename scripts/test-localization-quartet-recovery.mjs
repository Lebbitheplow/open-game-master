import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { register } from 'node:module';
import { assertRecoveredQuartet } from './lib/localization-quartet-recovery.mjs';
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ogm-quartet-recovery-'));
process.env.ODM_ENV_FILE = path.join(scratch, 'absent.env');
process.env.SQLITE_DB_PATH = path.join(scratch, 'test.sqlite');
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString('hex');
globalThis.fetch = async () => { throw new Error('Published rule recovery cannot contact a model or service'); };
process.once('exit', () => fs.rmSync(scratch, { recursive: true, force: true }));
register('./lib/register-alias.mjs', import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const { printedBlockDisplay } = await import('../src/lib/i18n/printed-ability-display-logic.ts');
const { printedBlockOf } = await import('../src/lib/bestiary/printed-block.ts');
const read = file => JSON.parse(fs.readFileSync(new URL('../' + file, import.meta.url)));
const hash = text => createHash('sha256').update(text).digest('hex');
const review = read('docs/localization/upgrades/v0.44.1/recovered-published-quartet-review.json');
assert.equal(review.entries.length, 1);
const row = review.entries[0];
const repairs = read('src/lib/i18n/printed-source-repairs-ru.json');
const repair = repairs.find(value => value.id === row.id);
assertRecoveredQuartet(row, repair);
const registry = read('src/lib/i18n/printed-abilities-ru.json');
assert.deepEqual(registry[row.registryKey].abilities[row.ability + '\0' + row.english], { name: row.russianName, desc: row.russian });
const base = { source: { name: row.name, document: row.sourceTitle }, traits: [], actions: [structuredClone(row.canonicalFragment)], bonus: [], reactions: [], legendary: [] };
for (const requirement of row.canonicalRequirements) base[requirement.section].push(structuredClone(requirement.fragment));
const frozen = JSON.stringify(base), translated = printedBlockDisplay(base, 'ru');
assert.equal(translated.actions.length, base.actions.length);
assert.deepEqual(translated.actions[0], { ...row.canonicalFragment, name: row.russianName, desc: row.russian });
assert.equal(translated.actions[0].engine, 'text', 'Recovered prose never becomes an executable action');
assert.equal(JSON.stringify(base), frozen);
for (const locale of ['en', 'fr', 'es', 'de', 'zh']) assert.strictEqual(printedBlockDisplay(base, locale), base);
let protectedCases = 0;
const preserved = block => {
  const before = JSON.stringify(block);
  assert.strictEqual(printedBlockDisplay(block, 'ru').actions[0], block.actions[0], 'No recovery after an authored edit or missing proof');
  assert.equal(JSON.stringify(block), before);
  protectedCases++;
};
for (const field of ['name', 'desc', 'engine']) {
  const block = structuredClone(base);
  block.actions[0][field] = field === 'engine' ? 'runs' : block.actions[0][field] + ' My authored rule.';
  preserved(block);
}
for (const [index, requirement] of row.canonicalRequirements.entries()) {
  const position = row.canonicalRequirements.slice(0, index).filter(value => value.section === requirement.section).length + (requirement.section === 'actions' ? 1 : 0);
  for (const field of ['name', 'desc', 'engine']) {
    const block = structuredClone(base), target = block[requirement.section][position];
    target[field] = field === 'engine' ? target.engine === 'text' ? 'runs' : 'text' : target[field] + ' My authored content.';
    preserved(block);
  }
  const missing = structuredClone(base); missing[requirement.section].splice(position, 1); preserved(missing);
  const duplicate = structuredClone(base); duplicate[requirement.section].push(structuredClone(requirement.fragment)); preserved(duplicate);
}
for (const source of [undefined, { name: 'Captain_Willow', document: row.sourceTitle }, { name: row.name, document: 'My own book' }]) preserved({ ...base, source });
const repeated = structuredClone(base); repeated.actions.push(structuredClone(row.canonicalFragment)); preserved(repeated);
const legacy = { ...base, actions: [{ name: row.ability, desc: row.english, engine: 'text' }] };
const legacyBefore = JSON.stringify(legacy);
assert.equal(printedBlockDisplay(legacy, 'ru').actions[0].desc, row.russian, 'A complete old published snapshot uses the same full translation');
assert.equal(JSON.stringify(legacy), legacyBefore);
let proofNegativeCases = 0;
for (const mutate of [
 value => { value.slug = 'MyNpc'; }, value => { value.sourceTitle = 'My book'; },
 value => { value.sourceEngine = 'runs'; }, value => { value.english += ' An invented rule.'; },
 value => { value.russian += ' 99'; }, value => { value.sourceWitness.license = 'unknown'; },
 value => { value.sourceWitness.role = 'publisher-page'; }, value => { value.sourceWitness.identity.hit_points++; },
 value => { value.sourceWitness.verifiedMissingTail += ' extra'; }, value => { value.canonicalFragment.desc += ' edited'; },
 value => { value.canonicalRequirements[0].fragment.desc += ' changed'; },
 value => { value.russian = value.russian.replace('Харизмы со Сл 14', 'Мудрости со Сл 14'); },
 value => { value.russian = value.russian.replaceAll('\n', ' '); },
]) {
  const changed = structuredClone(row); mutate(changed);
  assert.throws(() => assertRecoveredQuartet(changed, repair)); proofNegativeCases++;
}
let actualPublishedSource = false;
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
  const { getEntryDetail } = await import('../src/lib/content/index.ts');
  const entry = getEntryDetail('monsters', row.slug), before = JSON.stringify(entry);
  assert.equal(entry.name, row.name); assert.equal(entry.document, row.sourceTitle);
  for (const [key, value] of Object.entries(row.sourceWitness.identity)) assert.equal(entry.data[key], value);
  const block = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
  block.source = { name: entry.name, document: entry.document };
  assert.deepEqual(block.actions[3], row.canonicalFragment);
  for (const requirement of row.canonicalRequirements) assert.equal((block[requirement.section] ?? []).filter(value => JSON.stringify(value) === JSON.stringify(requirement.fragment)).length, 1);
  const shown = printedBlockDisplay(block, 'ru');
  assert.equal(shown.actions[3].name, row.russianName); assert.equal(shown.actions[3].desc, row.russian);
  assert.equal(shown.actions[3].engine, 'text'); assert.equal(shown.actions.length, 4);
  const { parseMonster } = await import('../src/lib/bestiary/statblock.ts');
  const engineBlock = parseMonster(entry.data, entry.data.cr).printed;
  engineBlock.source = { name: entry.name, document: entry.document };
  const engineBefore = JSON.stringify(engineBlock);
  assert.notEqual(engineBlock.actions[3].desc, row.canonicalFragment.desc, 'The engine expands the published save abbreviations');
  const engineShown = printedBlockDisplay(engineBlock, 'ru');
  assert.equal(engineShown.actions[3].desc, row.russian, 'The corrected engine spelling also gets the complete recovered ending');
  assert.equal(engineShown.actions[3].engine, engineBlock.actions[3].engine, 'Russian display preserves the actual engine marker');
  assert.equal(engineBlock.actions[3].engine, row.engineNormalizedFragment.engine);
  assert.equal(engineBlock.actions[3].desc, row.engineNormalizedFragment.desc);
  assert.equal(engineShown.actions.length, engineBlock.actions.length);
  assert.equal(JSON.stringify(engineBlock), engineBefore);
  for (const locale of ['en', 'fr', 'es', 'de', 'zh']) assert.strictEqual(printedBlockDisplay(engineBlock, locale), engineBlock);
  for (const field of ['name', 'desc', 'engine']) {
    const changed = structuredClone(engineBlock);
    changed.actions[3][field] = field === 'engine' ? 'text' : changed.actions[3][field] + ' My own rule.';
    assert.strictEqual(printedBlockDisplay(changed, 'ru').actions[3], changed.actions[3]);
  }
  const editedSibling = structuredClone(engineBlock);
  editedSibling.traits[0].desc += ' My authored sibling.';
  assert.strictEqual(printedBlockDisplay(editedSibling, 'ru').actions[3], editedSibling.actions[3]);
  const duplicate = structuredClone(engineBlock);
  duplicate.actions.push(structuredClone(duplicate.actions[3]));
  assert.strictEqual(printedBlockDisplay(duplicate, 'ru').actions[3], duplicate.actions[3]);
  assert.equal(JSON.stringify(entry), before); assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
  actualPublishedSource = true;
}
console.log(JSON.stringify({ completePublishedEndingRecovered: 1, songOptions: 3, sourceSiblingGuards: 7, protectedCases, proofNegativeCases, actualPublishedSource, addedExecutableActions: 0, canonicalAndAuthoredDataUnchanged: true, fiveForeignLocalesUnchanged: true }));
