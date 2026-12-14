import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { register } from 'node:module';
import { assertA5eWormRegurgitationIntegrity } from './lib/localization-a5e-worm-regurgitation-integrity.mjs';
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ogm-a5e-worm-recovery-'));
process.env.ODM_ENV_FILE = path.join(scratch, 'absent.env');
process.env.SQLITE_DB_PATH = path.join(scratch, 'test.sqlite');
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString('hex');
globalThis.fetch = async () => { throw Error('No external service is used'); };
let close = () => {};
process.once('exit', () => { close(); fs.rmSync(scratch, { recursive: true, force: true }); });
register('./lib/register-alias.mjs', import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const { printedBlockDisplay } = await import('../src/lib/i18n/printed-ability-display-logic.ts');
const read = file => JSON.parse(fs.readFileSync(new URL('../' + file, import.meta.url)));
const hash = value => createHash('sha256').update(value).digest('hex');
const review = read('docs/localization/upgrades/v0.44.1/a5e-worm-regurgitation-integrity-review.json');
const repairs = read('src/lib/i18n/printed-source-repairs-ru.json'), registry = read('src/lib/i18n/printed-abilities-ru.json');
assertA5eWormRegurgitationIntegrity(review, repairs, registry);
let protectedCases = 0, actualPublishedSources = 0, actualCardChecks = 0;
for (const row of review.entries) {
  const owner = review.owners.find(value => value.slug === row.slug);
  const base = { ...structuredClone(owner.canonicalBlock), source: { name: row.name, document: row.sourceTitle } };
  const before = JSON.stringify(base), displayed = printedBlockDisplay(base, 'ru');
  assert.equal(displayed.actions.length, 3);
  assert.deepEqual(displayed.actions[1], { name: row.russianName, desc: row.russian, engine: row.sourceEngine });
  assert.equal(displayed.actions.filter(value => value.desc === row.russian).length, 1);
  assert.equal(JSON.stringify(base), before);
  for (const locale of ['en', 'fr', 'es', 'de', 'zh']) assert.strictEqual(printedBlockDisplay(base, locale), base);
  const complete = structuredClone(base); complete.actions[1].desc = row.english;
  assert.equal(printedBlockDisplay(complete, 'ru').actions[1].desc, row.russian);
  const refused = value => { const before = JSON.stringify(value); assert.ok(!printedBlockDisplay(value, 'ru').actions.some(item => item.desc === row.russian)); assert.equal(JSON.stringify(value), before); protectedCases++; };
  for (const section of ['traits', 'actions', 'bonus', 'reactions', 'legendary']) for (const [index] of (base[section] ?? []).entries()) {
    for (const field of ['name', 'desc', 'engine']) { const edited = structuredClone(base), item = edited[section][index]; item[field] = field === 'engine' ? (item.engine === 'text' ? 'runs' : 'text') : item[field] + ' My own rule.'; refused(edited); }
    const missing = structuredClone(base); missing[section].splice(index, 1); refused(missing);
    const duplicated = structuredClone(base); duplicated[section].push(structuredClone(base[section][index])); refused(duplicated);
  }
  for (const source of [undefined, { name: 'Captain_Willow', document: row.sourceTitle }, { name: row.name, document: 'Authored journal' }, { name: row.name, document: '5e Core Rules' }]) refused({ ...base, source });
  refused({ ...base, traits: [], actions: [structuredClone(base.actions[1])] });
  const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
  if (fixture) {
    assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture)); assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
    const { getEntryDetail } = await import('../src/lib/content/index.ts'), { parseMonster } = await import('../src/lib/bestiary/statblock.ts'), { printedBlockOf } = await import('../src/lib/bestiary/printed-block.ts');
    close = (await import('../src/lib/db/core.ts')).closeDatabaseForRestore;
    const entry = getEntryDetail('monsters', row.slug), beforeEntry = JSON.stringify(entry);
    assert.equal(entry.slug, row.slug); assert.equal(entry.documentSlug, 'menagerie');
    assert.deepEqual(printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []), owner.canonicalBlock);
    const stats = parseMonster(entry.data, entry.data.cr), beforeStats = JSON.stringify(stats);
    assert.equal(printedBlockDisplay({ ...stats.printed, source: base.source }, 'ru').actions[1].desc, row.russian);
    const { enemyActionsView } = await import('../src/lib/dm/enemy-actions-view.ts'), { deriveMonsterHand, monsterCalls } = await import('../src/lib/battlemap/monster-hand.ts'), { monsterHandDisplay } = await import('../src/lib/i18n/monster-hand-display-logic.ts'), { translate } = await import('../src/lib/i18n/translate.ts');
    const enemy = { id: 'synthetic-worm', slug: row.slug, displayName: 'Captain_Willow', maxHp: 247, currentHp: 247, ac: 18, initiative: 12, status: 'alive', cr: 15, xp: 0, conditions: [], conditionMeta: {}, concentration: null, stats };
    const encounter = { orderReady: true, order: [{ kind: 'pc', characterId: 'synthetic-pc', name: 'Искра Лесная', initiative: 15 }, { kind: 'enemy', enemyId: enemy.id, name: enemy.displayName, initiative: 12 }], turnIndex: 0, round: 2, surprisedIds: [], kind: 'fight', status: 'active', legendary: { pools: {}, lair: false, lairUsedRound: 0 } };
    const actions = enemyActionsView(encounter, enemy), publicEnemy = { id: enemy.id, slug: row.slug, name: enemy.displayName, status: 'alive', conditions: [], actions }, t = (key, vars) => translate('ru', key, vars);
    const cards = deriveMonsterHand(t, publicEnemy, { enemyActions: true }), card = cards.find(value => value.intent.action === 'attack' && value.intent.attackName === 'Bite'); assert.ok(card);
    const projected = monsterHandDisplay([card], publicEnemy, 'ru').cards[0]; assert.equal(projected.name, 'Укус'); assert.strictEqual(projected.intent, card.intent);
    assert.deepEqual(monsterCalls(projected, ['synthetic-target']), monsterCalls(card, ['synthetic-target']));
    for (const field of ['dice', 'range', 'damage', 'toHit', 'condition', 'damageType', 'melee']) assert.deepEqual(projected[field], card[field]);
    for (const locale of ['en', 'fr', 'es', 'de', 'zh']) assert.strictEqual(monsterHandDisplay([card], publicEnemy, locale).cards[0], card);
    assert.equal(JSON.stringify(stats), beforeStats); assert.equal(JSON.stringify(entry), beforeEntry); actualCardChecks++; actualPublishedSources++;
  }
}
let proofNegativeCases = 0;
for (const mutate of [value => { value.owners[0].identity.hit_points++; }, value => { value.sourceWitness.missingEnglish = value.sourceWitness.missingEnglish.replace('35', '30'); value.sourceWitness.missingEnglishSha256 = hash(value.sourceWitness.missingEnglish); }, value => { value.repairs[1].requires.pop(); }, value => { value.entries[0].russian = value.entries[0].russian.split('\n\n')[0]; value.entries[0].russianSha256 = hash(value.entries[0].russian); }, value => { value.owners[1].oldPrefixBinding.russian += ' Edited.'; value.owners[1].oldPrefixBinding.russianSha256 = hash(value.owners[1].oldPrefixBinding.russian); }, value => { value.excludedAlias.resolvedSlug = 'purple-worm-a5e'; }]) {
  const changed = structuredClone(review); mutate(changed); assert.throws(() => assertA5eWormRegurgitationIntegrity(changed, repairs, registry)); proofNegativeCases++;
}
let canonicalSrdAliasChecked = false;
if (process.env.OGM_UPGRADE_PUBLIC_FIXTURE) {
  const { getEntryDetail } = await import('../src/lib/content/index.ts'), { printedBlockOf } = await import('../src/lib/bestiary/printed-block.ts');
  const entry = getEntryDetail('monsters', review.excludedAlias.requestedSlug), before = JSON.stringify(entry);
  assert.equal(entry.slug, 'purple-worm'); assert.equal(entry.documentSlug, 'wotc-srd');
  const block = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
  assert.equal(hash(JSON.stringify(block)), review.excludedAlias.canonicalBlockSha256);
  const shown = printedBlockDisplay({ ...block, source: { name: entry.name, document: entry.document } }, 'ru');
  assert.ok(!shown.actions.some(value => value.desc.includes(review.sourceWitness.missingRussian)));
  assert.equal(JSON.stringify(entry), before); canonicalSrdAliasChecked = true;
  assert.equal(hash(fs.readFileSync(process.env.OGM_UPGRADE_PUBLIC_FIXTURE)), review.publicPackSha256);
}
console.log(JSON.stringify({ completeDefinitions: 2, sourceRecoveries: 2, protectedCases, proofNegativeCases, actualPublishedSources, actualCardChecks, canonicalSrdAliasChecked, oldPrefixTranslationsUnchanged: true, canonicalActionsAddedOrChanged: 0, fiveForeignLocalesUnchanged: true }));
