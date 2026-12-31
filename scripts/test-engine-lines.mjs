// The board's and the world's refusals reach a person in their own language
// (issue #1499, src/lib/i18n/engine-lines.ts). The engine keeps writing them in
// English, so nothing in its own files says a new one was forgotten here: this
// suite reads those files, takes every refusal they hold, and fails when one
// is not in the table or a catalog lacks the sentence it is shown as.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import ts from "typescript";

register("./lib/register-jsx.mjs", import.meta.url);

const { engineLine, ENGINE_LINES, SLOT_SHAPES } = await import("../src/lib/i18n/engine-lines.ts");
const { installCatalog, translate } = await import("../src/lib/i18n/translate.ts");

const LOCALES = ["fr", "es", "de", "zh", "tr", "ru"];
const at = (file) => new URL(`../${file}`, import.meta.url);
const catalogs = {};
for (const locale of LOCALES) {
  const catalog = JSON.parse(fs.readFileSync(at(`src/lib/i18n/${locale}.json`), "utf8"));
  installCatalog(locale, catalog);
  catalogs[locale] = catalog.messages;
}
const tFor = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });

let passed = 0;
function test(name, run) {
  try {
    run();
    passed += 1;
  } catch (error) {
    console.error(`FAIL: ${name}`);
    throw error;
  }
}

// The files whose refusals a person reads through a route that calls
// engineLine, and what in them is not such a refusal.
const FILES = [
  "src/lib/dm/moving-parts-worked.ts", "src/lib/dm/moving-parts-run.ts", "src/lib/dm/moving-parts-fight.ts",
  "src/lib/battlemap/moving-parts-plan.ts", "src/lib/battlemap/ground-change.ts", "src/lib/battlemap/paint.ts",
  "src/lib/battlemap/scene.ts", "src/lib/battlemap/tools.ts", "src/lib/battlemap/lights.ts", "src/lib/battlemap/uvtt.ts",
  "src/lib/dm/map-studio.ts", "src/lib/dm/map-library.ts", "src/lib/dm/catalog-enemy-hp.ts",
  "src/lib/db/lore-god.ts", "src/lib/db/world-forge.ts", "src/lib/db/world-paint-jobs.ts",
  "src/lib/dm/world-ai.ts", "src/lib/worldforge/play-fields.ts",
];

