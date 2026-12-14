import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ruleQuantities } from './localization-rule-quantities.mjs';
import { assertPublishedSourceFormatting } from './localization-source-formatting.mjs';
import { parseRulesBlocks } from '../../src/lib/help/rules-text.ts';
const hash = value => createHash('sha256').update(value).digest('hex');
export function assertPixieChoicesIntegrity(review, repairs, registry) {
  assert.deepEqual(review.counts, { fields: 2, creatures: 1, publications: 1, titles: 2, sourceRepairs: 2, canonicalFragments: 4, restoredChoiceGroups: 2, restoredChoiceItems: 7 });
  assert.equal(review.entries.length, 2);
  const [blessing, curse] = review.entries, block = review.canonicalBlock, witness = review.sourceWitness;
  assert.equal(review.canonicalBlockSha256, '6e1e5304626eb3c2634f74787db3238cef669bafc280e0474ff68550699675bf');
  assert.equal(hash(JSON.stringify(block)), review.canonicalBlockSha256);
  assert.equal(block.traits.length, 2); assert.equal(block.actions.length, 5); assert.equal(block.bonus.length, 1);
  assert.deepEqual([blessing.sourceIndex, curse.sourceIndex], [3592, 3593]);
  assert.deepEqual([blessing.field, curse.field], ['printed.actions[1]', 'printed.actions[2]']);
  assert.deepEqual([blessing.ability, curse.ability], ['Faerie Blessing (3/Day)', 'Faerie Curse']);
  assert.deepEqual([blessing.russianName, curse.russianName], ['Волшебное благословение (3/день)', 'Волшебное проклятие']);
  assert.equal(witness.url, 'https://www.a5e.tools/node/1608');
  assert.equal(witness.completeSourceEdition, 'Level Up Advanced 5e Monstrous Menagerie (2021), official A5E SRD chapter19.1');
  assert.equal(witness.sourcePdf.url, 'https://static1.squarespace.com/static/63d11ec201a57a0efa51a168/t/64cc36970e922121bb4b6b9e/1691104922962/a5e_srd_19.1_monsters_A-F.pdf');
  assert.equal(witness.sourcePdf.sha256, '7c57b6776c26af427960c6a5460c38a697d71c247db58e54f2f861d618b90bb0');
  assert.equal(witness.sourcePdf.bytes, 1267712); assert.deepEqual(witness.sourcePdf.pages, [123, 124]);
  assert.equal(witness.sourcePdf.identityHeading, 'PIXIE CHALLENGE 1/4');
  assert.deepEqual(witness.identity, { armor_class: 15, hit_points: 2, strength: 2, dexterity: 20, constitution: 10, intelligence: 10, wisdom: 12, charisma: 14, cr: 1 });
  assert.deepEqual(witness.primaryIdentity, { ...witness.identity, cr: 0.25 });
  assert.ok(review.sourceIssues.some(value => value.policy.includes('does not change challenge, XP or any canonical data')));
  assert.equal(witness.englishRecoveryKind, 'independent-mechanical-reconstruction-plus-exact-existing-source-fragments');
  assert.ok(witness.licenseProvenance.includes('official downloadable A5E SRD'));
  assert.equal(hash(witness.blessingChoicesEnglish), '7c506641e7c686d77a33dc776459dce9bfcbbd205bba15dff7a2e5f374a50153');
  assert.equal(hash(witness.curseChoicesEnglish), '5a1baa906dba774440647e38b67f69ecce81f19856d99bf1f630da83140cedce');
  for (const field of ['blessingChoices', 'curseChoices', 'curseChoiceIntroduction']) assert.equal(witness[field + 'Sha256'], hash(witness[field + 'English']));
  assert.equal(blessing.english, block.actions[1].desc + '\n\n' + witness.blessingChoicesEnglish);
  assert.equal(curse.english, block.actions[2].desc + '\n\n' + witness.curseChoiceIntroductionEnglish + '\n\n' + witness.curseChoicesEnglish);
  assert.ok(witness.curseChoicesEnglish.endsWith('* ' + block.actions[3].name + '. ' + block.actions[3].desc + '\n* ' + block.actions[4].name + '. ' + block.actions[4].desc));
  const owner = registry['pack:menagerie:pixie-a5e'];
  const groups = [[block.actions[1]], block.actions.slice(2, 5)];
  const all = ['traits', 'actions', 'bonus', 'reactions', 'legendary'].flatMap(section => (block[section] ?? []).map(fragment => ({ section, fragment })));
  const expectedRepairs = [];
  for (const [index, row] of review.entries.entries()) {
    assert.equal(row.slug, 'pixie-a5e'); assert.equal(row.name, 'Pixie'); assert.equal(row.document, 'menagerie'); assert.equal(row.sourceTitle, 'Level Up Advanced 5e Monstrous Menagerie'); assert.equal(row.registryKey, 'pack:menagerie:pixie-a5e'); assert.equal(row.sourceEngine, 'runs');
    assert.equal(owner.sourceName, row.name); assert.equal(owner.sourceDocument, row.sourceTitle);
    for (const field of ['english', 'russian', 'russianName']) assert.equal(hash(row[field]), row[field === 'english' ? 'sourceSha256' : field + 'Sha256']);
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
    assert.deepEqual(ruleQuantities(row.russianName), ruleQuantities(row.ability));
    assertPublishedSourceFormatting(row);
    assert.deepEqual(owner.abilities[row.ability + '\0' + row.english], { name: row.russianName, desc: row.russian });
    assert.doesNotMatch(row.russian, /[A-Za-z]{3,}/);
    const parts = parseRulesBlocks(row.russian), list = parts.filter(value => value.kind === 'list');
    assert.equal(list.length, 1); assert.equal(list[0].items.length, index ? 4 : 3);
    const fragments = groups[index], requires = all.filter(value => !fragments.includes(value.fragment));
    assert.equal(requires.length, index ? 5 : 7);
    expectedRepairs.push({ id: index ? 'a5e-pixie-complete-curse-choices' : 'a5e-pixie-complete-blessing-choices', sourceName: row.name, sourceDocument: row.sourceTitle, section: 'actions', mode: 'replace', fragments, requires, translation: { name: row.russianName, desc: row.russian } });
  }
  assert.deepEqual(review.repairs, expectedRepairs);
  assert.deepEqual(repairs.filter(value => expectedRepairs.some(expected => value.id === expected.id)), expectedRepairs);
  for (const fragment of groups.flat()) assert.ok(!owner.abilities[fragment.name + '\0' + fragment.desc], 'No partial prefix or orphan heading receives a complete rule without guards');
  const unchanged = all.filter(value => !groups.flat().includes(value.fragment));
  assert.equal(unchanged.length, 4); assert.equal(review.existingDependencies.length, 4);
  for (const { fragment } of unchanged) {
    const words = owner.abilities[fragment.name + '\0' + fragment.desc]; assert.ok(words);
    assert.ok(review.existingDependencies.some(value => value.sourceTitle === fragment.name && value.english === fragment.desc && value.russianName === words.name && value.russian === words.desc));
  }
  for (const text of ['согласное существо', '30 футов', 'одну из следующих способностей на 1 час', 'истинное зрение в пределах 120 футов', 'Сопротивление магии', 'говорить на языке Сильван']) assert.ok(blessing.russian.includes(text), text);
  assert.doesNotMatch(blessing.russian, /тёмное зрение|читать|писать/);
  for (const text of ['ещё не находящееся под действием', 'Мудрости Сл 12', 'на 1 час', 'пикси умирает или становится недееспособной', 'один из её союзников причиняет цели урон', 'действием оканчивает проклятие', 'Снятия проклятия, Рассеивания магии и Малого восстановления', 'иммунитет к любому Волшебному проклятию', '24 часа', 'пикси выбирает один из следующих эффектов', 'Цель ослеплена.', 'Цель очарована пикси.', 'уже очарована этой пикси', 'действием растормошит', 'получит урон', 'Параметры цели не меняются', 'больше не может говорить', 'звериные звуки']) assert.ok(curse.russian.includes(text), text);
  assert.doesNotMatch(curse.russian, /иммунитет.*этой пикси|два эффекта|все эффекты/);
}
