import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { register } from 'node:module';
import { assertOstinatoSymbiosisIntegrity } from './lib/localization-ostinato-symbiosis-integrity.mjs';
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ogm-ostinato-symbiosis-integrity-'));
process.env.ODM_ENV_FILE = path.join(scratch, 'absent.env');
process.env.SQLITE_DB_PATH = path.join(scratch, 'test.sqlite');
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString('hex');
globalThis.fetch = async () => { throw Error('No external service is used'); };
let close = () => {};
process.once('exit', () => { close(); fs.rmSync(scratch, { recursive: true, force: true }); });
register('./lib/register-alias.mjs', import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const { printedBlockDisplay } = await import('../src/lib/i18n/printed-ability-display-logic.ts');
const { monsterHandCardDisplay, monsterHandDisplay } = await import('../src/lib/i18n/monster-hand-display-logic.ts');
const { deriveMonsterHand } = await import('../src/lib/battlemap/monster-hand.ts');
const { parseAbilityText } = await import('../src/lib/dm/monster-abilities.ts');
const { enemyAbilityFacts, enemyAbilityResource } = await import('../src/lib/dm/enemy-ability-facts.ts');
const { translate } = await import('../src/lib/i18n/translate.ts');
const { ruTables, installRuTables } = await import('../src/lib/i18n/ru-tables.ts');
const read = file => JSON.parse(fs.readFileSync(new URL('../' + file, import.meta.url)));
const hash = value => createHash('sha256').update(value).digest('hex');
const review = read('docs/localization/upgrades/v0.44.1/ostinato-symbiosis-integrity-review.json');
const repairs = read('src/lib/i18n/printed-source-repairs-ru.json'), registry = read('src/lib/i18n/printed-abilities-ru.json'), row = review.entries[0];
assertOstinatoSymbiosisIntegrity(review, repairs, registry);
const base = { ...structuredClone(review.canonicalBlock), source: { name: row.name, document: row.sourceTitle } };
const snapshot = JSON.stringify(base), shown = printedBlockDisplay(base, 'ru');
assert.equal(shown.actions.length, 4);
assert.deepEqual(shown.actions[2], { name: row.russianName, desc: row.russian, engine: row.sourceEngine });
assert.equal(shown.actions.filter(value => value.desc === row.russian).length, 1);
assert.equal(JSON.stringify(base), snapshot);
for (const locale of ['en', 'fr', 'es', 'de', 'zh']) assert.strictEqual(printedBlockDisplay(base, locale), base);
const complete = structuredClone(base);
complete.actions[2].desc = row.english;
assert.equal(printedBlockDisplay(complete, 'ru').actions[2].desc, row.russian);
assert.equal(printedBlockDisplay(complete, 'ru').actions.length, 4);
let protectedCases = 0;
const refused = changed => {
  const before = JSON.stringify(changed);
  assert.ok(!printedBlockDisplay(changed, 'ru').actions.some(value => value.desc === row.russian));
  assert.equal(JSON.stringify(changed), before);
  protectedCases++;
};
for (const section of ['traits', 'actions', 'bonus', 'reactions', 'legendary']) for (const [index] of (base[section] ?? []).entries()) {
  for (const field of ['name', 'desc', 'engine']) {
    const changed = structuredClone(base), item = changed[section][index];
    item[field] = field === 'engine' ? (item.engine === 'text' ? 'runs' : 'text') : item[field] + ' My own rule.';
    refused(changed);
  }
  const missing = structuredClone(base); missing[section].splice(index, 1); refused(missing);
  const duplicate = structuredClone(base); duplicate[section].push(structuredClone(base[section][index])); refused(duplicate);
}
for (const source of [undefined, { name: 'Captain_Willow', document: row.sourceTitle }, { name: row.name, document: 'My authored notebook' }, { name: row.name, document: 'Tome of Beasts' }]) refused({ ...base, source });
refused({ ...base, traits: [], actions: [structuredClone(base.actions[2])] });
let proofNegativeCases = 0;
for (const mutate of [value => { value.sourceWitness.identity.hit_points++; }, value => { value.sourceWitness.missingEnglish = value.sourceWitness.missingEnglish.replace('15 feet', '60 feet'); value.sourceWitness.missingEnglishSha256 = hash(value.sourceWitness.missingEnglish); }, value => { value.repairs[0].requires.pop(); }, value => { value.entries[0].russian = value.entries[0].russian.split('\n\n')[0]; value.entries[0].russianSha256 = hash(value.entries[0].russian); }, value => { value.entries[0].russian = value.entries[0].russian.replace('18 (4d8)', '21 (6d6)'); value.entries[0].russianSha256 = hash(value.entries[0].russian); }, value => { value.sourceWitness.englishRecoveryKind = 'verbatim-published-quote'; }]) {
  const changed = structuredClone(review); mutate(changed);
  assert.throws(() => assertOstinatoSymbiosisIntegrity(changed, repairs, registry)); proofNegativeCases++;
}
// The original compact command runs the initial CHA save, not the later CON
// explosion in the recovered ending. Only its title and resource label change.
const fragment = base.actions[2], ability = parseAbilityText(fragment.name, fragment.desc);
assert.ok(ability);
const option = { ...enemyAbilityFacts(ability), resource: enemyAbilityResource(ability), refusal: null };
assert.equal(option.save, 'cha'); assert.equal(option.dc, 13); assert.equal(option.resource, 'Recharge 6');
const enemy = { id: 'synthetic-enemy', slug: row.slug, name: 'Captain_Willow', status: 'alive', conditions: [], actions: { speed: 'fly 50 ft.', attacks: [], abilities: [option], manual: ['Aural Symbiosis'], refusal: null, acted: false } };
const t = (key, vars) => translate('ru', key, vars); t.locale = 'ru';
const card = deriveMonsterHand(t, enemy, { enemyActions: true }).find(value => value.intent.action === 'ability');
assert.ok(card);
const cardSnapshot = JSON.stringify(card), enemySnapshot = JSON.stringify(enemy), displayed = monsterHandCardDisplay(card, enemy, 'ru');
assert.equal(displayed.name, row.russianName); assert.equal(displayed.resourceLabel, 'Перезарядка 6');
assert.strictEqual(displayed.intent, card.intent);
const mechanics = value => Object.fromEntries(Object.entries(value).filter(([field]) => !['name', 'resourceLabel'].includes(field)));
assert.deepEqual(mechanics(displayed), mechanics(card));
assert.equal(JSON.stringify(card), cardSnapshot); assert.equal(JSON.stringify(enemy), enemySnapshot);
assert.deepEqual(monsterHandDisplay([card], enemy, 'ru').manual, ['Слуховой симбиоз']);
for (const locale of ['en', 'fr', 'es', 'de', 'zh']) assert.strictEqual(monsterHandCardDisplay(card, enemy, locale), card);
let cardNegativeCases = 0;
for (const field of ['name', 'resource', 'dice', 'condition', 'range', 'damage', 'damageType', 'toHit', 'melee']) {
  const edited = { ...card, [field]: 'My own value' };
  assert.strictEqual(monsterHandCardDisplay(edited, enemy, 'ru'), edited); cardNegativeCases++;
}
assert.strictEqual(monsterHandCardDisplay(card, { ...enemy, slug: 'custom-authored' }, 'ru'), card); cardNegativeCases++;
const editedRules = { ...card, rules: 'My authored scene rules.', description: 'Captain_Willow remains literal.' };
const translatedRules = monsterHandCardDisplay(editedRules, enemy, 'ru');
assert.equal(translatedRules.rules, editedRules.rules); assert.equal(translatedRules.description, editedRules.description);
const tables = ruTables(), repair = review.repairs[0];
const withTables = (changed, run) => { installRuTables(changed); try { run(); } finally { installRuTables(tables); } };
const expectLiteral = () => { assert.strictEqual(monsterHandCardDisplay(card, enemy, 'ru'), card); cardNegativeCases++; };
// The now-complete same-owner catalog definition independently proves this
// compact label and resource. Removing its prose repair must still prevent
// the four recovered paragraphs from being inserted into a printed block.
const expectTitleOnly = () => {
  const shown = monsterHandCardDisplay(card, enemy, 'ru');
  assert.equal(shown.name, row.russianName);
  assert.equal(shown.resourceLabel, 'Перезарядка 6');
  assert.deepEqual(mechanics(shown), mechanics(card));
  assert.equal(shown.description, card.description);
  assert.strictEqual(shown.intent, card.intent);
  cardNegativeCases++;
};
withTables({ ...tables, printedSourceRepairs: repairs.filter(value => value.id !== repair.id) }, () => {
  expectTitleOnly();
  assert.ok(!printedBlockDisplay(base, 'ru').actions.some(value => value.desc === row.russian), 'The complete narrative still requires its independently reviewed prose repair');
});
withTables({ ...tables, printedSourceRepairs: [...repairs, repair] }, expectTitleOnly);
withTables({ ...tables, printedSourceRepairs: repairs.map(value => value.id === repair.id ? { ...value, mode: 'append' } : value) }, expectTitleOnly);
withTables({ ...tables, printedSourceRepairs: repairs.map(value => value.id === repair.id ? { ...value, fragments: [...value.fragments, value.fragments[0]] } : value) }, expectTitleOnly);
const missingRegistry = structuredClone(registry); delete missingRegistry[row.registryKey].abilities[row.ability + '\0' + row.english];
withTables({ ...tables, printedAbilities: missingRegistry }, expectLiteral);
let actualPublishedSource = false;
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture)); assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
  const { getEntryDetail } = await import('../src/lib/content/index.ts'), { parseMonster } = await import('../src/lib/bestiary/statblock.ts'), { printedBlockOf } = await import('../src/lib/bestiary/printed-block.ts');
  close = (await import('../src/lib/db/core.ts')).closeDatabaseForRestore;
  const entry = getEntryDetail('monsters', row.slug), before = JSON.stringify(entry);
  assert.equal(entry.documentSlug, row.document);
  assert.deepEqual(printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []), review.canonicalBlock);
  const stats = parseMonster(entry.data, entry.data.cr), saved = JSON.stringify(stats);
  assert.equal(printedBlockDisplay({ ...stats.printed, source: base.source }, 'ru').actions.find(value => value.name === row.russianName).desc, row.russian);
  assert.equal(JSON.stringify(stats), saved); assert.equal(JSON.stringify(entry), before); assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
  actualPublishedSource = true;
}
console.log(JSON.stringify({ completeDefinitions: 1, sourceRecoveries: 1, paragraphs: 4, protectedCases, proofNegativeCases, cardNegativeCases, actualPublishedSource, canonicalActionsAddedOrChanged: 0, fiveForeignLocalesUnchanged: true, old2016SourceNotUsed: true }));
