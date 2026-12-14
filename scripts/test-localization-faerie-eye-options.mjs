import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { register } from 'node:module';
import { assertPublishedOptionJoin } from './lib/localization-published-option-joins.mjs';
register('./lib/register-alias.mjs', import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const { printedBlockDisplay } = await import('../src/lib/i18n/printed-ability-display-logic.ts');
const { printedBlockOf, normalizePrintedBlock } = await import('../src/lib/bestiary/printed-block.ts');
const { parseRulesBlocks } = await import('../src/lib/help/rules-text.ts');
const read = file => JSON.parse(fs.readFileSync(new URL('../' + file, import.meta.url)));
const hash = text => createHash('sha256').update(text).digest('hex');
const review = read('docs/localization/upgrades/v0.44.1/faerie-eye-options-integrity-review.json');
const repairs = read('src/lib/i18n/printed-source-repairs-ru.json');
const registry = read('src/lib/i18n/printed-abilities-ru.json');
assert.equal(review.entries.length, 1);
assert.equal(review.entries.reduce((sum, row) => sum + row.fragments.length, 0), 4);
let protectedCases = 0, proofNegativeCases = 0, actualSourceFields = 0;
for (const row of review.entries) {
  const repair = repairs.find(value => value.id === row.id);
  assertPublishedOptionJoin(row, repair);
  assert.deepEqual(registry[row.registryKey].abilities[row.ability + '\0' + row.english], { name: row.russianName, desc: row.russian });
  const sentinel = { name: 'My authored Fireball', desc: 'My own rule.', engine: 'text' };
  const block = { source: { name: row.name, document: row.sourceTitle }, traits: [], actions: [], bonus: [], reactions: [], legendary: [] };
  block[row.section] = row.completeSection ? structuredClone(row.fragments) : [sentinel, ...structuredClone(row.fragments), sentinel];
  const offset = row.completeSection ? 0 : 1;
  const before = JSON.stringify(block), shown = printedBlockDisplay(block, 'ru');
  assert.equal(shown[row.section].length, row.completeSection ? 1 : 3);
  assert.deepEqual(shown[row.section][offset], { name: row.russianName, desc: row.russian, engine: row.fragments[0].engine });
  assert.equal(shown[row.section][offset].engine, 'runs', 'The existing parent engine flag is retained; no new action is added');
  if (!row.completeSection) { assert.strictEqual(shown[row.section][0], sentinel); assert.strictEqual(shown[row.section].at(-1), sentinel); }
  assert.equal(JSON.stringify(block), before);
  assert.equal(printedBlockDisplay(normalizePrintedBlock(block), 'ru')[row.section][offset].desc, row.russian, 'Existing saved blocks use the same guarded reconstruction');
  for (const locale of ['en', 'fr', 'es', 'de', 'zh']) assert.strictEqual(printedBlockDisplay(block, locale), block);
  const refused = candidate => {
    const frozen = JSON.stringify(candidate);
    assert.ok(!printedBlockDisplay(candidate, 'ru')[row.section].some(value => value.desc === row.russian), 'An edited, missing, reordered or ambiguous fragment cannot inherit the whole published rule');
    assert.equal(JSON.stringify(candidate), frozen); protectedCases++;
  };
  for (let index = 0; index < row.fragments.length; index++) {
    for (const field of ['name', 'desc', 'engine']) {
      const candidate = structuredClone(block), item = candidate[row.section][offset + index];
      item[field] = field === 'engine' ? item.engine === 'runs' ? 'text' : 'runs' : item[field] + ' My own edit.';
      refused(candidate);
    }
    const missing = structuredClone(block); missing[row.section].splice(offset + index, 1); refused(missing);
    const duplicate = structuredClone(block); duplicate[row.section].push(structuredClone(row.fragments[index])); refused(duplicate);
  }
  for (const source of [undefined, { name: 'Captain_Willow', document: row.sourceTitle }, { name: row.name, document: 'My own book' }]) refused({ ...block, source });
  const reordered = structuredClone(block); [reordered[row.section][offset + 1], reordered[row.section][offset + 2]] = [reordered[row.section][offset + 2], reordered[row.section][offset + 1]]; refused(reordered);
  if (row.completeSection) { const extra = structuredClone(block); extra[row.section].push(sentinel); refused(extra); }
  const historical = { ...block, [row.section]: [{ name: row.ability, desc: row.english, engine: 'runs' }] };
  const frozen = JSON.stringify(historical); assert.equal(printedBlockDisplay(historical, 'ru')[row.section][0].desc, row.russian); assert.equal(JSON.stringify(historical), frozen);
  const parts = parseRulesBlocks(row.russian), text = parts[0].text, options = parts[1].items;
  if (row.slug === 'faerie-noble-a5e') {
    assert.ok(text.includes('Дурного глаза какой-либо феи')); assert.ok(text.includes('Каждый эффект длится 1 минуту'));
    assert.ok(options[0].includes('засыпает')); assert.ok(options[0].includes('действием будит'));
    assert.ok(options[1].includes('60 футов или больше')); assert.ok(options[2].includes('в конце каждого своего хода'));
    assert.doesNotMatch(row.russian, /очарован/);
  }
  assert.equal(review.existingDependencies.length,2);
  for(const previous of review.existingDependencies){assert.deepEqual(registry[previous.registryKey].abilities[previous.sourceTitle+'\0'+previous.english],{name:previous.russianName,desc:previous.russian});assert.equal(row.russian.split(previous.russian).length,2,'Each previously approved paragraph remains exact and appears once');}
  assert.equal(review.sourceWitness.url,'https://a5e.tools/node/1605');assert.equal(review.sourceWitness.role,'primary-publisher-source');
  const old=read('docs/localization/upgrades/v0.44.1/published-option-joins-review.json').entries.find(item=>item.slug==='archfey-a5e');
  assert.equal(old.sourceSha256,review.previousArchfeyEnglishSha256);assert.equal(old.russianSha256,review.previousArchfeyRussianSha256);assert.equal(row.english,old.english.replaceAll('archfey','noble'));

  for (const mutate of [
    value => { value.slug = 'MyNpc'; }, value => { value.sourceTitle = 'My book'; },
    value => { value.section = 'legendary'; }, value => { value.sourceEngine = 'text'; },
    value => { value.fragments[1].desc += ' invented'; }, value => { value.fragments[0].engine = 'text'; },
    value => { value.english += ' An invented rule.'; }, value => { value.russian += ' 99'; },
    value => { value.russian = value.russian.replaceAll('\n', ' '); },
    value => { value.completeSection = !value.completeSection; },
  ]) { const changed = structuredClone(row); mutate(changed); assert.throws(() => assertPublishedOptionJoin(changed, repair)); proofNegativeCases++; }
}
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture)); assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
  const { getEntryDetail } = await import('../src/lib/content/index.ts');
  for (const row of review.entries) {
    const entry = getEntryDetail('monsters', row.slug), frozen = JSON.stringify(entry);
    assert.equal(entry.name, row.name); assert.equal(entry.document, row.sourceTitle);
    const block = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    const position = Number(/^printed\.\w+\[(\d+)\]$/.exec(row.canonicalField)[1]);
    assert.deepEqual(block[row.section].slice(position, position + row.fragments.length), row.fragments);
    block.source = { name: entry.name, document: entry.document };
    const before = JSON.stringify(block), shown = printedBlockDisplay(block, 'ru');
    assert.equal(shown[row.section][position].desc, row.russian);
    assert.equal(shown[row.section].length, block[row.section].length - row.fragments.length + 1);
    assert.equal(shown[row.section][position].engine, block[row.section][position].engine);
    assert.equal(JSON.stringify(block), before); assert.equal(JSON.stringify(entry), frozen); actualSourceFields += row.fragments.length;
    const {parseMonster}=await import('../src/lib/bestiary/statblock.ts');const stats=parseMonster(entry.data,entry.data.cr),statsBefore=JSON.stringify(stats),engineBlock={...structuredClone(stats.printed),source:block.source};
    const engineShown=printedBlockDisplay(engineBlock,'ru');assert.equal(engineShown[row.section].filter(item=>item.desc===row.russian).length,1,'The actual engine-normalized block also displays the complete three-option rule');assert.equal(JSON.stringify(stats),statsBefore);
  }
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
console.log(JSON.stringify({ completePublishedRules: 1, canonicalFragments: 4, actualSourceFields, options: 3, protectedCases, proofNegativeCases, twoPreviousParagraphsPreserved: true, sourceEngineFlagsAndSavedDataUnchanged: true, fiveForeignLocalesUnchanged: true }));
