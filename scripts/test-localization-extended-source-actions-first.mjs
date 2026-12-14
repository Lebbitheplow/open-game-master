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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-first-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 55);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 41);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 18);
assert.equal(new Set(review.entries.map(row => row.document)).size, 7);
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
has(1, 'каждый из которых', 'только одну цель', 'Сл высвобождения 16');
has(2, 'спасбросок Силы', 'не может дышать, говорить или накладывать заклинания', 'половину дробящего урона и больше не схвачена', 'в начале каждого своего хода', 'двух целей Среднего или меньшего размера либо одну Большую');
has(4, 'Следующая атака', 'должна была попасть', '5 футов');
has(5, 'только одна', 'двумя руками', 'не может в тот же ход', 'Железным топором');
has(6, 'сбивается с ног или отталкивается', 'по выбору абаасы');
has(8, 'реакция', 'не нужно совершать проверку', 'независимо от уровня', 'Изменение формы камня', 'Каменная стена', 'Движение почвы');
has(10, 'В течение 1 минуты', 'Малым восстановлением', 'Через 1 минуту', 'Полным исцелением', 'целиком под водой', 'каждые 10 минут', '1d6 раундов', 'навсегда подчинён');
has(12, 'не может совершать реакции', 'на любом расстоянии', 'Каждый раз', 'не чаще одного раза', '24 часа', 'не менее чем в 1 миле');
has(13, 'одного источника', 'излучением можно уменьшить только вдвое');
has(15, 'две атаки Щупальцем', 'по одной цели', 'Слизистая оспа');
has(16, 'вплоть до трёх', '49 (14d6)', 'недееспособным до конца своего следующего хода');
assert.doesNotMatch(selected(16).russian, /ошеломлённ|испуганн/);
has(17, 'урону, полученному этим существом');
assert.equal(selected(18).russian, '+8 к попаданию, досягаемость 5 футов, одна цель. Попадание: 7 (1d8 + 3) урона плюс 28 (8d6) урона огнём.');
has(19, 'Харизмы со Сл 17', 'навсегда');
assert.doesNotMatch(selected(19).russian, /на 1 минуту|повторять спасбросок/);
has(20, '90 футов', 'навсегда становится глухим');
assert.doesNotMatch(selected(20).russian, /ошеломлён|урона звуком/);
has(22, 'не имеющее иммунитета', 'парализованным на 1 минуту', 'любому Леденящему взгляду');
has(24, 'Харизмы со Сл 16', 'ослеплённой на 1 минуту', 'следующие 24 часа');
assert.doesNotMatch(selected(24).russian, /навсегда/);
has(25, '30 футов', '31 (9d6) урона звуком', 'глухим на 1 час', 'не становится глухим');
has(26, 'в одном раунде', 'дважды', 'одного или разных', 'Телосложения со Сл 13');
has(40, 'критическое попадание');
assert.doesNotMatch(selected(40).russian, /спасброс|дважды/);
has(28, 'Рукопашная атака оружием', 'дистанция 20/60');
assert.equal(selected(28).russianName, 'Ядовитый плевок');
has(31, 'радиусом 10 футов и высотой 40 футов', '14 (4d6) урона огнём и 14 (4d6) урона излучением');
assert.equal(selected(36).russianName, 'Усыхание (4-й уровень; В, концентрация)');
has(36, 'Существа-Растения', 'с помехой', 'максимальный урон');
for (const pair of [[32, 37], [33, 38]]) {
  assert.equal(selected(pair[0]).english, selected(pair[1]).english);
  assert.equal(selected(pair[0]).russian, selected(pair[1]).russian);
}
has(33, 'временные хиты', 'урону ядом');
assert.doesNotMatch(selected(33).russian, /восстанавливает хиты/);
has(39, 'в том числе против вызвавшей реакцию атаки', 'до начала её следующего хода');
has(42, 'в начале своего следующего хода', 'немедленно не использует реакцию');
has(43, 'некротической энергией или излучением', 'по выбору послушника');
has(45, 'навредило бы ему самому или союзнику', 'ход существа немедленно оканчивается');
has(46, 'не находится под контролем', 'конце любого хода', 'дракон или его спутники');
has(50, 'Вместо нанесения колющего урона', 'Большого или меньшего размера', 'другую цель');
has(51, 'периодического урона кислотой', 'действием прекратить периодический урон');
assert.doesNotMatch(selected(51).russian, /в начале.*хода/);
has(54, 'отталкивается на 10 футов', 'сбивается с ног', 'половины своей скорости полёта');
for (const dependency of review.existingDependencies) {
  assert.deepEqual(registry[dependency.registryKey].abilities[`${dependency.sourceTitle}\0${dependency.english}`], { name: dependency.russianName, desc: dependency.russian });
}
for (const reference of review.sourceReferences) {
  assert.ok(selected(reference.fromSourceIndex).russian.includes(reference.russianSurface));
  assert.ok(selected(reference.toSourceIndex));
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
console.log(JSON.stringify({ fields: 55, liveFields, creatures: 18, publications: 7, unknownSources, exactExistingDependencies: review.existingDependencies.length, sourceInconsistenciesRecorded: 3, canonicalAndAuthoredDataUnchanged: true, fiveForeignLocalesUnchanged: true }));
