// Exercise a second catalog in this isolated worker. No translation or
// content pack from the host machine is needed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
register("./lib/register-routes.mjs", import.meta.url);

const { installCatalog, translate, translateContext, hasContext, hasMessage } = await import("../src/lib/i18n/translate.ts");
const { installNameTables } = await import("../src/lib/i18n/fr-tables.ts");
const { coinLabel, formatCopper } = await import("../src/lib/srd/currency.ts");
const { workshopOptionLabel, workshopChoiceLabel } = await import("../src/lib/workshop/option-labels.ts");
const { publicationReaders } = await import("../src/lib/content/published-text.ts");
const { contentReadingData, readingField, readingPrinted, projectReading } = await import("../src/lib/content/published-reading-logic.ts");
const { abilityPrint, sourcePrint } = await import("../src/lib/content/source-print.ts");
const { rollHeroName } = await import("../src/app/characters/builder/heroNames.ts");
const { findingWords } = await import("../src/lib/rulesets/finding-words.ts");
const { damageTypeWord } = await import("../src/lib/dm/damage-logic.ts");

const locale = "es";
const t = Object.assign((key, vars) => translate(locale, key, vars), { locale });
const one = "Grants {count} skill: every SRD background grants exactly two.";
const other = one.replace("skill:", "skills:");
const diagnostic = count => ({ text: "original", message: { key: one, plural: other, vars: { count } } });
const empty = { messages: {}, contexts: {}, plurals: {} };
installCatalog(locale, empty);
assert.equal(findingWords(diagnostic(2), t), "original");
assert.equal(hasContext(locale, "currency.code"), false);
installCatalog(locale, {
  messages: { Save: "Guardar" },
  contexts: {
    gp: { "currency.code": "mo" },
    fire: { "damage.type": "fuego" },
    "1 action": { "workshop.option": "1 acción" },
  },
  plurals: { [one + "\0" + other]: ["{count} habilidad", "{count} habilidades"] },
});
assert.equal(hasMessage(locale, "constructor"), false);
assert.equal(hasMessage(locale, "Save", "workshop.option"), false);
assert.equal(translateContext(locale, "Save", "builder.persona.suggestion"), "Save");
assert.equal(coinLabel("gp", locale), "mo");
assert.equal(formatCopper(100, locale), "1 mo");
assert.equal(coinLabel("gp", "en"), "gp");
assert.equal(damageTypeWord("fire", locale), "fuego");
assert.equal(workshopOptionLabel("1 action", locale), "1 acción");
assert.equal(workshopChoiceLabel("Save", ["1 action"], locale), "Save");
for (const count of [0, 1, 2, 11, 21]) {
  assert.equal(findingWords(diagnostic(count), t), count + (count === 1 ? " habilidad" : " habilidades"));
}
installNameTables(locale, { heroGiven: { "elf:0": "Luz" }, heroFamily: { "elf:0": "del Valle" } });
assert.equal(rollHeroName({ raceId: "elf", locale, rng: () => 0 }), "Luz del Valle");
assert.equal(rollHeroName({ raceId: "elf", locale, packNames: ["Elven Vale"], rng: () => 0 }), "Elven Vale");
installCatalog(locale, empty);
assert.equal(hasContext(locale, "damage.type"), false);
assert.equal(workshopOptionLabel("1 action", locale), "1 action");

