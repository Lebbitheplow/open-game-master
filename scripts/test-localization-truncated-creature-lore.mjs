import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash, randomBytes} from 'node:crypto';
import {register} from 'node:module';
import {assertTruncatedCreatureLore} from './lib/localization-truncated-creature-lore.mjs';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ogm-truncated-lore-test-'));
process.env.ODM_ENV_FILE = path.join(scratch, 'absent.env');
process.env.SQLITE_DB_PATH = path.join(scratch, 'test.sqlite');
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString('hex');
globalThis.fetch = async () => { throw Error('This regression never calls an external service'); };
let close = () => {};
process.once('exit', () => { close(); fs.rmSync(scratch, {recursive:true, force:true}); });
register('./lib/register-alias.mjs', import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const {referenceDescriptionText} = await import('../src/lib/i18n/reference-display-logic.ts');
const {describeContentEntry} = await import('../src/lib/help/index.ts');
const {displayRulesText} = await import('../src/lib/i18n/rules-display-logic.ts');
const read = file => JSON.parse(fs.readFileSync(new URL('../' + file, import.meta.url)));
const hash = text => createHash('sha256').update(text).digest('hex');
const review = read('docs/localization/upgrades/v0.45.0/truncated-creature-lore-review.json');
const registry = read('src/lib/i18n/published-creature-descriptions-ru.json');
const glossary = read('docs/localization/rpg-glossary-ru.json').entries;
const integrity = assertTruncatedCreatureLore(review, registry);
let exactTerminologyPairRefusalChecks = 0;
for (const [slug, phrase] of [['tree-skinner', 'taking advantage of dryads'], ['pine-doom', 'takes advantage of their charity']]) {
  const definition = review.entries.find(row => row.slug === slug);
  if (!definition) continue;
  const exceptions = read('docs/localization/terminology-scan-rules.json').reviewedExceptions.filter(row => row.scope === 'published-creature-description' && row.key === definition.registryKey && row.kind === 'advantage');
  assert.equal(exceptions.length, 1);
  assert.equal(exceptions[0].english, definition.english);
  assert.equal(exceptions[0].russian, definition.russian);
  assert.ok(definition.english.includes(phrase));
  const exact = (english, russian) => exceptions.some(row => row.english === english && row.russian === russian);
  assert.equal(exact(definition.english + ' The creature has advantage on attacks.', definition.russian), false);
  assert.equal(exact(definition.english, definition.russian + ' Моя новая способность.'), false);
  exactTerminologyPairRefusalChecks += 2;
}
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
const getEntryDetail = fixture ? (await import('../src/lib/content/index.ts')).getEntryDetail : null;
if (fixture) {
  close = (await import('../src/lib/db/core.ts')).closeDatabaseForRestore;
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const {contentName} = await import('../src/lib/content/names.ts');
let nameProjectionChecks = 0, actualTaxonomyChecks = 0;
for (const [slug, name, russian, type] of [['ghast','Ghast','Вурдалак','undead'], ['ghast-of-leng','Ghast of Leng','Гаст Ленга','aberration'], ['greater-ghast-of-leng','Greater Ghast of Leng','Высший гаст Ленга','aberration']]) {
  const entry = getEntryDetail ? getEntryDetail('monsters', slug) : {slug,name,source:'open5e'};
  const before = JSON.stringify(entry);
  assert.equal(contentName('monsters', entry, 'ru'), russian);
  assert.equal(entry.name.toLowerCase(), name.toLowerCase());
  assert.equal(contentName('monsters', entry, 'en'), entry.name);
  assert.equal(contentName('monsters', {...entry, source:'homebrew'}, 'ru'), entry.name);
  assert.equal(JSON.stringify(entry), before);
  nameProjectionChecks++;
  if (getEntryDetail) { assert.equal(entry.data.type.toLowerCase(), type); actualTaxonomyChecks++; }
}
let protectedCases = 0, actualSources = 0;
for (const row of review.entries) {
  const entry = getEntryDetail ? getEntryDetail('monsters', row.slug) : structuredClone(row.canonicalEntry);
  assert.deepEqual(entry, row.canonicalEntry);
  const snapshot = JSON.stringify(entry);
  const reader = describeContentEntry(entry.data);
  assert.equal(reader, row.sourceRecovery.reader);
  const inputs = [...new Set([reader, ...(row.sourceRecovery.additionalReaders ?? [])])];
  for (const input of inputs) {
    assert.equal(referenceDescriptionText('monsters', entry, input, 'ru'), row.russian);
    assert.equal(displayRulesText('ru', referenceDescriptionText('monsters', entry, input, 'ru')), row.russian);
    for (const locale of ['en','fr','es','de','zh']) assert.equal(referenceDescriptionText('monsters', entry, input, locale), input);
  }
  const approvedNames = glossary.filter(term => term.english === row.name);
  assert.ok(approvedNames.length);
  assert.equal(new Set(approvedNames.map(term => term.russian)).size, 1);
  assert.equal(row.russianName, approvedNames[0].russian);
  for (const change of [{source:'homebrew'}, {name:'My creature'}, {slug:'my-copy'}, {documentSlug:'My notebook'},
    {data:{...entry.data, desc:row.originalEnglish + ' My own words.'}}, {data:{...entry.data, desc:row.russian}}]) {
    assert.equal(referenceDescriptionText('monsters', {...entry, ...change}, reader, 'ru'), reader);
    protectedCases++;
  }
  for (const key of Object.keys(row.sourceRecovery.fields)) {
    const changed = structuredClone(entry); changed.data[key] = 'My value';
    const missing = structuredClone(entry); delete missing.data[key];
    assert.equal(referenceDescriptionText('monsters', changed, reader, 'ru'), reader, row.slug + ': changed ' + key);
    assert.equal(referenceDescriptionText('monsters', missing, reader, 'ru'), reader, row.slug + ': absent ' + key);
    protectedCases += 2;
  }
  assert.equal(referenceDescriptionText('monsters', entry, 'My own description.', 'ru'), 'My own description.');
  assert.equal(referenceDescriptionText('items', entry, reader, 'ru'), reader);
  assert.equal(JSON.stringify(entry), snapshot);
  if (fixture) actualSources++;
}
let negativeProofs = 0;
for (const edit of [review => review.entries.pop(), review => review.entries[0].witness.sourceStats.hit_points++,
  review => { review.entries[0].sourceRecovery.additionalReaders = ['My own description.']; },
  review => { review.entries[0].witness.publicationTags = ['tome-of-beasts-2023']; },
  review => { const row = review.entries[0]; row.english += ' An invented rule.'; row.sourceSha256 = hash(row.english); },
  review => { const row = review.entries.find(row => row.slug === 'bloated-ghoul'); row.russian = row.russian.replace('не нужны воздух и сон', 'не нужны воздух, пища, питьё и сон'); row.russianSha256 = hash(row.russian); }]) {
  const changed = structuredClone(review), changedRegistry = structuredClone(registry);
  edit(changed);
  for (const row of changed.entries) changedRegistry[row.registryKey] = {sourceName:row.name, documentSlug:row.document, slug:row.slug,
    english:row.english, russian:row.russian, sourceRecovery:row.sourceRecovery};
  assert.throws(() => assertTruncatedCreatureLore(changed, changedRegistry));
  negativeProofs++;
}
if (review.entries.some(row => row.slug === 'psychic-vampire')) {
  const changed = structuredClone(review), changedRegistry = structuredClone(registry);
  const row = changed.entries.find(row => row.slug === 'psychic-vampire');
  assert.ok(row.russian.includes('не нужен воздух'));
  row.russian = row.russian.replace('не нужен воздух', 'не нужны воздух, пища, питьё и сон');
  row.russianSha256 = hash(row.russian); changedRegistry[row.registryKey].russian = row.russian;
  assert.throws(() => assertTruncatedCreatureLore(changed, changedRegistry)); negativeProofs++;
}
if (review.entries.some(row => row.slug === 'kaveph')) {
  for (const edit of [row => { row.sourceStructureRepair.replacement = 'the Far Realm.'; }, row => { row.displayStructureSource += ' An invented rule.'; }]) {
    const changed = structuredClone(review); edit(changed.entries.find(row => row.slug === 'kaveph'));
    assert.throws(() => assertTruncatedCreatureLore(changed, registry)); negativeProofs++;
  }
}
if (review.entries.some(row => row.slug === 'thrummren')) {
  for (const edit of [row => { row.sourceStructureRepair.replacement = 'the Lower Planes.'; }, row => { row.displayStructureSource += ' An invented rule.'; }]) {
    const changed = structuredClone(review); edit(changed.entries.find(row => row.slug === 'thrummren'));
    assert.throws(() => assertTruncatedCreatureLore(changed, registry)); negativeProofs++;
  }
}
if (review.entries.some(row => row.slug === 'liminal-drake')) {
  const changed = structuredClone(review), changedRegistry = structuredClone(registry);
  const row = changed.entries.find(row => row.slug === 'liminal-drake');
  assert.ok(row.russian.includes('питьё и внешнее давление'));
  row.russian = row.russian.replace('питьё и внешнее давление', 'питьё, сон и внешнее давление');
  row.russianSha256 = hash(row.russian); changedRegistry[row.registryKey].russian = row.russian;
  assert.throws(() => assertTruncatedCreatureLore(changed, changedRegistry)); negativeProofs++;
}
if (review.entries.some(row => row.slug === 'greater-lunarchidna')) {
  for (const edit of [row => { row.sourcePrefixRecovery.sourceTableShape = [3,2]; },
    row => { row.english = row.english.replace('Gibbous or full moon | Transcendent lunarchidna', 'Gibbous or full moon | Greater lunarchidna'); row.witness.recoveredEnglish = row.english; row.sourceSha256 = hash(row.english); },
    row => { row.witness.url = 'https://kpogl.wikidot.com/monster:my-copy'; }]) {
    const changed = structuredClone(review), changedRegistry = structuredClone(registry);
    const row = changed.entries.find(row => row.slug === 'greater-lunarchidna'); edit(row);
    changedRegistry[row.registryKey].english = row.english;
    assert.throws(() => assertTruncatedCreatureLore(changed, changedRegistry)); negativeProofs++;
  }
}
if (review.entries.some(row => row.slug === 'transcendent-lunarchida')) {
  const changed = structuredClone(review);
  const row = changed.entries.find(row => row.slug === 'transcendent-lunarchida');
  row.witness.url = row.witness.resolvedUrl = 'https://kpogl.wikidot.com/monster:transcendent-lunarchida';
  assert.throws(() => assertTruncatedCreatureLore(changed, registry)); negativeProofs++;
}
if (review.entries.some(row => row.slug === 'monolith-footman')) {
  for (const edit of [row => { row.witness.publicationSource = 'ToB1-2023'; },
    row => { row.witness.fluffEntries.push('An invented rule.'); },
    row => { row.witness.sourceStats.strength = 15; }]) {
    const changed = structuredClone(review); edit(changed.entries.find(row => row.slug === 'monolith-footman'));
    assert.throws(() => assertTruncatedCreatureLore(changed, registry)); negativeProofs++;
  }
  const changed = structuredClone(review);
  changed.entries.find(row => row.slug === 'mavka').witness.excludedSections = [];
  assert.throws(() => assertTruncatedCreatureLore(changed, registry)); negativeProofs++;
}
if (fixture) assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
console.log(JSON.stringify({fullDescriptions:review.entries.length, uniqueDefinitions:review.counts.uniqueDefinitions, actualSources,
  protectedCases, negativeProofs, nameProjectionChecks, actualTaxonomyChecks, exactTerminologyPairRefusalChecks, explicitNeedClauses:integrity.explicitNeedClauses, restoredSourceBoundaries:integrity.restoredSourceBoundaries, canonicalDataChanged:0, fiveForeignLocalesUnchanged:true}));
