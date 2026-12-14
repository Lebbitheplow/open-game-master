import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const review = read("docs/localization/upgrades/v0.44.1/shape-definitions-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 136);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 12);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 128);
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
  assert.deepEqual(ruleQuantities(row.russianName), ruleQuantities(row.ability));
  assert.doesNotMatch(row.russian.replace(/Creature Codex/g, "").replace(/<br>/g, "").replace(/\b\d*d\d+\b/gi, ""), /[A-Za-z]{3,}/);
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
    actual.source = { name: entry.name, document: entry.document };
    // A prior source-boundary repair can join earlier rows in this section.
    // The original canonical index above stays exact; the display must contain
    // this whole reviewed shape rule once, regardless of preceding joins.
    assert.equal(printedBlockDisplay(actual, "ru")[field[1]].filter(item => item.name === row.russianName && item.desc === row.russian).length, 1, "The complete source-specific shape rule is neither lost nor duplicated");
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
const selected = slug => review.entries.find(row => row.slug === slug && !row.dependency);
const has = (slug, pattern) => assert.match(selected(slug).russian, pattern, slug);
const lacks = (slug, pattern) => assert.doesNotMatch(selected(slug).russian, pattern, slug);
assert.equal(review.entries.filter(row => row.dependency).length, 8);
assert.equal(review.entries.filter(row => !row.dependency).length, 128);
assert.equal(new Set(review.entries.filter(row => !row.dependency).map(row => row.english)).size, 109);
// Published actions have materially different rules despite their similar titles.
has('adult_brass_dragon_bf', /снаряжение превращается.*бонусное действие/);
lacks('adult_brass_dragon_bf', /сливается|мировоззрение|Кости Хитов|действия логова/);
has('adult-imperial-dragon', /сливается.*мировоззрение.*Кости Хитов.*действия логова/);
has('adult-imperial-dragon', /только на внешность и не меняют параметры/);
lacks('young_brass_dragon_bf', /Легендарное сопротивление/);
has('archdruid_bf', /модификаторы Интеллекта, Мудрости и Харизмы/);
has('archdruid_bf', /элементаля.*не выше 6.*до 6 часов.*короткий или продолжительный отдых/);
has('adult_brass_dragon_bf', /значения Интеллекта, Мудрости и Харизмы/);
has('coven-night-hag-a5e', /нет истинного облика; умерев, она остаётся в текущем облике/);
lacks('coven-night-hag-a5e', /вернуться|возвращается/);
has('hraesvelgr-the-corpse-swallower', /хиты опускаются до 0.*бонусным действием/);
has('hraesvelgr-the-corpse-swallower', /снаряжение сливается/);
has('hraesvelgr-tob1-2023', /снаряжение не превращается.*Умерев/);
lacks('hraesvelgr-tob1-2023', /до 0|бонусным/);
has('dream-eater', /может в свой ход/);
lacks('dream-eater', /действием|бонусным/);
has('vampire_bf', /Надетое снаряжение превращается.*переносимые предметы не превращаются/);
for (const slug of ['elder-vampire-a5e', 'vampire-assassin-a5e', 'vampire-mage-a5e', 'vampire-warrior-a5e']) {
  has(slug, /не может использовать реакции и легендарные действия и не может говорить/);
  has(slug, /переносит, превращается вместе с ним/);
  assert.equal(selected(slug).russianName, 'Смена облика');
  lacks(slug, /Полное превращение|заклинание/);
}
has('werebat', /скорость полёта сохраняется только в истинном облике и облике летучей мыши/);
has('wereshark', /скорость плавания сохраняется только.*не сохраняется скорость ходьбы/);
has('oni_bf', /кроме глефы.*глефа — к своему обычному размеру/);
has('stuhac', /не может изменить внешность или возможности.*урон.*переносится/);
has('naina', /кроме оружия дыхания/);
lacks('naina-tob1-2023', /кроме оружия дыхания/);
has('shiftshroom', /получив урон.*реакцией/);
has('shiftshroom', /только действия «Уклонение», «Отход» и «Скрыться»/);
has('shiftshroom', /При успешном спасброске.*иммунитет.*24 часа/);
has('snow-terror', /те, кто знал это существо.*с помехой спасброски Мудрости/);
has('wind-weasel', /от немагических атак.*не может совершать атаки укусом или когтями/);
lacks('kamaitachi', /не может совершать атаки/);
has('fidele-angel', /кроме атак в облике орла/);
lacks('fidele-angel', /Умерев|снаряжение|показател.*опасности/);
has('alabroza-bloodfiend', /сопротивлением немагическому урону.*невесомо.*парить.*пространство враждебного существа.*не может проходить сквозь воду/);
has('couatl_bf', /Устойчивость небожителя.*Непостижимость.*Кости Хитов.*Радужный щит/);
has('deva_bf', /Устойчивость ангела.*Ангельские чувства.*Бессмертная природа/);
const dependency = name => review.entries.find(row => row.dependency && row.ability === name).russian;
assert.match(dependency('Mephitic Claw'), /11 \(2d6 \+ 4\).*Сл 15.*на 1 раунд.*облаком паразитов/);
assert.match(dependency('Rainbow Shield'), /видимое.*30 футов.*включая самого коатля.*с помехой.*за последнюю минуту.*не атаковало.*не причиняло.*промахивается/);
assert.match(dependency('Angelic Senses'), /точно определять.*аберраций, небожителей, исчадий и нежити.*30 футов.*освящено или осквернено/);
assert.match(dependency('Mirror Image'), /Пока существо дееспособно.*с помехой.*попадают атакой.*до конца следующего хода/);
assert.match(dependency('Molten Spit'), /впервые за ход.*22 \(4d10\)/);
assert.match(dependency('Horrifying Visage'), /кроме нежити.*способное его видеть.*в конце каждого своего хода.*или эффект на нём окончится.*24 часа/);
console.log(`Shape-changing definitions:136complete fields/128creatures/7publications,128shape fields and8same-owner dependencies;109distinct shape bodies; gear/statistics/speech/action economy/source variants,authored and foreign boundaries passed. Actual source fields:${liveFields}.`);