// Every `error:` or `refused:` sentence in a file, its values as {n} slots.
function refusals(file) {
  const source = ts.createSourceFile(file, fs.readFileSync(at(file), "utf8"), ts.ScriptTarget.Latest, true);
  const found = [];
  const take = (node) => {
    if (ts.isStringLiteralLike(node)) found.push(node.text);
    else if (ts.isTemplateExpression(node)) found.push(node.head.text + node.templateSpans.map((span) => `Vell${span.literal.text}`).join(""));
    else if (ts.isConditionalExpression(node)) [node.whenTrue, node.whenFalse].forEach(take);
    else if (ts.isBinaryExpression(node)) take(node.right);
    else if (ts.isParenthesizedExpression(node) || ts.isCallExpression(node)) ts.forEachChild(node, take);
  };
  const visit = (node) => {
    if (ts.isPropertyAssignment(node) && ["error", "refused"].includes(node.name.getText(source))) take(node.initializer);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...new Set(found)].filter((line) => /^[\p{Lu}"].* .*\.$/su.test(line));
}

const keysOf = (line) => (typeof line === "string" ? [line] : [line.shows].flat());

test("every refusal the board's and the world's files make is one the table knows", () => {
  const missing = [];
  let seen = 0;
  for (const file of FILES) {
    const lines = refusals(file);
    assert.ok(lines.length, `${file} has no refusal: is it the right file?`);
    for (const line of lines) {
      seen += 1;
      // "That picture Vell.": its states are written out in the table, and
      // tested below.
      if (line === "That picture Vell.") continue;
      if (engineLine(line, tFor("fr")) === line) missing.push(`${file}: ${line}`);
    }
  }
  assert.deepEqual(missing, [], "add each to src/lib/i18n/engine-lines.ts and the six catalogs");
  assert.ok(seen > 90, `only ${seen} refusals read`);
});

test("every sentence shown is in every catalog, its slots kept", () => {
  const slots = (text) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort().join();
  for (const locale of LOCALES) {
    for (const key of ENGINE_LINES.flatMap(keysOf)) {
      assert.ok(catalogs[locale][key], `${locale} lacks "${key}"`);
      assert.equal(slots(catalogs[locale][key]), slots(key), `${locale}: ${key}`);
    }
  }
});

test("a line is read back with its own names, and nothing of the English is left", () => {
  for (const line of ENGINE_LINES) {
    const says = typeof line === "string" ? line : line.says;
    const values = {};
    // A slot the engine fills with a count holds one here too.
    const sample = (slot) => `${SLOT_SHAPES[slot] ? "" : "Vell"}${Object.keys(values).length + 1}`;
    const raw = says.replace(/\{(\w+)\}/g, (_, slot) => (values[slot] ??= sample(slot)));
    for (const locale of LOCALES) {
      const shown = engineLine(raw, tFor(locale));
      const expected = keysOf(line).map((key) => translate(locale, key, values)).join(" ");
      assert.equal(shown, expected, `${locale}: ${raw}`);
    }
    assert.equal(engineLine(raw, tFor("en")), raw, "the English screen keeps the engine's words");
  }
});

test("the engine's stand-ins for a name read in the language too, and lead their sentence with a capital", () => {
  const fr = tFor("fr");
  assert.equal(engineLine("Kara has to stand beside the lever to work it.", fr), "Le levier : Kara doit se tenir juste à côté pour l’actionner.");
  assert.equal(engineLine("The mechanism does not move.", fr), "Le mécanisme : rien ne bouge.");
  assert.equal(engineLine("Working the way through happens on Kara's own turn.", fr), "Le passage : Kara l’actionne pendant son propre tour.");
  // A part the GM named keeps its name.
  assert.equal(engineLine("The Iron Wheel does not move.", fr), "The Iron Wheel : rien ne bouge.");
  assert.equal(engineLine("Kara is at 0 HP and cannot act. They act again once they are healed above 0.", fr), catalogs.fr["{name} is at 0 HP and cannot {what}. They act again once they are healed above 0."].replace("{name}", "Kara").replace("{what}", "agir"));
});

test("whoever goes first is named, and the model's tool names are not shown", () => {
  const two = "Goblin 1 and Goblin 2 act before Kara: play their turns (enemy_attack / take_action with each one's enemyId) first, then resolve Kara's action. Nothing was spent.";
  const shown = engineLine(two, tFor("fr"));
  assert.match(shown, /^Goblin 1 et Goblin 2 : /);
  assert.doesNotMatch(shown, /enemy_attack|enemyId/);
});

test("a save clash names the fields and who made the other save", () => {
  const said = "Someone else changed Name, Hidden truth, Home port while you were editing. Nothing was saved yet; your draft is kept.";
  assert.equal(engineLine(said, tFor("fr")), "Quelqu’un d’autre a modifié Nom, Vérité cachée, Home port pendant que tu écrivais. Rien n’a encore été enregistré ; ton brouillon est conservé.");
  assert.match(engineLine(said.replace("Someone else", "Mira"), tFor("de")), /^Mira hat /);
});

test("an entry too long says its numbers as the reader writes them", () => {
  const line = "This entry is 20,008 characters; the limit is 20,000. The last 8 would be lost: \"the tail\".";
  assert.match(engineLine(line, tFor("de")), /20\.008 Zeichen; erlaubt sind 20\.000\. .*8 .*„the tail“/);
});

test("every state of a picture's job is a sentence", () => {
  const source = fs.readFileSync(at("src/lib/db/world-paint-jobs.ts"), "utf8");
  const states = /const now: Record<PaintJobState, string> = \{([^}]+)\}/.exec(source)[1].match(/"([^"]+)"/g).map((word) => word.slice(1, -1));
  assert.ok(states.length >= 7);
  for (const state of states) assert.notEqual(engineLine(`That picture ${state}.`, tFor("fr")), `That picture ${state}.`, state);
});

test("a sentence the table does not know keeps the engine's English", () => {
  assert.equal(engineLine("The moon is not on this board.", tFor("fr")), "The moon is not on this board.");
  assert.equal(engineLine("", tFor("fr")), "");
});

console.log(`engine-lines: ${passed} passed`);
