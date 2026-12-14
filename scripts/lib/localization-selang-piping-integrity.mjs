import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ruleQuantities } from './localization-rule-quantities.mjs';
import { assertPublishedSourceFormatting } from './localization-source-formatting.mjs';
import { parseRulesBlocks } from '../../src/lib/help/rules-text.ts';
const hash = value => createHash('sha256').update(value).digest('hex');

export function assertSelangPipingIntegrity(review, repairs, registry) {
  assert.deepEqual(review.counts, { fields: 1, creatures: 1, publications: 1, titles: 1, sourceRepairs: 1, restoredOptions: 5 });
  assert.equal(review.entries.length, 1);
  const row = review.entries[0], block = review.canonicalBlock, witness = review.sourceWitness, fragment = block.actions[3];
  assert.equal(hash(JSON.stringify(block)), '7295eec4603e860258d02af42a9a486933f1f65a7722528633b14a8f0bd136bf');
  assert.equal(review.canonicalBlockSha256, hash(JSON.stringify(block)));
  assert.equal(row.sourceIndex, 3985); assert.equal(row.slug, 'selang-tob1-2023'); assert.equal(row.name, 'Selang');
  assert.equal(row.document, 'tob-2023'); assert.equal(row.sourceTitle, 'Tome of Beasts 2023');
  assert.equal(row.registryKey, 'pack:tob-2023:selang-tob1-2023'); assert.equal(row.field, 'printed.actions[3]');
  assert.equal(row.ability, 'Alien Piping'); assert.equal(row.russianName, 'Потусторонняя музыка'); assert.equal(row.sourceEngine, 'runs');
  assert.equal(fragment.name, row.ability); assert.equal(fragment.engine, row.sourceEngine);
  assert.equal(witness.url, 'https://5esrd.old.opengamingnetwork.com/database/creature/selang-3pp');
  assert.equal(witness.corroboratingUrl, 'https://geminaea.com/rules/compendium/creatures/selang-tome-of-beasts-2023/');
  assert.equal(witness.completeSourceEdition, 'Tome of Beasts 1 (2023)');
  assert.deepEqual(witness.identity, { armor_class: 15, hit_points: 76, strength: 18, dexterity: 15, constitution: 18, intelligence: 12, wisdom: 14, charisma: 19, cr: 4 });
  assert.equal(hash(witness.missingEnglish), '9fcd83ceba1b4e47263a81020712fa6753df865c3bf092c0cff906dc46e33a77');
  assert.equal(witness.missingEnglishSha256, hash(witness.missingEnglish));
  assert.equal(witness.englishRecoveryKind, 'independent-mechanical-reconstruction');
  assert.ok(witness.redistributionScope.includes('no copied third-party Russian prose'));
  assert.equal(row.english, fragment.desc + '\n\n' + witness.missingEnglish);
  assert.equal(hash(row.russian), '58dad6bb0b6e65ddab9663dd809e3cc2b120baeed8ba8df14d161ecabe9346a6');
  for (const field of ['english', 'russian', 'russianName']) assert.equal(hash(row[field]), row[field === 'english' ? 'sourceSha256' : field + 'Sha256']);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english)); assertPublishedSourceFormatting(row);
  const english = parseRulesBlocks(row.english), russian = parseRulesBlocks(row.russian);
  assert.deepEqual(russian.map(value => value.kind), ['paragraph', 'list']);
  assert.equal(russian[1].items.length, 5); assert.equal(english[1].items.length, 5); assert.equal(witness.options.length, 5);
  const names = [['Capering', 'Плясовая мелодия'], ['Captivating', 'Пленительная мелодия'], ['Disorienting', 'Дезориентирующая мелодия'], ['Drowsy', 'Дремотная мелодия'], ['Haunting', 'Пугающая мелодия']];
  assert.deepEqual(witness.options.map(value => [value.english, value.russian]), names);
  for (const [index, [en, ru]] of names.entries()) {
    assert.ok(english[1].items[index].startsWith('**' + en + '.**'));
    assert.ok(russian[1].items[index].startsWith('**' + ru + '.**'));
    assert.deepEqual(ruleQuantities(russian[1].items[index]), ruleQuantities(english[1].items[index]));
    assert.equal(russian[1].items[index], `**${ru}.** ${witness.options[index].russianRule}`);
  }
  for (const text of ['только одно видимое селангу существо', '60 футов', 'Мудрости Сл 14']) assert.ok(russian[0].text.includes(text), text);
  for (const text of ['В следующий свой ход', 'всё перемещение', 'не покидая своего пространства', 'броски атаки и спасброски Ловкости с помехой']) assert.ok(russian[1].items[0].includes(text), text);
  assert.ok(russian[1].items[1].includes('очарована до конца своего следующего хода'));
  assert.ok(russian[1].items[2].includes('недееспособна до конца своего следующего хода')); assert.ok(russian[1].items[2].includes('в случайном направлении'));
  for (const text of ['10 минут', 'получает урон', 'другое существо действием растормошит']) assert.ok(russian[1].items[3].includes(text), text);
  for (const text of ['испугана до конца своего следующего хода', 'действие Рывок', 'самым безопасным доступным путём', 'есть куда двигаться']) assert.ok(russian[1].items[4].includes(text), text);
  assert.doesNotMatch(row.russian, /24 часа|раз в день|Заражение|Смятение|Неудержимая пляска|Жуткий смех|повторять спасбросок/);
  const owner = registry[row.registryKey]; assert.equal(owner.sourceName, row.name); assert.equal(owner.sourceDocument, row.sourceTitle);
  assert.ok(!owner.abilities['Alien Piping\0' + fragment.desc]);
  assert.deepEqual(owner.abilities['Alien Piping\0' + row.english], { name: row.russianName, desc: row.russian });
  const requires = ['traits', 'actions', 'bonus', 'reactions', 'legendary'].flatMap(section => (block[section] ?? []).filter(value => value !== fragment).map(fragment => ({ section, fragment })));
  assert.equal(requires.length, 4); assert.equal(review.existingDependencies.length, 4);
  for (const { fragment } of requires) {
    const words = owner.abilities[fragment.name + '\0' + fragment.desc]; assert.ok(words, fragment.name);
    assert.ok(review.existingDependencies.some(value => value.sourceTitle === fragment.name && value.english === fragment.desc && value.russianName === words.name && value.russian === words.desc));
  }
  const repair = { id: 'selang-2023-alien-piping-complete-melodies', sourceName: row.name, sourceDocument: row.sourceTitle, section: 'actions', mode: 'replace', fragments: [fragment], requires, translation: { name: row.russianName, desc: row.russian } };
  assert.deepEqual(review.repairs, [repair]); assert.deepEqual(repairs.filter(value => value.id === repair.id), [repair]);
}
