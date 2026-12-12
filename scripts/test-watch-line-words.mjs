// A watch stop's line in the reader's language (src/lib/dm/watch-line.ts).
// The stop says what is about to roll ("Goblin is about to attack Aria.") in
// a sentence the server wrote in English, and the card showed it as written
// between its own translated lines. The common sentences are now said as a
// template and its names, which the card words in the reader's language; the
// English line still rides beside it, and is all a rarer sentence has.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-routes.mjs", import.meta.url);

const { WATCH_LINES, says, watchLineWords } = await import("../src/lib/dm/watch-line.ts");
const { installCatalog, translate } = await import("../src/lib/i18n/translate.ts");

const catalogs = {};
for (const locale of ["fr", "es", "de", "zh"]) {
  catalogs[locale] = JSON.parse(fs.readFileSync(new URL(`../src/lib/i18n/${locale}.json`, import.meta.url), "utf8"));
  installCatalog(locale, catalogs[locale]);
}
const slots = (text) => [...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((match) => match[1]).sort();

// 1. Every template is in each catalog, and names the same things there.
const templates = Object.entries(WATCH_LINES);
assert.ok(templates.length >= 10, "the common sentences are listed");
for (const [key, english] of templates) {
  assert.match(english, /\.$/, `${key} is a whole sentence`);
  for (const locale of ["fr", "es", "de", "zh"]) {
    const worded = catalogs[locale].messages[english];
    assert.ok(worded, `${locale}.json has no words for the watch line "${english}"`);
    assert.notEqual(worded, english, `${locale}.json repeats the English for "${english}"`);
    assert.deepEqual(slots(worded), slots(english), `${locale}.json names other things than "${english}" does`);
  }
}
assert.equal(new Set(templates.map(([, english]) => english)).size, templates.length, "no sentence is listed twice");

// 2. The English line is the template filled in: what the card showed before.
const attack = says(WATCH_LINES.attackTarget, { who: "Goblin", target: "Aria" });
assert.equal(attack.line, "Goblin is about to attack Aria.");
assert.deepEqual(attack.say, { text: WATCH_LINES.attackTarget, vars: { who: "Goblin", target: "Aria" } });
const ending = says(WATCH_LINES.turnEndSave, { leaving: "Wren Hale", who: "Wren Hale" });
assert.equal(ending.line, "Wren Hale's turn is ending: Wren Hale is about to make a saving throw.");

// 3. The card's words: the reader's language from the fields, the English
// line when the stop has none (a rarer sentence, a stop an older server stored).
const t = (locale) => (key, vars) => translate(locale, key, vars);
assert.equal(watchLineWords(attack.say, attack.line, t("en")), "Goblin is about to attack Aria.", "English reads as it did");
const french = watchLineWords(attack.say, attack.line, t("fr"));
assert.notEqual(french, attack.line, "a French reader's card is not the English line");
assert.match(french, /Goblin/);
assert.match(french, /Aria/);
assert.doesNotMatch(french, /is about to/);
assert.doesNotMatch(french, /\{/, "nothing is left unfilled");
for (const locale of ["fr", "es", "de", "zh"]) {
  const worded = watchLineWords(ending.say, ending.line, t(locale));
  assert.doesNotMatch(worded, /turn is ending|is about to/, `${locale}: the end of a turn is worded`);
  assert.equal(worded.split("Wren Hale").length - 1, 2, `${locale}: both names are kept`);
}
assert.equal(watchLineWords(undefined, "Kara is about to make a saving throw to stay in the saddle.", t("fr")), "Kara is about to make a saving throw to stay in the saddle.", "a sentence with no fields stays as written");
assert.equal(watchLineWords(null, "A hit landed.", t("de")), "A hit landed.");
// Fields that are not a template and its names (a row written by hand) are not read.
assert.equal(watchLineWords({ text: 5, vars: null }, "Kara is about to move.", t("fr")), "Kara is about to move.");

// 4. The held turn's notice beside the stop (TurnHoldNote.tsx) reads in the
// reader's language too: both sentences are catalog keys with the watcher's
// name as a field.
const hold = fs.readFileSync(new URL("../src/app/campaigns/[campaignId]/TurnHoldNote.tsx", import.meta.url), "utf8");
for (const english of ["Your turn is ending: it passes once {who} has answered the roll it brings.", "The turn is ending: it passes once {who} has answered the roll it brings."]) {
  assert.ok(hold.includes(`t(${JSON.stringify(english)}, { who })`), `TurnHoldNote.tsx says "${english}" through the catalogs`);
  for (const locale of ["fr", "es", "de", "zh"]) {
    const worded = catalogs[locale].messages[english];
    assert.ok(worded && worded !== english, `${locale}.json has no words for "${english}"`);
    assert.deepEqual(slots(worded), ["who"], `${locale}.json names other things than "${english}" does`);
  }
}

console.log(`test-watch-line-words: ${templates.length} sentences in 4 languages`);
