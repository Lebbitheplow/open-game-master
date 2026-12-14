import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { parseRulesBlocks } = await import("../src/lib/help/rules-text.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const hash = text => createHash("sha256").update(text).digest("hex");
const review = read("docs/localization/upgrades/v0.44.1/qualified-innate-spellcasting-review.json");
const simple = read("docs/localization/upgrades/v0.44.1/innate-spellcasting-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
assert.equal(review.entries.length, 98);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 97);
assert.equal(Object.keys(review.documents).length, 4);
assert.deepEqual(new Set(review.entries.filter(row => row.ability === "Innate Spellcasting").map(row => row.slug)), new Set(simple.rejected.map(row => row.slug)), "Every previously rejected creature is now covered; exact field identities are checked against the public fixture below");
for (const rejected of simple.rejected) assert.equal(review.entries.find(row => row.slug === rejected.slug && row.ability === "Innate Spellcasting").english, rejected.english);
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
const sourceOnlyNames = {};
let canonicalReferences = 0, sourceOnlyReferences = 0, liveFields = 0;
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.equal(row.license, "Open Gaming License");
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(parseRulesBlocks(row.russian).map(block => block.kind), parseRulesBlocks(row.english).map(block => block.kind));
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ""), /[a-z]{3,}/i);
  const record = registry[row.registryKey];
  assert.equal(record.sourceName, row.name);
  assert.equal(record.sourceDocument, row.sourceTitle);
  assert.ok(record.legendary && typeof record.legendary === "object", "The shared renderer's complete registry schema is preserved for new source records");
  assert.deepEqual(record.abilities[`${row.ability}\0${row.english}`], { name: row.russianName, desc: row.russian });
  const [, section, index] = /^printed\.(traits|actions)\[(\d+)\]$/.exec(row.field);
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
  const references = [...(row.parameters.references ?? []), ...(row.parameters.groups ?? []).flatMap(group => group.references)];
  for (const ref of references) {
    assert.ok(row.russian.includes(`«${ref.russianName}»`));
    if (ref.sourceSlugs.length) {
      assert.equal(ref.referenceKind, undefined);
      if (getEntryDetail) for (const slug of ref.sourceSlugs) {
        const spell = getEntryDetail("spells", slug);
        assert.equal(spell.name, ref.englishName);
        assert.equal(contentName("spells", spell, "ru"), ref.russianName);
      }
      canonicalReferences++;
    } else {
      assert.ok(["source-defined-variant", "unresolved-published-name"].includes(ref.referenceKind));
      if (ref.referenceKind === "source-defined-variant") {
        assert.ok(ref.sourceQualifier);
        assert.ok(ref.russianQualifier);
      }
      sourceOnlyNames[ref.englishName] = (sourceOnlyNames[ref.englishName] ?? 0) + 1;
      sourceOnlyReferences++;
    }
  }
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
assert.equal(canonicalReferences, 730);
assert.equal(sourceOnlyReferences, 10);
assert.deepEqual(sourceOnlyNames, review.counts.sourceOnlyNames);
const from = (slug, ability = "Innate Spellcasting") => review.entries.find(row => row.slug === slug && row.ability === ability).russian;
assert.match(from("dorreq"), /Шаг по пустоши.*Древесный путь.*30 футами.*заменяет обычное перемещение/);
assert.doesNotMatch(from("dorreq"), /действием/);
assert.match(from("einherjar"), /список заклинаний в источнике не указан/);
for (const slug of ["faerie-dragon-a5e", "faerie-dragon-familiar-a5e"]) {
  assert.match(from(slug), /С возрастом.*дополнительные.*В 5 лет.*в 10 лет.*в 30 лет.*в 50 лет/);
  assert.doesNotMatch(from(slug), /уровн/);
}
assert.equal(from("faerie-dragon-a5e"), from("faerie-dragon-familiar-a5e"));
assert.equal(from("scheznyki").split("только при надетой шапке-невидимке").length - 1, 2);
assert.match(from("scheznyki"), /«Луч холода»; по 5 раз/);
assert.match(from("scheznyki"), /радиус 3000 футов для поиска шапки-невидимки/);
assert.match(from("shellycoat"), /без компонентов.*«Тьма», «Туманное облако».*если при нём его одеяние.*«Подводное дыхание»/);
assert.doesNotMatch(from("shellycoat"), /Сл|Харизма|Мудрость|Интеллект/);
assert.match(from("spawn-of-arbeyach"), /только рои насекомых.*Общение феромонами.*60 футов.*весь улей.*беззвучный и мгновенный.*Бонусным действием.*одним роем.*60 футов/);
assert.match(from("nightgarm"), /«Наблюдение» \(цели — только лжелюды\)/);
assert.match(from("nightgarm", "Spawn Falseman"), /целый раунд.*Через девять часов.*воспоминаниями и характеристиками.*14 лжелюдов.*200 футов/);
assert.match(from("crystalline-devil"), /^Пока существо находится в облике драгоценного камня/);
assert.doesNotMatch(from("ice-maiden"), /без .*компонент/, "An absent component exemption remains absent");
const betweenRests = review.entries.filter(row => row.parameters.groups?.some(group => group.rate.includes("/rest")));
assert.ok(betweenRests.length);
for (const row of betweenRests) {
  assert.match(row.russian, /между отдыхами/);
  assert.doesNotMatch(row.russian, /коротк[оа-я]* отдых|продолжительн[а-я]* отдых/);
}
console.log(`Qualified innate spellcasting: 98 whole fields, 97 complete innate definitions, 730 canonical and 10 explicitly source-only references, exact quantities and formatting, age/target/hat/embedded-feature restrictions, immutable machine data and ru/en/fr/es/de passed. Actual public fields: ${liveFields}.`);
