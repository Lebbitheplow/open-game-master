import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { register } from 'node:module';
import { assertPixieChoicesIntegrity } from './lib/localization-pixie-choices-integrity.mjs';
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ogm-pixie-choices-integrity-'));
process.env.ODM_ENV_FILE = path.join(scratch, 'absent.env');
process.env.SQLITE_DB_PATH = path.join(scratch, 'synthetic.sqlite');
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString('hex');
globalThis.fetch = async () => { throw Error('No external service is used'); };
let close = () => {};
process.once('exit', () => { close(); fs.rmSync(scratch, { recursive: true, force: true }); });
register('./lib/register-alias.mjs', import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const { printedBlockDisplay, recoveredPrintedAbilityWords } = await import('../src/lib/i18n/printed-ability-display-logic.ts');
const { parseRulesBlocks } = await import('../src/lib/help/rules-text.ts');
const read = file => JSON.parse(fs.readFileSync(new URL('../' + file, import.meta.url)));
const hash = value => createHash('sha256').update(value).digest('hex');
const review = read('docs/localization/upgrades/v0.44.1/pixie-choices-integrity-review.json');
const repairs = read('src/lib/i18n/printed-source-repairs-ru.json'), registry = read('src/lib/i18n/printed-abilities-ru.json');
assertPixieChoicesIntegrity(review, repairs, registry);
const [blessing, curse] = review.entries;
const base = { ...structuredClone(review.canonicalBlock), source: { name: blessing.name, document: blessing.sourceTitle } };
const snapshot = JSON.stringify(base), shown = printedBlockDisplay(base, 'ru');
assert.equal(shown.actions.length, 3);
for (const [index, row] of review.entries.entries()) {
  assert.deepEqual(shown.actions[index + 1], { name: row.russianName, desc: row.russian, engine: row.sourceEngine });
  assert.equal(parseRulesBlocks(shown.actions[index + 1].desc).find(value => value.kind === 'list').items.length, index ? 4 : 3);
  assert.equal(shown.actions.filter(value => value.desc === row.russian).length, 1);
}
assert.equal(shown.traits.length, 2); assert.equal(shown.bonus.length, 1);
assert.equal(JSON.stringify(base), snapshot);
for (const locale of ['en', 'fr', 'es', 'de', 'zh']) assert.strictEqual(printedBlockDisplay(base, locale), base);
for (const fragment of base.actions.slice(2)) assert.equal(recoveredPrintedAbilityWords(base, 'actions', fragment, 'ru'), undefined, 'Neither orphan choice alone proves the complete curse');
const complete = structuredClone(base);
complete.actions = [complete.actions[0], ...review.entries.map(row => ({ name: row.ability, desc: row.english, engine: row.sourceEngine }))];
const completeShown = printedBlockDisplay(complete, 'ru');
assert.equal(completeShown.actions.length, 3);
assert.equal(completeShown.actions[1].desc, blessing.russian); assert.equal(completeShown.actions[2].desc, curse.russian);
let protectedCases = 0;
const refused = (changed, rows = review.entries) => {
  const before = JSON.stringify(changed), displayed = printedBlockDisplay(changed, 'ru');
  for (const row of rows) assert.ok(!displayed.actions.some(value => value.desc === row.russian));
  assert.equal(JSON.stringify(changed), before); protectedCases++;
};
for (const section of ['traits', 'actions', 'bonus', 'reactions', 'legendary']) for (const [index] of (base[section] ?? []).entries()) {
  for (const field of ['name', 'desc', 'engine']) {
    const changed = structuredClone(base), item = changed[section][index];
    item[field] = field === 'engine' ? (item.engine === 'runs' ? 'text' : 'runs') : item[field] + ' My own rule.';
    refused(changed);
  }
  const missing = structuredClone(base); missing[section].splice(index, 1); refused(missing);
  const duplicate = structuredClone(base); duplicate[section].push(structuredClone(base[section][index])); refused(duplicate);
}
for (const source of [undefined, { name: 'Captain_Willow', document: blessing.sourceTitle }, { name: blessing.name, document: 'My authored notebook' }, { name: blessing.name, document: '5e Core Rules' }]) refused({ ...base, source });
const reordered = structuredClone(base); [reordered.actions[3], reordered.actions[4]] = [reordered.actions[4], reordered.actions[3]]; refused(reordered, [curse]);
const separated = structuredClone(base); separated.actions.splice(3, 0, { name: 'My authored action', desc: 'My rule.', engine: 'text' }); refused(separated, [curse]);
let proofNegativeCases = 0;
for (const mutate of [value => { value.sourceWitness.identity.cr = 0.25; }, value => { value.sourceWitness.primaryIdentity.cr = 1; }, value => { value.repairs[0].requires.pop(); }, value => { value.repairs[1].fragments.reverse(); }, value => { value.entries[0].russian = value.entries[0].russian.replace('Сильван', 'Друидический'); value.entries[0].russianSha256 = hash(value.entries[0].russian); }, value => { value.entries[1].russian = value.entries[1].russian.replace('к любому Волшебному проклятию', 'к Волшебному проклятию этой пикси'); value.entries[1].russianSha256 = hash(value.entries[1].russian); }, value => { value.entries[0].russian = value.entries[0].russian.split('\n* Цель может')[0]; value.entries[0].russianSha256 = hash(value.entries[0].russian); }, value => { value.sourceWitness.sourcePdf.sha256 = '0'.repeat(64); }]) {
  const changed = structuredClone(review); mutate(changed);
  assert.throws(() => assertPixieChoicesIntegrity(changed, repairs, registry)); proofNegativeCases++;
}
let actualPublishedSource = false;
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture)); assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
  const { getEntryDetail } = await import('../src/lib/content/index.ts'), { parseMonster } = await import('../src/lib/bestiary/statblock.ts'), { printedBlockOf } = await import('../src/lib/bestiary/printed-block.ts');
  close = (await import('../src/lib/db/core.ts')).closeDatabaseForRestore;
  const entry = getEntryDetail('monsters', blessing.slug), before = JSON.stringify(entry);
  assert.equal(entry.documentSlug, blessing.document); assert.equal(entry.data.challenge_rating, '1'); assert.equal(entry.data.cr, 1);
  assert.deepEqual(printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []), review.canonicalBlock);
  const stats = parseMonster(entry.data, entry.data.cr), saved = JSON.stringify(stats), native = printedBlockDisplay({ ...stats.printed, source: base.source }, 'ru');
  assert.equal(native.actions[1].desc, blessing.russian); assert.equal(native.actions[2].desc, curse.russian); assert.equal(native.actions.length, 3);
  assert.equal(JSON.stringify(stats), saved); assert.equal(JSON.stringify(entry), before); assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
  actualPublishedSource = true;
}
console.log(JSON.stringify({ completeDefinitions: 2, sourceRecoveries: 2, originalFragments: 4, choiceGroups: 2, choices: 7, protectedCases, proofNegativeCases, actualPublishedSource, challengeAndCanonicalActionsUnchanged: true, fiveForeignLocalesUnchanged: true }));
