// Hide is a combat action, a UI visibility control, or an armor name.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import ts from "typescript";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
await import("../src/lib/i18n/fr-catalog.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { displayRulesText } = await import("../src/lib/i18n/rules-display-logic.ts");
const { displayHandCommand } = await import("../src/lib/i18n/hand-command-display-logic.ts");
const { deriveHand, FRESH_TURN } = await import("../src/lib/battlemap/hand.ts");
const { composeSentence, intentBody } = await import("../src/lib/battlemap/hand-play.ts");
const { PREGENS } = await import("../src/lib/starter/pregens.ts");
const { dmActions } = await import("../src/app/campaigns/[campaignId]/TokenHud.tsx");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const review = read("docs/localization/hide-context-review.json");
const catalogs = { ru: read("src/lib/i18n/ru.json"), fr: read("src/lib/i18n/fr.json") };
const sheet = { ...PREGENS[0].sheet, id: "hero", campaignId: "fixture", userId: "player", conditions: [], conditionMeta: {}, resources: {}, currentHp: 20, tempHp: 0, exhaustion: 0, concentratingOn: null };
const before = JSON.stringify(sheet);
for (const [context, russian] of Object.entries(review.contexts)) assert.equal(translate("ru", "Hide", { context }), russian);
for (const locale of ["ru", "en", "fr"]) {
  const t = (key, vars) => translate(locale, key, vars);
  const cards = deriveHand(sheet, FRESH_TURN, {}, t, locale);
  const hide = cards.find(card => card.id === "basic:hide");
  assert.ok(hide);
  assert.equal(hide.name, { ru: "Скрыться", en: "Hide", fr: "Se cacher" }[locale]);
  assert.equal(hide.intent.card, "basic");
  assert.equal(hide.intent.action, "hide");
  assert.equal(composeSentence(hide, null), "I Hide.", "The engine sentence must stay canonical, even on a translated card");
  assert.equal(intentBody(hide, null).action, "hide");
  assert.equal(displayHandCommand("I Hide.", hide.intent, locale), locale === "ru" ? "Скрываюсь." : "I Hide.");
  const bonus = "I Hide as a bonus action (Cunning Action).";
  assert.equal(displayHandCommand(bonus, hide.intent, locale), locale === "ru" ? "Скрываюсь бонусным действием (Хитрое действие)." : bonus);
  assert.equal(displayHandCommand("I Hide behind my own statue.", hide.intent, locale), "I Hide behind my own statue.");
  assert.equal(displayHandCommand("I Hide.", undefined, locale), "I Hide.");
  let hidden = false;
  const handlers = { hold() {}, teleport() {}, visibility(value) { hidden = value; }, damage() {}, heal() {}, condition() {}, remove() {} };
  const visibility = () => dmActions(t, { kind: "enemy", hidden }, handlers).find(action => action.id === "visibility");
  assert.equal(visibility().label, { ru: "Скрыть", en: "Hide", fr: "Se cacher" }[locale]);
  visibility().onPick(); assert.equal(hidden, true);
  assert.equal(visibility().label, { ru: "Показать", en: "Reveal", fr: "Révéler" }[locale]);
  visibility().onPick(); assert.equal(hidden, false);
  assert.equal(dmActions(t, { kind: "pc", hidden: false }, handlers).some(action => action.id === "visibility"), false);
  assert.equal(contentName("armor", { name: "Hide", source: "homebrew" }, locale), "Hide");
}
assert.equal(JSON.stringify(sheet), before);
assert.equal(contentName("armor", "Hide", "ru"), "Шкурный доспех");
assert.equal(contentName("items", "Hide", "ru"), "Шкурный доспех");
assert.equal(contentName("armor", "Hide", "en"), "Hide");
for (const key of ["Show hand", "Show your hand"]) assert.equal(translate("ru", key), "Развернуть карты");
assert.equal(translate("ru", "Hide your hand"), "Свернуть карты");
assert.equal(translate("ru", "Hide who knows whom"), "Скрыть схему знакомств");
assert.equal(translate("ru", "Who knows whom"), "Кто с кем знаком");
assert.equal(translate("fr", "Hide who knows whom"), "Hide who knows whom", "Preserve the upstream French fallback");
for (const context of ["layers.show", "builder.math.panel.showWord", "workshop.encounters.setup.show"]) assert.equal(translate("ru", "Show", { context }), "Показать");
assert.equal(displayRulesText("ru", "Ambush"), "Засада", "A genuine ambush keeps its own translation");
for (const row of review.phrases) assert.equal(displayRulesText("ru", row.english), row.russian, row.english);
const book = read("src/lib/rulebook/srd-5.1-ru.json");
assert.ok(book.pages.find(page => page.id === "combat").md.includes("## Скрыться {#hide}"));
// Every literal UI Hide must declare its meaning; otherwise a new collapse
// button silently inherits the combat action's translation.
let controls = 0;
function inspect(folder) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const file = `${folder}/${entry.name}`;
    if (entry.isDirectory()) { inspect(file); continue; }
    if (!file.endsWith(".tsx")) continue;
    const ast = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    function visit(node) {
      if (ts.isJsxExpression(node) && node.expression && ts.isConditionalExpression(node.expression)) {
        for (const arm of [node.expression.whenTrue, node.expression.whenFalse]) {
          assert.ok(!ts.isStringLiteral(arm) || !/^Hide(?:\s|$)/.test(arm.text), `${file}: untranslated conditional Hide label bypasses i18n`);
        }
      }
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "t" && ts.isStringLiteral(node.arguments[0]) && node.arguments[0].text === "Hide") {
        const options = node.arguments[1];
        const property = options && ts.isObjectLiteralExpression(options) && options.properties.find(value => ts.isPropertyAssignment(value) && value.name.getText(ast) === "context");
        assert.ok(property && ts.isStringLiteral(property.initializer), `${file}: ambiguous Hide control needs an explicit context`);
        const context = property.initializer.text;
        assert.ok(Object.hasOwn(review.contexts, context), `${file}: review the new Hide context ${context}`);
        assert.ok(catalogs.ru.contexts.Hide?.[context], `ru: missing Hide context ${context}`);
        // Only Russian contexts are extended by this patch. Other locales
        // retain their upstream contextual value or ordinary gettext fallback.
        assert.equal(translate("fr", "Hide", { context }), catalogs.fr.contexts.Hide?.[context] ?? catalogs.fr.messages.Hide);
        controls++;
      }
      ts.forEachChild(node, visit);
    }
    visit(ast);
  }
}
inspect(new URL("../src", import.meta.url).pathname);
assert.ok(controls >= 5);
console.log(`Hide localization: ${controls} contextual controls, ${review.phrases.length} combat phrases, armor and ru/en/fr canonical commands passed`);