const entry = { source: "open5e", documentSlug: "book", slug: "fox", name: "Fox", data: { desc: "A fox.", str: 4 } };
const before = structuredClone(entry);
let loads = 0;
const readers = translated => publicationReaders({
  monsters: async () => {
    loads++;
    return { default: { "book:fox": { name: "Fox", fields: [{ path: ["desc"], source: sourcePrint("A fox."), translated }] } } };
  },
});
const first = readers("Un zorro.");
const second = readers("Un renard.");
assert.equal((await first.entry("unknown", entry)), entry);
assert.equal(loads, 0);
const [mechanical] = await first.entries("monsters", [entry], true, true);
assert.equal(mechanical.data, entry.data);
assert.deepEqual(contentReadingData(mechanical), { desc: "Un zorro.", str: 4 });
assert.equal(readingField(mechanical.reading, "desc", "Edited"), "Edited");
assert.equal((await first.entry("monsters", entry)).data.desc, "Un zorro.");
assert.equal((await second.entry("monsters", entry)).data.desc, "Un renard.");
assert.equal(loads, 2);
for (const patch of [{ documentSlug: "another" }, { source: "homebrew" }, { name: "New" }, { data: { desc: "A fox!" } }]) {
  const author = { ...entry, ...patch };
  assert.deepEqual((await first.entry("monsters", author)).data, author.data);
}
assert.deepEqual(entry, before);
const { authoredArchetypeText, withAuthoredText } = await import("../src/lib/content/authored-archetypes.ts");
// The Psi Warrior's readings follow the English they translate, as the pack
// composes it from subclasses.json (src/lib/content/authored-archetypes.ts): a feature
// reworded there and not here put the whole subclass back into English.
{
  const read = (file) => JSON.parse(readFileSync(new URL(`../src/lib/${file}`, import.meta.url), "utf8"));
  const psi = read("srd/subclasses.json").classes.fighter.find((entry) => entry.name === "Psi Warrior");
  const desc = authoredArchetypeText(psi);
  for (const [lang, sentence] of [["ru", /одно согласное существо, кроме себя, на 30 футов/], ["zh", /除你自己以外的一个自愿生物移动 30 英尺/]]) {
    const reading = read(`content/reading-${lang}/archetypes.json`)["odm-expanded:fighter-psi-warrior"].fields.find((field) => field.path.join() === "desc");
    assert.equal(reading.source, sourcePrint(desc), `the ${lang} reading of the Psi Warrior is of another English text`);
    assert.match(reading.translated, sentence);
  }
  // Every one of them: a pack translated from older wording left seven of
  // the Chinese readings in English.
  for (const lang of ["ru", "zh"]) {
    const readings = read(`content/reading-${lang}/archetypes.json`);
    const stale = Object.entries(read("srd/subclasses.json").classes).flatMap(([classId, entries]) =>
      entries.filter((entry) => {
        const own = Object.entries(readings).find(([key, value]) => key.startsWith(`odm-expanded:${classId}-`) && value.name === entry.name)?.[1];
        const field = own?.fields.find((part) => part.path.join() === "desc");
        return field && field.source !== sourcePrint(authoredArchetypeText(entry));
      }).map((entry) => entry.name));
    assert.deepEqual(stale, [], `${lang}: readings of another English text`);
  }
  // And the server serves that text whatever the pack was built from.
  assert.equal(withAuthoredText("archetypes", "odm-expanded", { name: "Psi Warrior", class: "fighter", desc: "older wording" }).desc, desc);
  assert.equal(withAuthoredText("archetypes", "toh", { name: "Psi Warrior", class: "fighter", desc: "a book's own" }).desc, "a book's own");
  const moved = psi.levels["3"].find((feature) => feature.n === "Telekinetic Movement").d;
  for (const key of ["odm-expanded:fighter-psi-warrior", "wotc-srd:fighter-psi-warrior"]) {
    assert.ok(read("content/reading-ru/archetypes.json")[key].formFields.some((field) => field.english === moved), `${key}: Telekinetic Movement's own line`);
  }
  const guidance = JSON.stringify(read("srd/authored-resources.json")).match(/"id":"sub_telekinetic_movement".*?"guidance":("(?:[^"\\\\]|\\\\.)*")/)[1];
  const russian = JSON.stringify(read("i18n/ru.json"));
  assert.ok(russian.includes(`${guidance}:`), "the counter's guidance in Russian");
}
// A catalog pins its English by print, not by a second copy of the text:
// spacing may change, a word may not, and a number is not its digits.
assert.equal(sourcePrint("A  fox.\n"), sourcePrint("A fox."));
assert.notEqual(sourcePrint("A fox!"), sourcePrint("A fox."));
assert.notEqual(sourcePrint(5), sourcePrint("5"));
const bite = { name: "Bite", desc: "Melee Weapon Attack: +4 to hit.", engine: "runs" };
const howl = { name: "Howl", desc: "Each creature that can hear it is frightened.", engine: "text" };
const fox = { traits: [howl], actions: [bite], reactions: [], legendary: [], source: { name: "Fox", document: "Book" } };
const printedRow = { "book:fox": { fields: [], printed: {
  sources: { traits: [{ print: abilityPrint(howl), engine: "text" }], actions: [{ print: abilityPrint(bite), engine: "runs" }], reactions: [], legendary: [], source: fox.source },
  translated: { traits: [{ ...howl, name: "Вой" }], actions: [{ ...bite, name: "Укус" }], reactions: [], legendary: [], source: fox.source },
} } };
const foxEntry = { source: "open5e", documentSlug: "book", slug: "fox", name: "Fox", data: { special_abilities: [howl], actions: [bite] } };
const read = projectReading(foxEntry, printedRow, true).reading;
assert.deepEqual(readingPrinted(fox, read).actions.map(a => a.name), ["Укус"]);
const edited = { ...fox, traits: [{ ...howl, desc: "It howls." }] };
assert.deepEqual([readingPrinted(edited, read).traits[0].name, readingPrinted(edited, read).actions[0].name], ["Howl", "Укус"]);
assert.equal(readingPrinted({ ...fox, actions: [{ ...bite, engine: "text" }] }, read).actions[0].name, "Bite");
assert.deepEqual(projectReading(foxEntry, printedRow, false).reading.fields.map(f => [f.english, f.translated]), [["Howl", "Вой"], [howl.desc, howl.desc], ["Bite", "Укус"], [bite.desc, bite.desc]]);
// Every shipped reading is slimmed: none carries the pack's English again.
const { spawnSync } = await import("node:child_process");
const slim = spawnSync(process.execPath, ["scripts/reading-prints.mjs", "--check"], { encoding: "utf8" });
assert.equal(slim.status, 0, slim.stderr);

