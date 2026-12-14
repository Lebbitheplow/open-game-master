import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { createRequire, register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const { parseRulesBlocks } = await import("../src/lib/help/rules-text.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const hash = text => createHash("sha256").update(text).digest("hex");
const review = read("docs/localization/upgrades/v0.44.1/evasion-escape-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
assert.equal(review.entries.length, 175);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 161);
assert.equal(Object.keys(review.documents).length, 8);
assert.deepEqual(review.counts.byName, { Evasion: 24, "Turning Defiance": 23, "Earth Glide": 21, Mimicry: 19, Parry: 19, Rejuvenation: 18, "Shadow Stealth": 18, "Nimble Escape": 18, "Cunning Action": 15 });
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
const unique = new Set();
let liveFields = 0;
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(row.russian.match(/\b\d*d\d+\b/gi), row.english.match(/\b\d*d\d+\b/gi));
  const shape = text => parseRulesBlocks(text).map(block => [block.kind, ...(block.kind === "list" ? [block.items.length] : [])]);
  assert.deepEqual(shape(row.russian), shape(row.english), `${row.slug}: original paragraphs and list items`);
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ""), /[a-z]{3,}/i);
  const identity = `${row.registryKey}\0${row.ability}\0${row.sourceSha256}`;
  assert.ok(!unique.has(identity)); unique.add(identity);
  const record = registry[row.registryKey];
  assert.equal(record.sourceName, row.name);
  assert.equal(record.sourceDocument, row.sourceTitle);
  assert.deepEqual(record.abilities[`${row.ability}\0${row.english}`], { name: row.russianName, desc: row.russian });
  const [, section, index] = /^printed\.(traits|actions|bonus|reactions|legendary)\[(\d+)\]$/.exec(row.field);
  const original = { name: row.ability, desc: row.english, engine: { kind: "source-rule", uses: 3 } };
  const block = { source: { name: row.name, document: row.sourceTitle }, traits: [], actions: [], reactions: [], legendary: [], [section]: [original] };
  const before = JSON.stringify(block);
  const shown = printedBlockDisplay(block, "ru")[section][0];
  assert.equal(shown.name, row.russianName);
  assert.equal(shown.desc, row.russian);
  assert.equal(shown.engine, original.engine);
  assert.equal(JSON.stringify(block), before);
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(printedBlockDisplay(block, locale), block);
  const custom = { ...block, source: { name: row.name, document: "My own book" } };
  assert.equal(printedBlockDisplay(custom, "ru"), custom);
  const edited = { ...block, [section]: [{ ...original, desc: `${original.desc} My additional rule.` }] };
  assert.equal(printedBlockDisplay(edited, "ru")[section][0], edited[section][0]);
  if (getEntryDetail) {
    const entry = getEntryDetail("monsters", row.slug);
    assert.equal(entry.name, row.name);
    assert.equal(entry.document, row.sourceTitle);
    const actual = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    assert.equal(actual[section][Number(index)].name, row.ability);
    assert.equal(actual[section][Number(index)].desc, row.english);
    actual.source = { name: entry.name, document: entry.document };
    assert.equal(printedBlockDisplay(actual, "ru")[section][Number(index)].desc, row.russian);
    liveFields++;
  }
}
const from = (slug, ability) => review.entries.find(row => row.slug === slug && row.ability === ability).russian;
assert.match(from("niya-atha-raja", "Evasion"), /не получает урона.*при провале.*половину.*не может.*пока увеличено/);
assert.doesNotMatch(from("ascetic-grandmaster-a5e", "Evasion"), /увеличено|преимуществ|помех/);
assert.match(from("avulzor", "Turning Defiance"), /^Дружественная нежить/);
assert.doesNotMatch(from("avulzor", "Turning Defiance"), /^Существо и/);
assert.match(from("ghost-knight", "Turning Defiance"), /даракхулы или упыри/);
assert.match(from("ghostknight-tob1-2023", "Turning Defiance"), /любая нежить/);
assert.match(from("grave-behemoth", "Turning Defiance"), /любые зомби/);
assert.match(from("monarch-skeleton", "Turning Defiance"), /любые скелеты/);
assert.match(from("mummy_lord_bf", "Turning Defiance"), /дружественная ему нежить/);
const cave = from("adult-cave-dragon", "Earth Glide");
assert.match(cave, /кроме металла.*15 футов.*10 футов.*Движение почвы.*30 футов.*ошеломлённым.*один раунд.*Телосложения/);
assert.doesNotMatch(cave, /Сл \d/);
assert.doesNotMatch(from("xorn_bf", "Earth Glide"), /туннел|Движение почвы|металла|ошеломл/);
assert.match(from("green_hag_bf", "Mimicry"), /Сл 14.*Разговор со зверями.*общий язык/);
assert.match(from("crocotta", "Mimicry"), /звукам окружающей среды.*Сл 13/);
assert.doesNotMatch(from("jackalope-a5e", "Mimicry"), /Мудрост/);
assert.match(from("leshy", "Mimicry"), /Харизмы \(Обман\).*встречной.*Интеллекта \(Природа\).*выбору Мастера.*преимуществом.*не голосу конкретного/);
assert.doesNotMatch(from("lordofthehunt-tob1-2023", "Parry"), /против одной рукопашной атаки/);
assert.match(from("clockwork-pugilist", "Parry"), /свободную руку/);
assert.doesNotMatch(from("clockwork-pugilist", "Parry"), /держать.*оружие/);
assert.doesNotMatch(from("clockwork-sentinel-a5e", "Parry"), /видеть|оружие/);
assert.match(from("bandit-lord", "Parry"), /держать оружие/);
assert.match(from("bandit_captain_bf", "Parry"), /держать рукопашное оружие/);
assert.match(from("edimmu", "Rejuvenation"), /2d4.*милю/);
assert.doesNotMatch(from("edimmu", "Rejuvenation"), /5 футов/);
assert.match(from("edimmu-tob1-2023", "Rejuvenation"), /2d4.*5 футов/);
assert.match(from("swamp-naga", "Rejuvenation"), /Исполнение желаний.*или удаление.*1 год/);
assert.match(from("swampgas-shade", "Rejuvenation"), /перезахоронить за пределами болота/);
assert.match(from("zalikum", "Rejuvenation"), /3 жертв.*1 душа.*1d10.*5 футов.*святой водой.*освящённой земле.*души освобождаются/);
assert.match(from("animal-lord-mammoth-queen", "Rejuvenation"), /Астральном плане.*1d6.*Материальном плане.*всех слоноподобных/);
assert.match(from("hinderling", "Rejuvenation"), /проклятия.*1 день.*100 футов/);
assert.match(from("mummy_lord_bf", "Rejuvenation"), /сердце.*24 часа.*5 футов/);
for (const name of ["Shadow Stealth", "Nimble Escape", "Cunning Action"]) for (const row of review.entries.filter(row => row.ability === name)) {
  assert.match(row.russian, /«Скрыться»/);
  assert.doesNotMatch(row.russian, /Засада|Скрыть карты/);
  assert.equal(/бонусным действием/.test(row.russian), /bonus action/.test(row.english), `${row.slug}: only source-explicit action cost in the body`);
}
assert.match(from("master-thief-a5e", "Cunning Action"), /Использование предмета/);
assert.doesNotMatch(from("spy_bf", "Cunning Action"), /Использование предмета/);
let completeFamilyFields = 0;
if (fixture) {
  const require = createRequire(import.meta.url), Database = require("better-sqlite3-multiple-ciphers");
  const db = new Database(fixture, { readonly: true, fileMustExist: true }), seen = new Set();
  const families = Object.fromEntries(Object.keys(review.completeUniqueFamilies).map(key => [key, 0]));
  for (const { slug } of db.prepare("SELECT slug FROM monsters").all()) {
    const entry = getEntryDetail("monsters", slug);
    if (seen.has(entry.slug)) continue;
    seen.add(entry.slug);
    const block = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    block.source = { name: entry.name, document: entry.document };
    const shown = printedBlockDisplay(block, "ru");
    for (const section of ["traits", "actions", "bonus", "reactions", "legendary"]) for (const [index, ability] of (block[section] ?? []).entries()) if (Object.hasOwn(families, ability.name)) {
      assert.doesNotMatch((shown[section][index].name + " " + shown[section][index].desc).replace(/\b\d*d\d+\b/gi, ""), /[a-z]{3,}/i, `${slug}/${ability.name}: complete served family`);
      families[ability.name]++;
      completeFamilyFields++;
    }
  }
  db.close();
  assert.deepEqual(families, review.completeUniqueFamilies);
  assert.equal(completeFamilyFields, 198);
}
console.log(`Evasion/escape: 175 complete source fields, 161 creatures, nine source families; exact conditions, source versions, numeric/dice/list integrity, unchanged source/actions/commands and locale/author boundaries passed. Actual fields: ${liveFields}; complete unique family fields: ${completeFamilyFields}.`);
