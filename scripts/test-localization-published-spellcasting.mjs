import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { createRequire, register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { parseRulesBlocks } = await import("../src/lib/help/rules-text.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const hash = text => createHash("sha256").update(text).digest("hex");
const review = read("docs/localization/upgrades/v0.44.1/published-spellcasting-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const { publishedAbilityWords } = await import("../src/lib/i18n/published-ability-normalization.ts");
assert.equal(review.entries.length, 194);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 192);
assert.equal(Object.keys(review.documents).length, 8);
assert.equal(review.entries.filter(row => row.ability === "Spellcasting").length, 192);
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
let liveFields = 0, canonicalReferences = 0, sourceOnlyReferences = 0;
const sourceOnlyNames = {};
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assert.deepEqual(ruleQuantities(row.russianName), ruleQuantities(row.ability));
  assert.deepEqual(parseRulesBlocks(row.russian).map(block => block.kind), parseRulesBlocks(row.english).map(block => block.kind));
  assert.doesNotMatch(row.russian.replace(/<br>/g, "").replace(/\b\d*d\d+\b/gi, ""), /[a-z]{3,}/i);
  assert.equal(row.license, review.documents[row.document].license);
  const record = registry[row.registryKey];
  assert.equal(record.sourceName, row.name);
  assert.equal(record.sourceDocument, row.sourceTitle);
  assert.ok(record.legendary && typeof record.legendary === "object");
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
  const references = [...row.parameters.references ?? [], ...(row.parameters.groups ?? []).flatMap(group => group.references)];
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
      assert.ok(["external-definition-not-in-pack", "source-defined-ability"].includes(ref.referenceKind));
      if (ref.referenceKind === "external-definition-not-in-pack") {
        assert.equal(row.document, "blackflag");
        assert.ok(review.externalDefinitionReview.names.map(name => name.toLowerCase()).includes(ref.englishName));
        assert.equal(ref.sourceDefinitionUrl, `https://bfrd.net/spells/${ref.englishName.replaceAll(" ", "-")}`);
      } else {
        const definition = review.entries.find(entry => entry.slug === ref.sourceCreatureSlug && entry.ability === ref.sourceAbility);
        assert.ok(definition, "An authored spell variant links to its full source-defined action, never another spell's ID");
        assert.equal(definition.russianName.split(" (")[0], ref.russianName);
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
    assert.equal(printedBlockDisplay(actual, "ru")[section].filter(item => item.name === row.russianName && item.desc === row.russian).length, 1, "Each whole source-specific spellcasting rule remains visible once after preceding source-boundary repairs");
    liveFields++;
  }
}
assert.equal(canonicalReferences, 1754);
assert.equal(sourceOnlyReferences, 21);
assert.deepEqual(sourceOnlyNames, review.counts.sourceOnlyNames);
const rowFor = slug => review.entries.find(row => row.slug === slug && row.ability === "Spellcasting");
const from = slug => rowFor(slug).russian;
assert.match(from("accursed-guardian-naga-a5e"), /11-го уровня.*только вербальные компоненты.*заклинания жреца.*3-й уровень \(3 ячейки\)/);
assert.match(from("adult-mithral-dragon"), /6-го уровня.*18, \+10.*без материальных компонентов.*заклинания волшебника/);
assert.match(from("bonecollective-tob1-2023"), /Только в облике гуманоида, 3 раза в день.*«Восставший труп» действием/);
assert.doesNotMatch(from("stryx-tob1-2023"), /Сл|уровн|к броскам атаки/);
assert.match(from("buraq-tob1-2023"), /без компонентов.*Телепортация \(1\/день\).*своего всадника.*надетым и переносимым снаряжением.*знакомое ему место.*1 мили/);
assert.equal(rowFor("enchanter").parameters.groups.flatMap(group => group.references).filter(ref => ref.sourceMarked).length, 10);
assert.match(from("enchanter"), /«Радужные брызги»\*.*Заклинание школы Очарования 1-го уровня или выше/);
assert.equal(rowFor("shadow-fey-enchantress").parameters.known, true);
assert.equal(rowFor("noctiny").parameters.known, true);
assert.equal(rowFor("conjoined-queen").parameters.prepared, true, "The source's sorcerer-prepared wording is retained, not silently rewritten to the SRD class rule");
assert.match(from("swamp-naga"), /только вербальные компоненты.*Существо знает следующие заклинания чародея/);
assert.doesNotMatch(from("chelicerae"), /ячейк/, "No missing source slot counts are invented");
assert.match(from("fearsmith-tob1-2023"), /без вербальных и материальных компонентов/);
assert.match(from("clurichaun-tob1-2023"), /алкоголь в качестве единственного материального компонента/);
assert.doesNotMatch(from("clurichaun-tob1-2023"), /без компонентов|без вербальных|без соматических/);
assert.match(from("ouroban"), /урон огнём вместо урона излучением/);
assert.match(from("servant-of-the-vine"), /создаёт или уничтожает вино.*испаряется через 1 день/);
const poison = review.entries.find(row => row.ability.startsWith("Venomous Fireball"));
assert.match(poison.russian, /21 \(6d6\) урона ядом.*половину.*отравлено до конца своего следующего хода/);
assert.doesNotMatch(poison.russian, /урона огнём/);
const burning = review.entries.find(row => row.ability.startsWith("Burning Gust of Wind"));
assert.match(burning.russian, /10 футов.*60 футов.*1 минуты.*Силы Сл 14.*15 футов.*7 \(2d6\) урона огнём.*2 фута.*бонусным действием/);
let familyFields = 0, uniqueFamilyFields = 0;
if (fixture) {
  const require = createRequire(import.meta.url), Database = require("better-sqlite3-multiple-ciphers");
  const db = new Database(fixture, { readonly: true, fileMustExist: true });
  const families = { Spellcasting: 0, "Innate Spellcasting": 0 };
  const uniqueFamilies = { Spellcasting: 0, "Innate Spellcasting": 0 }, seenCreatures = new Set();
  for (const { slug } of db.prepare("SELECT slug FROM monsters").all()) {
    const entry = getEntryDetail("monsters", slug);
    const firstVisit = !seenCreatures.has(entry.slug);
    seenCreatures.add(entry.slug);
    const block = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    block.source = { name: entry.name, document: entry.document };
    const shown = printedBlockDisplay(block, "ru");
    for (const section of ["traits", "actions", "bonus", "reactions", "legendary"]) for (const ability of (block[section] ?? [])) if (Object.hasOwn(families, ability.name)) {
      const owners = Object.values(registry).filter(owner => owner.sourceName === entry.name && owner.sourceDocument === entry.document);
      assert.equal(owners.length, 1, `${slug}: one exact source owner`);
      const expected = publishedAbilityWords(owners[0], `${ability.name}\0${ability.desc}`);
      assert.ok(expected, `${slug}/${ability.name}: complete same-source binding`);
      const occurrences = shown[section].filter(item => item.name === expected.name && item.desc === expected.desc);
      assert.equal(occurrences.length, 1, `${slug}/${ability.name}: the whole served family field appears once after source joins`);
      assert.doesNotMatch((occurrences[0].name + " " + occurrences[0].desc).replace(/<br>/g, "").replace(/\b\d*d\d+\b/gi, ""), /[a-z]{3,}/i, `${slug}/${ability.name}: the entire served family is Russian`);
      families[ability.name]++;
      familyFields++;
      if (firstVisit) { uniqueFamilies[ability.name]++; uniqueFamilyFields++; }
    }
  }
  db.close();
  assert.deepEqual(families, { Spellcasting: 214, "Innate Spellcasting": 300 });
  assert.deepEqual(families, review.completeRawFamilyPaths);
  assert.deepEqual(uniqueFamilies, { Spellcasting: 204, "Innate Spellcasting": 283 });
  assert.deepEqual(uniqueFamilies, review.completeFamilies);
}
console.log(`Published spellcasting: 194 complete fields, 192 casters, 8 publications, 1754 canonical and 21 source-defined/external references, exact quantities and formatting, immutable machine data, author boundaries and ru/en/fr/es/de passed. Actual fields: ${liveFields}; complete raw family paths: ${familyFields}; unique served family fields: ${uniqueFamilyFields}.`);
