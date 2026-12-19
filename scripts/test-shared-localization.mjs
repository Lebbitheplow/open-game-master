// Exercise a second catalog in this isolated worker. No translation or
// content pack from the host machine is needed.
import assert from "node:assert/strict";
import { register } from "node:module";
register("./lib/register-routes.mjs", import.meta.url);

const { installCatalog, translate, translateContext, hasContext, hasMessage } = await import("../src/lib/i18n/translate.ts");
const { installNameTables } = await import("../src/lib/i18n/fr-tables.ts");
const { coinLabel, formatCopper } = await import("../src/lib/srd/currency.ts");
const { workshopOptionLabel, workshopChoiceLabel } = await import("../src/lib/workshop/option-labels.ts");
const { publicationReaders } = await import("../src/lib/content/published-text.ts");
const { contentReadingData, readingField } = await import("../src/lib/content/published-reading-logic.ts");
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
    return { default: { "book:fox": { name: "Fox", fields: [{ path: ["desc"], english: "A fox.", translated }] } } };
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