// A gate keys on what only a complete reading carries: a catalog that holds
// a few of the lines (or holds one untranslated) reads as it did before.
const { describeSkill } = await import("../src/lib/help/index.ts");
const { beatLabel } = await import("../src/lib/workshop/board.ts");
const { pendingWords } = await import("../src/lib/roll-labels.ts");
installCatalog(locale, { messages: { Athletics: "Athletics", Strength: "Fuerza", Place: "Lugar", "{skill} uses {ability}.": "{skill} usa {ability}." }, contexts: {}, plurals: {} });
assert.match(describeSkill(t, "athletics", locale), /^Athletics usa Strength\./);
assert.equal(beatLabel("setting", t), "Place");
assert.equal(pendingWords(t, { kind: "saving_throw", detail: "death", reason: "" }), "death");
const kinds = ["Place", "What happened before", "Something happens", "A fight", "A reason to go", "Something hidden", "Somebody's moment"];
installCatalog(locale, { messages: { Athletics: "Atletismo", Strength: "Fuerza", "{skill} uses {ability}.": "{skill} usa {ability}.", ...Object.fromEntries(kinds.map(kind => [kind, `<${kind}>`])) }, contexts: {}, plurals: {} });
assert.match(describeSkill(t, "athletics", locale), /^Atletismo usa Fuerza\./);
assert.equal(beatLabel("setting", t), "<Place>");
const en = Object.assign((key, vars) => translate("en", key, vars), { locale: "en" });
assert.equal(pendingWords(en, { kind: "saving_throw", detail: "death", reason: "" }), "death");
installCatalog(locale, empty);

console.log("Shared localization: catalog replacement, counted diagnostics, locale isolation, provenance and canonical mechanics passed.");
