import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { register } from 'node:module';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ogm-pech-pick-terms-'));
process.env.ODM_ENV_FILE = path.join(dir, 'absent.env');
process.env.SQLITE_DB_PATH = path.join(dir, 'synthetic.sqlite');
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString('hex');
globalThis.fetch = async () => { throw Error('No external provider is used'); };
let close = () => {};
process.once('exit', () => { close(); fs.rmSync(dir, { recursive: true, force: true }); });
register('./lib/register-alias.mjs', import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const { printedBlockDisplay } = await import('../src/lib/i18n/printed-ability-display-logic.ts');
const { monsterHandDisplay } = await import('../src/lib/i18n/monster-hand-display-logic.ts');
const { deriveMonsterHand, monsterCalls } = await import('../src/lib/battlemap/monster-hand.ts');
const { parseAttack } = await import('../src/lib/bestiary/attack-parse.ts');
const { enemyAttackFacts } = await import('../src/lib/dm/enemy-attack-facts.ts');
const { translate } = await import('../src/lib/i18n/translate.ts');
const read = file => JSON.parse(fs.readFileSync(new URL('../' + file, import.meta.url)));
const hash = value => createHash('sha256').update(value).digest('hex');
const proof = read('docs/localization/upgrades/v0.45.3/pech-pick-terminology-review.json');
const registry = read('src/lib/i18n/printed-abilities-ru.json');
const ledger = read('docs/localization/upgrades/v0.45.0/term-corrections.json').entries;
assert.deepEqual(proof.entries.map(row => row.registryKey), ['pack:cc:pech', 'pack:cc:pech-lithlord', 'pack:cc:pech-stonemaster']);
let foreignChecks = 0, actualFields = 0;
for (const row of proof.entries) {
  assert.equal(row.ability, 'Pick'); assert.equal(row.previousRussianName, 'Выбрать'); assert.equal(row.russianName, 'Кирка');
  assert.equal(row.sourceDocument, 'Creature Codex'); assert.equal(row.previousRussian, row.russian);
  assert.equal(row.sourceSha256, hash(row.english)); assert.equal(row.russianSha256, hash(row.russian));
  assert.deepEqual(registry[row.registryKey].abilities[row.ability + '\0' + row.english], { name: row.russianName, desc: row.russian });
  assert.equal(ledger.filter(value => value.registryKey === row.registryKey && value.ability === row.ability && value.english === row.english && value.russianName === row.russianName).length, 1);
  const action = { name: row.ability, desc: row.english, engine: 'runs' };
  const block = { source: { name: row.sourceName, document: row.sourceDocument }, traits: [], actions: [action], bonus: [], reactions: [], legendary: [] };
  const before = JSON.stringify(block); assert.equal(printedBlockDisplay(block, 'ru').actions[0].name, 'Кирка');
  assert.equal(printedBlockDisplay(block, 'ru').actions[0].desc, row.russian); assert.equal(JSON.stringify(block), before);
  for (const locale of ['en', 'fr', 'es', 'de', 'zh']) { assert.strictEqual(printedBlockDisplay(block, locale), block); foreignChecks++; }
  const authored = structuredClone(block); authored.actions[0].desc += ' My authored rule.';
  assert.equal(printedBlockDisplay(authored, 'ru').actions[0].desc, authored.actions[0].desc);
  const parsed = parseAttack(action); assert.ok(parsed);
  const attack = { ...enemyAttackFacts(parsed), swings: ['Pick'] };
  const enemy = { id: 'synthetic-enemy', slug: row.registryKey.slice(8), name: 'Captain_Willow', status: 'alive', conditions: [], actions: { speed: '30 ft.', attacks: [attack], abilities: [], manual: [], refusal: null, acted: false } };
  const t = (key, vars) => translate('ru', key, vars); t.locale = 'ru';
  const cards = deriveMonsterHand(t, enemy, { enemyActions: true }), index = cards.findIndex(value => value.intent.attackName === 'Pick');
  assert.ok(index >= 0); const shown = monsterHandDisplay(cards, enemy, 'ru').cards[index], original = cards[index];
  assert.equal(shown.name, 'Кирка'); assert.strictEqual(shown.intent, original.intent); assert.equal(shown.intent.attackName, 'Pick');
  assert.deepEqual(monsterCalls(shown, ['synthetic-target']), monsterCalls(original, ['synthetic-target']));
  for (const field of ['dice', 'range', 'damage', 'toHit', 'condition', 'damageType', 'melee']) assert.deepEqual(shown[field], original[field]);
  for (const locale of ['en', 'fr', 'es', 'de', 'zh']) assert.strictEqual(monsterHandDisplay(cards, enemy, locale).cards, cards);
}
assert.ok(read('docs/localization/rpg-glossary-ru.json').entries.some(value => value.english === 'Pick' && value.russian === 'Кирка'));
assert.equal(translate('ru', 'Pick'), 'Pick', 'An unregistered standalone word never receives a global weapon-name replacement');
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture)); const before = hash(fs.readFileSync(fixture));
  const { getEntryDetail } = await import('../src/lib/content/index.ts');
  close = (await import('../src/lib/db/core.ts')).closeDatabaseForRestore;
  for (const row of proof.entries) {
    const entry = getEntryDetail('monsters', row.registryKey.slice(8)), snapshot = JSON.stringify(entry);
    assert.equal(entry.name, row.sourceName); assert.equal(entry.document, row.sourceDocument);
    assert.ok(entry.data.actions.some(value => value.name === row.ability && value.desc.replace(/\s+/g, ' ').trim() === row.english));
    assert.equal(JSON.stringify(entry), snapshot); actualFields++;
  }
  assert.equal(hash(fs.readFileSync(fixture)), before);
}
console.log(JSON.stringify({ refinedTitles: 3, newBindings: 0, foreignChecks, actualFields, canonicalPickCommandUnchanged: true, completeBodiesUnchanged: true, noGlobalWordReplacement: true }));
