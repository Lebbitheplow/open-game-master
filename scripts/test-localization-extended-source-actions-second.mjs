import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
import { assertPublishedSourceFormatting } from "./lib/localization-source-formatting.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-second-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 41);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 36);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 15);
assert.equal(new Set(review.entries.map(row => row.document)).size, 4);
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
const bySlug = new Map();
let liveFields = 0;
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assertPublishedSourceFormatting(row);
  assert.deepEqual(ruleQuantities(row.russianName), ruleQuantities(row.ability));
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ""), /[A-Za-z]{3,}/);
  const record = registry[row.registryKey];
  assert.ok(record, `${row.slug}: exact source owner has a reviewed translation`);
  assert.equal(record.sourceName, row.name);
  assert.equal(record.sourceDocument, row.sourceTitle);
  assert.deepEqual(record.abilities[`${row.ability}\0${row.english}`], { name: row.russianName, desc: row.russian });
  const field = /^printed\.(\w+)\[(\d+)\]$/.exec(row.field);
  assert.ok(field);
  const block = { source: { name: row.name, document: row.sourceTitle, rulebook: "aboleth" }, traits: [], actions: [], bonus: [], reactions: [], legendary: [] };
  const original = { name: row.ability, desc: row.english, engine: { kind: "unchanged", id: "canonical-action", counter: 3 } };
  block[field[1]].push(original);
  const frozen = JSON.stringify(block);
  const result = printedBlockDisplay(block, "ru")[field[1]][0];
  assert.equal(result.name, row.russianName);
  assert.equal(result.desc, row.russian);
  assert.strictEqual(result.engine, original.engine);
  assert.equal(JSON.stringify(block), frozen);
  for (const locale of ["en", "fr", "es", "de", "zh"]) assert.strictEqual(printedBlockDisplay(block, locale), block);
  const authored = { ...block, [field[1]]: [{ ...original, desc: `${row.english} My own rule.` }] };
  assert.equal(printedBlockDisplay(authored, "ru")[field[1]][0].desc, authored[field[1]][0].desc);
  const renamed = { ...block, [field[1]]: [{ ...original, name: "My custom ability" }] };
  assert.equal(printedBlockDisplay(renamed, "ru")[field[1]][0].name, "My custom ability");
  if (getEntryDetail) {
    const entry = getEntryDetail("monsters", row.slug);
    const before = JSON.stringify(entry);
    assert.equal(entry.documentSlug, row.document);
    const actual = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    assert.equal(actual[field[1]][Number(field[2])].name, row.ability);
    assert.equal(actual[field[1]][Number(field[2])].desc, row.english);
    assert.equal(actual[field[1]][Number(field[2])].engine, row.sourceEngine);
    actual.source = { name: entry.name, document: entry.document };
    assert.equal(printedBlockDisplay(actual, "ru")[field[1]].filter(item => item.name === row.russianName && item.desc === row.russian).length, 1, "Every reviewed complete source field appears once");
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
const selected = index => review.entries.find(row => row.sourceIndex === index);
const has = (index, ...pieces) => {
  for (const piece of pieces) assert.ok(selected(index).russian.includes(piece), `${index}: ${piece}`);
};
has(56, 'продолжительный или короткий отдых', 'Малым восстановлением', 'предотвращает состояние');
has(57, 'не может войти', 'может продолжить перемещение', 'не находящиеся в пределах 5 футов');
has(58, 'реакцией до своего следующего хода');
has(59, 'Вместо атаки Укусом', 'Каменный шпиль');
has(60, 'Вместо нанесения колющего урона', 'Большого или меньшего размера', 'другую цель');
has(61, 'рубящего урона', 'ослеплённым до конца своего следующего хода');
has(62, 'постоянный каменный шпиль', 'высотой 25 футов и радиусом 5 футов', 'провалившее этот спасбросок на 10 или более', 'проверку Силы со Сл 12', 'КД 16 и 30 хитами');
assert.doesNotMatch(selected(62).russian, /спасбросок Силы со Сл 12/);
has(63, 'постоянную', 'Если дракон окровавлен');
has(64, 'ослеплена, опутана и не может дышать', 'проверку Силы со Сл 15');
assert.doesNotMatch(selected(64).russian, /стоящее/);
has(65, '71 (13d10) урона звуком', 'на 10 или более', 'сбитыми с толку до конца своего следующего хода');
has(66, 'Сбитые с толку существа', 'с помехой');
has(67, 'кратковременный эффект психического напряжения или безумия');
has(68, 'союзников врагами-предателями', 'от 1 до 4 считается результатом 8', 'в конце каждого своего хода');
has(70, 'иммунитетом к урону огнём', 'размер и показатель опасности', 'Кости Хитов', 'действия логова', 'значения Интеллекта, Мудрости и Харизмы', 'за исключением классовых особенностей и легендарных действий');
has(71, 'может использовать', 'Затем', 'три атаки');
has(72, 'очарованным', 'успешен или эффект для него оканчивается');
has(73, 'Дыхание излучением.', 'Слепящее дыхание.', 'Телосложения со Сл 19', 'Мудрости со Сл 19', 'ПО 2 или ниже', 'мгновенно уничтожается');
assert.doesNotMatch(selected(73).russian, /ослеплённым на 1 минуту/);
has(74, '4 хита', 'в начале каждого своего хода', 'шести раундов', 'Урон от кровотечения накапливается');
has(75, 'уменьшает вдвое и рубящий урон, и урон от кровотечения', 'только магическим исцелением', 'Через 1 раунд');
has(76, 'в один ход', 'одно существо', 'против другой цели');
has(77, 'Если цель была схвачена', 'дополнительно 13 (2d12) урона холодом');
has(78, 'на расстояние до 30 футов', 'столкнувшееся с твёрдым объектом');
has(79, 'При провале существо получает 17 (5d6)', '«При провале существо получает половину урона»', 'противоречат друг другу');
assert.doesNotMatch(selected(79).russian, /При успехе|при успехе/);
has(80, 'рукопашной атакой оружием', 'по атакующему');
has(81, 'транспортные средства Огромного или меньшего размера', '25 процентов', 'существа, столкнувшиеся с твёрдым объектом');
has(82, 'кроме самого дракона', 'впервые за ход', 'на 15 футов');
assert.doesNotMatch(selected(82).russianName, /1\/день/);
has(83, 'без периодического урона при успехе', 'теряет сознание', 'действием сосредоточиться на реальности');
has(84, 'Интеллекта со Сл 23', '22 (4d10) периодического урона', 'в конце каждого своего хода');
has(85, '33 (6d10) дробящего урона и 33 (6d10) урона холодом', 'не отталкивается и не сбивается с ног');
has(87, 'опутана, пока схвачена таким образом', 'становится недееспособным или снова использует');
for (const index of [88, 89]) {
  has(index, 'душевного истощения');
  assert.doesNotMatch(selected(index).russian, /степень раздора/);
}
has(89, 'успешного или проваленного спасброска');
for (const index of [90, 91]) has(index, 'урон излучением с конца своего прошлого хода');
has(90, 'не заставит существо совершить спасбросок');
has(91, 'свободное пространство', '45 футов');
has(92, 'восстанавливает такое же количество хитов');
has(94, 'древнего дракона пустоты', 'Мудрости', 'Сл 18');
has(5133, 'Сл 22', 'на 5 или более', 'навсегда становится испуганным', 'Смятение');
assert.doesNotMatch(selected(5133).russian, /кратковременн/);
for (const dependency of review.existingDependencies) {
  assert.deepEqual(registry[dependency.registryKey].abilities[`${dependency.sourceTitle}\0${dependency.english}`], { name: dependency.russianName, desc: dependency.russian });
}
for (const reference of review.sourceReferences) {
  assert.ok(selected(reference.fromSourceIndex).russian.includes(reference.russianSurface));
  assert.ok(selected(reference.toSourceIndex));
}
const light = selected(73);
const { parseRulesBlocks } = await import('../src/lib/help/rules-text.ts');
assert.equal(parseRulesBlocks(light.russian).length, 3);
let formatNegativeCases = 0;
for (const mutation of [
  row => { row.document = 'My authored book'; },
  row => { row.slug = 'another-light-dragon'; },
  row => { row.sourceFormattingRepair.rawSha256 = '0'.repeat(64); },
  row => { row.sourceFormattingRepair.sourceName = 'Captain_Willow'; },
  row => { row.russian = row.russian.replace('55 (10d10)', '56 (10d10)'); },
  row => { row.russian = row.russian.split('\n\n').reverse().join('\n\n'); },
  row => { row.russian = row.russian.replaceAll('\n\n', ' '); },
  row => { row.sourceFormattingRepair.rawEnglish += '\nAn extra invented breath.'; },
]) {
  const changed = structuredClone(light);
  mutation(changed);
  assert.throws(() => assertPublishedSourceFormatting(changed));
  formatNegativeCases++;
}
let unknownSources = 0;
for (const row of review.entries) {
  const section = /^printed\.(\w+)\[/.exec(row.field)[1];
  for (const source of [undefined, { name: 'Captain_Willow', document: row.sourceTitle }, { name: row.name, document: 'My authored notebook' }]) {
    const block = { source, traits: [], actions: [], bonus: [], reactions: [], legendary: [] };
    block[section].push({ name: row.ability, desc: row.english, engine: row.sourceEngine });
    assert.strictEqual(printedBlockDisplay(block, 'ru'), block);
    unknownSources++;
  }
}
if (fixture) assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
console.log(JSON.stringify({ fields: 41, liveFields, creatures: 15, publications: 4, unknownSources, formatNegativeCases, restoredBreathParagraphs: 3, existingDependencies: review.existingDependencies.length, sourceInconsistenciesRecorded: 3, canonicalAndAuthoredDataUnchanged: true, fiveForeignLocalesUnchanged: true }));
