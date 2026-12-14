import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { register } from 'node:module';
import { assertTrollSourceTable } from './lib/localization-cave-troll-source-table.mjs';
register('./lib/register-alias.mjs', import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const { printedBlockDisplay } = await import('../src/lib/i18n/printed-ability-display-logic.ts');
const { printedBlockOf, normalizePrintedBlock } = await import('../src/lib/bestiary/printed-block.ts');
const read = file => JSON.parse(fs.readFileSync(new URL('../' + file, import.meta.url)));
const review = read('docs/localization/upgrades/v0.45.1/additional-troll-source-tables-review.json');
assert.equal(review.entries.length, 3);
let totalNegatives = 0;
let actualTables = 0;
for (const row of review.entries) {
const registry = read('src/lib/i18n/printed-abilities-ru.json')[row.registryKey];
const repair = read('src/lib/i18n/printed-source-repairs-ru.json').find(value => value.id === row.id);
const hash = value => createHash('sha256').update(value).digest('hex');

assertTrollSourceTable(row, repair);
const oldParent = registry.abilities[row.fragments[0].name + '\0' + row.fragments[0].desc];
if (oldParent) assert.deepEqual(row.approvedRussianParent, oldParent);
for (const [index, fragment] of row.fragments.slice(1).entries()) assert.deepEqual(row.approvedRussianOutcomes[index], registry.abilities[fragment.name + '\0' + fragment.desc]);
const regeneration = { ...row.rawRequirement, engine: 'runs' };
const make = () => ({ source: { name: row.name, document: row.sourceTitle }, traits: [...structuredClone(row.fragments), regeneration], actions: [], bonus: [], reactions: [], legendary: [] });
const block = make();
const before = JSON.stringify(block);
const shown = printedBlockDisplay(block, 'ru');
assert.equal(shown.traits.length, 2);
assert.equal(shown.traits[0].name, row.russianName);
assert.equal(shown.traits[0].desc, row.russian);
assert.equal(shown.traits[0].engine, 'text');
assert.equal(shown.traits[1].name, 'Регенерация');
assert.equal(shown.traits[1].engine, 'runs');
for (const variant of row.variants) assert.equal(JSON.stringify(shown).split(variant.russian).length - 1, 1);
assert.deepEqual(printedBlockDisplay(shown, 'ru'), shown);
assert.equal(JSON.stringify(block), before);
let negatives = 0;
const reject = value => {
  const snapshot = JSON.stringify(value);
  assert.ok(!printedBlockDisplay(value, 'ru').traits.some(item => item.desc === row.russian));
  assert.equal(JSON.stringify(value), snapshot);
  negatives++;
};
for (const index of [0, 1, 2]) {
  for (const field of ['name', 'desc', 'engine']) {
    const value = structuredClone(make());
    value.traits[index][field] = field === 'engine' ? 'runs' : value.traits[index][field] + ' My edit.';
    reject(value);
  }
  const removed = make(); removed.traits.splice(index, 1); reject(removed);
  const repeated = make(); repeated.traits.push(structuredClone(repeated.traits[index])); reject(repeated);
}
const reordered = make(); [reordered.traits[1], reordered.traits[2]] = [reordered.traits[2], reordered.traits[1]]; reject(reordered);
reject({ ...make(), source: undefined });
reject({ ...make(), source: { name: 'Authored troll', document: row.sourceTitle } });
reject({ ...make(), source: { name: row.name, document: 'SRD5.1' } });
for (const locale of ['en', 'fr', 'es', 'de', 'zh']) assert.strictEqual(printedBlockDisplay(block, locale), block);
for (const key of ['english', 'russian', 'sourceSha256', 'russianSha256', 'requiresSha256']) assert.throws(() => assertTrollSourceTable({ ...row, [key]: row[key] + 'x' }, repair));
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
let actualSourceChecked = false;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
  const { getEntryDetail } = await import('../src/lib/content/index.ts');
  const entry = getEntryDetail('monsters', row.slug);
  const canonical = JSON.stringify(entry);
  for (const [key, value] of Object.entries(row.sourceWitness.identity)) assert.equal(entry.data[key], value);
  const block = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
  block.source = { name: entry.name, document: entry.document };
  const snapshot = JSON.stringify(block);
  const first = block.traits.findIndex(item => item.name === row.fragments[0].name);
  assert.deepEqual(block.traits.slice(first, first + 3), row.fragments, 'Check the real complete exported group, including both existing outcomes');
  for (const source of [block, normalizePrintedBlock(block)]) {
    const ru = printedBlockDisplay(source, 'ru');
    assert.equal(ru.traits.length, source.traits.length - 2);
    assert.equal(ru.traits.filter(item => item.name === row.russianName && item.desc === row.russian).length, 1);
    for (const variant of row.variants) assert.equal(ru.traits.map(item => item.desc).join('\n').split(variant.russian).length - 1, 1);
    assert.ok(!ru.traits.some(item => /^(?:1-4:|5-6:)/.test(item.name)), 'The table outcomes cannot remain duplicated as separate traits');
    assert.equal(ru.actions.length, source.actions.length);
    assert.equal(ru.traits.find(item => item.name === 'Регенерация').engine, 'runs');
    for (const locale of ['en', 'fr', 'es', 'de', 'zh']) assert.strictEqual(printedBlockDisplay(source, locale), source);
  }
  assert.equal(JSON.stringify(block), snapshot);
  assert.equal(JSON.stringify(entry), canonical);
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
  actualSourceChecked = true;
}
totalNegatives += negatives;
if (actualSourceChecked) actualTables++;
}
console.log(JSON.stringify({publishedTables:3,actualTables,completeSourceFragments:9,outcomeRows:6,negativeAuthoredCases:totalNegatives,canonicalAndSavedDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
