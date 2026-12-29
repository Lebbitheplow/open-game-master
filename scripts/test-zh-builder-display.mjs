// The Chinese display names are for rendering only. A saved choice keeps
// the English rules id, and a player's free text is not a menu label.
import assert from "node:assert/strict";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);

const { createElement } = await import("react");
const { renderToReadableStream } = await import("react-dom/server");
const { LocaleProvider } = await import("../src/lib/locale.tsx");
const { translate } = await import("../src/lib/i18n/translate.ts");
const { loadCatalog } = await import("../src/lib/i18n/catalog-loader.ts");
const { PersonaLines } = await import("../src/app/characters/builder/PersonalityFields.tsx");
const { CardText } = await import("../src/app/characters/builder/CardText.tsx");
const { SelectionBar } = await import("../src/components/ui/SelectionBar.tsx");
const { lineageChoices, parseTrait } = await import("../src/app/characters/builder/lineage.ts");
const { preparedCapLine } = await import("../src/app/characters/builder/casting.ts");
const { SRD_RACES } = await import("../src/lib/srd/index.ts");
const { BUNDLED_PERSONA } = await import("../src/lib/backgrounds/persona-data.ts");
const options = (await import("../src/lib/srd/options.json", { with: { type: "json" } })).default;
const t = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const highElf = SRD_RACES.find((race) => race.id === "high_elf");
const suggestion = BUNDLED_PERSONA.acolyte.trait[0];
const persona = Object.freeze({ trait: suggestion, ideal: "Attack", bond: "Level {level}" });

async function render(initialLocale, content = createElement(PersonaLines, { persona })) {
  await loadCatalog(initialLocale);
  const stream = await renderToReadableStream(
    createElement(LocaleProvider, { initialLocale }, content),
  );
  await stream.allReady;
  // Loading a catalog may add React's Suspense markers around the same visible content.
  return (await new Response(stream).text()).replace(/<!--[\s\S]*?-->/g, "");
}

const english = await render("en");
const zh = t("zh");
const chinese = await render("zh");
assert.ok(chinese.includes(zh(suggestion, { context: "builder.persona.suggestion" })));
assert.ok(!chinese.includes(suggestion));
assert.ok(chinese.includes(">Attack<") && chinese.includes(">Level {level}<"));
assert.equal(await render("en"), english);
assert.match(lineageChoices(highElf, zh).join(" "), /法师/);
assert.match(parseTrait("One wizard cantrip", highElf, zh).body, /法师/);
assert.equal(highElf.cantripChoice.list, "wizard");
assert.match(parseTrait("One wizard cantrip", highElf, t("en")).body, /wizard/);
assert.match(preparedCapLine("法师", { ability: "int", mod: -1, level: 1, levelPart: 1 }, 1, zh), /至少/);
assert.equal(zh("Gold", { context: "builder.draconic.ancestry" }), "金龙");
assert.notEqual(zh("Gold"), "金龙");
for (const entry of options.options) {
  assert.match(zh(entry.n, { context: "builder.class.option" }), /\p{Script=Han}/u, entry.n);
}
const bonus = createElement(CardText, { text: "Choose +1 / +1" });
const selection = createElement(SelectionBar, {
  title: "Attack", count: 2, actions: ["edit", "delete"], onAction() {}, onClear() {},
});
assert.match(await render("zh", bonus), /自选 \+1 \/ \+1/);
assert.match(await render("zh", selection), /已选 2 项/);
// Neither a generic translation for "Delete" nor a translated "Choose"
// should replace the original labels outside the Chinese interface.
const originalSelection = await render("en", selection);
const originalBonus = await render("en", bonus);
assert.ok(originalBonus.includes("Choose +1 / +1"));
assert.match(originalSelection, />Delete</);
for (const locale of ["en", "fr", "de", "es", "tr", "ru"]) {
  assert.equal(await render(locale, bonus), originalBonus, locale);
  assert.equal(await render(locale, selection), originalSelection, locale);
  assert.doesNotMatch(await render(locale), /\p{Script=Han}/u);
  assert.doesNotMatch(lineageChoices(highElf, t(locale)).join(" "), /\p{Script=Han}/u);
}
console.log("Chinese builder choices, free text and locale isolation passed");
