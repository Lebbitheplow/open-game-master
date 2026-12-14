import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { register } from 'node:module';
import { assertCambiumHumors } from './lib/localization-cambium-humors.mjs';
register('./lib/register-alias.mjs', import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const { printedBlockDisplay } = await import('../src/lib/i18n/printed-ability-display-logic.ts');
const { normalizePrintedBlock, printedBlockOf, PRINTED_LIMITS } = await import('../src/lib/bestiary/printed-block.ts');
const read = file => JSON.parse(fs.readFileSync(new URL('../' + file, import.meta.url)));
const hash = text => createHash('sha256').update(text).digest('hex');
const review = read('docs/localization/upgrades/v0.44.1/cambium-humors-recovery-review.json');
const repairs = read('src/lib/i18n/printed-source-repairs-ru.json');
const registry = read('src/lib/i18n/printed-abilities-ru.json');
assertCambiumHumors(review, repairs); assert.equal(PRINTED_LIMITS.name, 80);
const empty = group => ({ source: { name: group.name, document: group.sourceTitle }, traits: [], actions: [], bonus: [], reactions: [], legendary: [] });
let savedVariants = 0, negativeCases = 0, liveSourceGroups = 0;
for (const group of review.groups) {
  const base = empty(group);
  for (const requirement of group.canonicalRequirements) base[requirement.section].push(structuredClone(requirement.fragment));
  base[group.section].push(...structuredClone(group.canonicalFragments));
  const verify = block => { const before = JSON.stringify(block), shown = printedBlockDisplay(block, 'ru'); assert.equal(shown[group.section].length, block[group.section].length - 4); assert.equal(shown[group.section].filter(row => row.name === group.russianName && row.desc === group.russian).length, 1); assert.equal(JSON.stringify(block), before); savedVariants++; };
  verify(base); verify(normalizePrintedBlock(base));
  const rawNames = structuredClone(base); for (let index = 0; index < 5; index++) rawNames[group.section][group.start + index].name = group.canonicalRawRows[index].name.trim(); verify(rawNames); verify(normalizePrintedBlock(rawNames));
  if (group.sourceCleanup) { const clean = structuredClone(base); clean[group.section][group.start + 4].desc = 'The target is poisoned for 1 minute.'; verify(clean); verify(normalizePrintedBlock(clean)); }
  for (const locale of ['en', 'fr', 'es', 'de', 'zh']) assert.strictEqual(printedBlockDisplay(base, locale), base);
  const refuse = candidate => { const before = JSON.stringify(candidate); assert.ok(!printedBlockDisplay(candidate, 'ru')[group.section].some(row => row.desc === group.russian)); assert.equal(JSON.stringify(candidate), before); negativeCases++; };
  for (let index = 0; index < 5; index++) {
    for (const field of ['name', 'desc', 'engine']) { const edited = structuredClone(base), row = edited[group.section][group.start + index]; row[field] = field === 'engine' ? row.engine === 'runs' ? 'text' : 'runs' : row[field] + ' Authored edit.'; refuse(edited); }
    const missing = structuredClone(base); missing[group.section].splice(group.start + index, 1); refuse(missing);
    const duplicate = structuredClone(base); duplicate[group.section].push(structuredClone(group.canonicalFragments[index])); refuse(duplicate);
  }
  for (const requirement of group.canonicalRequirements) for (const field of ['name', 'desc', 'engine']) { const edited = structuredClone(base), row = edited[requirement.section].find(value => value.name === requirement.fragment.name && value.desc === requirement.fragment.desc); row[field] = field === 'engine' ? row.engine === 'runs' ? 'text' : 'runs' : row[field] + ' Authored edit.'; refuse(edited); }
  for (const source of [undefined, { name: 'Captain_Willow', document: group.sourceTitle }, { name: group.name, document: 'My notebook' }, { name: group.name, document: group.document === 'tob' ? 'Tome of Beasts 2023' : 'Tome of Beasts' }]) refuse({ ...base, source });
  const reordered = structuredClone(base); [reordered[group.section][group.start + 1], reordered[group.section][group.start + 2]] = [reordered[group.section][group.start + 2], reordered[group.section][group.start + 1]]; refuse(reordered);
  for (let index = 0; index < group.fragments.length; index++) for (const name of group.fragments[index].savedNames ?? []) { const duplicate = structuredClone(base); duplicate[group.section].push({ ...group.canonicalFragments[index], name }); refuse(duplicate); }
  const authored = { name: 'Captain_Willow', desc: 'My authored English rule · Авторское правило.', engine: 'runs' };
  assert.strictEqual(printedBlockDisplay({ ...base, [group.section]: [...base[group.section], authored] }, 'ru')[group.section].at(-1), authored);
  if (process.env.OGM_UPGRADE_PUBLIC_FIXTURE) {
    assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(process.env.OGM_UPGRADE_PUBLIC_FIXTURE)); assert.equal(hash(fs.readFileSync(process.env.CONTENT_DB_PATH)), review.publicPackSha256);
    const { getEntryDetail } = await import('../src/lib/content/index.ts'); const entry = getEntryDetail('monsters', group.slug), before = JSON.stringify(entry);
    const actual = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []); actual.source = { name: entry.name, document: entry.document };
    assert.deepEqual(actual[group.section].slice(group.start, group.start + 5), group.canonicalFragments); verify(actual);
    assert.equal(JSON.stringify(entry), before); assert.equal(hash(fs.readFileSync(process.env.CONTENT_DB_PATH)), review.publicPackSha256); liveSourceGroups++;
  }
}
let exactBindings = 0;
for (const row of review.entries) {
  assert.deepEqual(registry[row.registryKey].abilities[row.ability + '\0' + row.english], { name: row.russianName, desc: row.russian });
  const field = /^printed\.(\w+)\[/.exec(row.canonicalField ?? row.field); assert.ok(field);
  const block = { source: { name: row.name, document: row.sourceTitle }, traits: [], actions: [], bonus: [], reactions: [], legendary: [] };
  block[field[1]].push({ name: row.ability, desc: row.english, engine: row.sourceEngine }); const before = JSON.stringify(block);
  const check = value => { const shown = printedBlockDisplay(value, 'ru')[field[1]][0]; assert.equal(shown.name, row.russianName); assert.equal(shown.desc, row.russian); };
  check(block); check(normalizePrintedBlock(block)); assert.equal(JSON.stringify(block), before); exactBindings++;
}
// The saved 79-character spelling is accepted only with its exact source,
// description, section and executable marker; arbitrary trimmed names are not.
const oldAliasGroup = review.groups.find(row => row.document === 'tob');
const aliasFragment = oldAliasGroup.fragments.find(row => row.savedNames?.length);
const aliasBlock = empty(oldAliasGroup);
aliasBlock.actions.push({ ...aliasFragment, name: aliasFragment.savedNames[0] });
for (const mutate of [value => { value.actions[0].engine = value.actions[0].engine === 'text' ? 'runs' : 'text'; }, value => { value.actions[0].desc += ' My own rule.'; }, value => { value.actions[0].name += 'X'; }, value => { value.source.document = 'My notebook'; }, value => { value.bonus = value.actions; value.actions = []; }]) {
 const candidate = structuredClone(aliasBlock); mutate(candidate);
 assert.deepEqual(printedBlockDisplay(candidate, 'ru'), candidate); negativeCases++;
}
const old = review.groups.find(row => row.document === 'tob'), newer = review.groups.find(row => row.document === 'tob-2023');
assert.match(old.sourceOptions[2].russianBody, /1d4.*Замедлению.*3d6/s); assert.match(old.sourceOptions[3].russianBody, /Сл 18.*истощения.*3d6/s); assert.doesNotMatch(old.russian, /не требуется поддерживать концентрацию/);
assert.match(newer.sourceOptions[1].russianBody, /1 минуту.*не требуется поддерживать концентрацию/s); assert.match(newer.sourceOptions[2].russianBody, /1 минуту.*недееспособной.*вдвое/s); assert.doesNotMatch(newer.sourceOptions[2].russianBody, /Замедлен/); assert.match(newer.sourceOptions[3].russianBody, /отравлена на 1 минуту/);
assert.doesNotMatch(newer.russian, /3d6|истощения|30 футов|Carrion|Жук-падальщик/); assert.ok(newer.sourceCleanup.removedSuffix.includes('Carrion Beetle'));
let proofNegativeCases = 0;
for (const mutate of [value => { value.groups[0].canonicalRawRows[3].name = value.groups[0].canonicalRawRows[3].name.slice(0, 80); }, value => { value.groups[0].sourceOptions[2].russianBody = value.groups[0].sourceOptions[2].russianBody.replace('3d6', '1d4'); }, value => { value.groups[1].sourceCleanup.nextCreatureSlug = 'MyNpc'; }, value => { value.entries[0].russian += ' 99'; }, value => { value.groups[0].fragments[3].savedNames = ['My authored rule']; }, value => { value.groups[0].sourceTitle = 'Tome of Beasts 2023'; }]) { const changed = structuredClone(review); mutate(changed); assert.throws(() => assertCambiumHumors(changed, repairs)); proofNegativeCases++; }
console.log(JSON.stringify({ canonicalSourceFields: 13, completePublishedRules: 5, exactBindings, savedVariants, negativeCases, proofNegativeCases, liveSourceGroups, canonicalDataAndForeignLocalesUnchanged: true }));
