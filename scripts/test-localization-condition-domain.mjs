import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { register } from 'node:module';
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ogm-condition-ru-'));
process.env.ODM_ENV_FILE = path.join(scratch, 'absent.env');
process.env.SQLITE_DB_PATH = path.join(scratch, 'test.sqlite');
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString('hex');
globalThis.fetch = async () => { throw new Error('Condition display tests cannot contact providers'); };
process.once('exit', () => fs.rmSync(scratch, { recursive: true, force: true }));
register('./lib/register-alias.mjs', import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
await import('../src/lib/i18n/fr-catalog.ts');
const { conditionWord } = await import('../src/lib/battlemap/hand-display.ts');
const { CONDITION_EFFECTS } = await import('../src/lib/srd/condition-effects.ts');
const { describeConditionDuration } = await import('../src/lib/dm/condition-logic.ts');
const { contentName } = await import('../src/lib/content/names.ts');
const { translate } = await import('../src/lib/i18n/translate.ts');
const review = JSON.parse(fs.readFileSync(new URL('../docs/localization/active-effect-summaries-review.json', import.meta.url)));
const t = locale => (key, vars) => translate(locale, key, vars);
const before = JSON.stringify(CONDITION_EFFECTS);
let approved = 0;
for (const [english, russian] of Object.entries(review.labels)) {
  assert.equal(conditionWord(english, t('ru'), 'ru'), russian, english);
  approved++;
}
assert.equal(approved, 610);
assert.equal(CONDITION_EFFECTS.length, 546);
for (const [name, russian] of [['poisoned', 'Отравленный'], ['grappled', 'Схваченный'], ['incapacitated', 'Недееспособный']]) {
  assert.equal(conditionWord(name, t('ru'), 'ru'), russian);
  assert.equal(conditionWord(`${name} (Fireball)`, t('ru'), 'ru'), `${russian} (Fireball)`);
  assert.equal(conditionWord(`${name} (Captain_Willow · Искра Лесная)`, t('ru'), 'ru'), `${russian} (Captain_Willow · Искра Лесная)`);
}
for (const [choice, russian] of [['attack', 'Атака'], ['check', 'Проверка'], ['save', 'Спасбросок']]) {
  assert.equal(conditionWord(`tides of chaos (${choice})`, t('ru'), 'ru'), `Приливы хаоса (${russian})`);
}
assert.equal(conditionWord('blessed (Fireball)', t('ru'), 'ru'), 'Благословение (Fireball)');
for (const raw of ['raging', 'manifest mind', 'spirit projection', "dark one's own luck (d10)", 'unsettled']) {
  assert.match(conditionWord(raw, t('ru'), 'ru'), /[А-Яа-яЁё]/, 'Legacy engine conditions remain translated');
}
const authored = ['Fireball', 'Shield', 'Captain_Willow', 'My own condition (Fireball)', 'Fireball (poisoned)', 'Curse: Blinded', 'Unknown Fireball', 'My own tides of chaos (attack)'];
for (const raw of authored) assert.equal(conditionWord(raw, t('ru'), 'ru'), raw);
// Keep the pre-existing foreign representation, including its legacy fixed
// condition words and literal parentheticals. Only the Russian path changes.
for (const locale of ['en', 'fr', 'es', 'de', 'zh']) {
  for (const raw of authored) assert.equal(conditionWord(raw, t(locale), locale), contentName('conditions', raw, locale));
  assert.equal(conditionWord('blinded (Captain_Willow)', t(locale), locale), contentName('conditions', 'blinded (Captain_Willow)', locale));
  assert.equal(conditionWord('slowed (Fireball)', t(locale), locale), `${translate(locale, 'slowed')} (Fireball)`);
}
assert.equal(JSON.stringify(CONDITION_EFFECTS), before, 'Translation cannot change any condition mechanic, duration, match or counter');
for (const [rounds, expected] of [[1, '1 раунд'], [2, '2 раунда'], [5, '5 раундов'], [21, '3 мин'], [600, '1 ч']]) {
  assert.equal(describeConditionDuration(rounds, Object.assign(t('ru'), { locale: 'ru' })), expected);
}
const { createElement: h } = await import('react');
const { renderToReadableStream } = await import('react-dom/server');
const { LocaleProvider } = await import('../src/lib/locale.tsx');
const { ConditionChips } = await import('../src/components/sheet/SheetParts.tsx');
let ssrLocales = 0;
for (const locale of ['ru', 'en', 'fr']) {
  const conditions = ['tides of chaos (attack)', 'poisoned (Fireball)', 'Fireball'];
  const frozen = JSON.stringify(conditions);
  const stream = await renderToReadableStream(h(LocaleProvider, { initialLocale: locale }, h(ConditionChips, { conditions, rounds: { 'tides of chaos (attack)': { rounds: 2 } } })));
  await stream.allReady;
  const html = await new Response(stream).text();
  if (locale === 'ru') {
    assert.ok(html.includes('Приливы хаоса (Атака)'));
    assert.ok(html.includes('Отравленный (Fireball)'));
    assert.ok(html.includes('Fireball'));
    assert.ok(!html.includes('Огненный шар'));
    assert.ok(html.includes(' (2 раунда)'));
  } else assert.ok(html.includes('tides of chaos (attack)'));
  assert.equal(JSON.stringify(conditions), frozen);
  ssrLocales++;
}
console.log(JSON.stringify({ approvedEffectLabels: approved, canonicalEffectRows: CONDITION_EFFECTS.length, authoredCollisionCases: authored.length, ssrLocales, canonicalDataUnchanged: true, foreignBehaviorPreserved: true }));
