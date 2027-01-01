// Issue 1499: on the after-the-roll card, sixteen features of
// after-roll-table.ts and an author's situational bonus showed their button
// and their note in the engine's English. The server deals the card with its
// words filled in, and AfterRollCard.tsx reads them back to the row's own
// sentence for the reader. The expected words come from the catalog, never
// from here, and the English card keeps the engine's.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-jsx.mjs", import.meta.url);

const { afterRollText } = await import("../src/app/campaigns/[campaignId]/AfterRollCard.tsx");
const { AFTER_ROLL_ROWS, rowWords } = await import("../src/lib/dm/after-roll-table.ts");
const { situationalOptions } = await import("../src/lib/srd/situational-bonus.ts");
const { translate, installCatalog } = await import("../src/lib/i18n/translate.ts");

const LOCALES = ["fr", "es", "de", "zh", "tr", "ru"];
const catalogs = {};
for (const code of LOCALES) {
  const catalog = JSON.parse(fs.readFileSync(new URL(`../src/lib/i18n/${code}.json`, import.meta.url), "utf8"));
  catalogs[code] = catalog.messages;
  installCatalog(code, catalog);
}
const tFor = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });

// The rows the card has sentences of its own for (its switch).
const OWN = new Set(["lucky", "bardic", "own_luck", "chronal_shift", "guided_strike", "master_duelist", "seeking_spell", "favored_by_the_gods", "war_gods_blessing", "flash_of_genius", "touch_of_death", "destructive_wrath", "situational", "situational_hit"]);
const WHAT = { save: ["saving_throw", "saving throw"], check: ["ability_check", "ability check"], attack: ["attack", "attack roll"] };

function expected(locale, key, vars) {
  const line = catalogs[locale][key];
  assert.ok(line, `${locale} carries "${key}"`);
  return translate(locale, key, vars);
}

let read = 0;
for (const row of AFTER_ROLL_ROWS) {
  if (OWN.has(row.id)) continue;
  for (const kind of row.kinds) {
    for (const other of [false, true]) {
      if (other && !row.otherLabel) continue;
      const said = rowWords(row.id, { kind: WHAT[kind][0], amount: "d8", name: "Bram", other });
      assert.deepEqual(afterRollText({ id: row.id, ...said }, tFor("en")), said, `${row.id}: English keeps the engine's words`);
      for (const locale of LOCALES) {
        const vars = { amount: "d8", name: "Bram", what: expected(locale, WHAT[kind][1], {}) };
        const shown = afterRollText({ id: row.id, ...said }, tFor(locale));
        assert.equal(shown.label, expected(locale, other ? row.otherLabel : row.label, vars), `${locale}: ${row.id} label`);
        assert.equal(shown.note, expected(locale, other ? row.otherNote : row.note, vars), `${locale}: ${row.id} note`);
        read += 1;
      }
    }
  }
}
assert.ok(read > 0);

// An author's bonus: the condition and the source are their words.
const applied = { attack: "attack rolls", damage: "damage", save: "saving throws", check: "ability checks" };
for (const [applies, words] of Object.entries(applied)) {
  const when = "the target is prone: +3 to damage when asked";
  const bonus = { kind: "situational", applies, amount: "1d4", when };
  const [option] = situationalOptions([{ key: "k", source: "Duellist's Charm", bonus }], { kind: applies, short: null, taken: [] });
  assert.deepEqual(afterRollText(option, tFor("en")), { label: option.label, note: option.note });
  for (const locale of LOCALES) {
    for (const id of ["situational", "situational_hit"]) {
      const shown = afterRollText({ ...option, id }, tFor(locale));
      assert.equal(shown.label, expected(locale, "{when}? +{amount}", { when, amount: "1d4" }));
      assert.equal(shown.note, expected(locale, `{source}: +{amount} to ${words} when {when}. Take it only if that holds now.`, { source: "Duellist's Charm", amount: "1d4", when }));
    }
  }
}

// Words no row writes, and a row this build does not know, stay as they came.
for (const locale of LOCALES) {
  const odd = { label: "Bend Luck, reworded", note: "Something new." };
  assert.deepEqual(afterRollText({ id: "bend_luck", ...odd }, tFor(locale)), odd);
  assert.deepEqual(afterRollText({ id: "not_a_row", ...odd }, tFor(locale)), odd);
}

console.log("after-roll words: every row reads in the reader's language.");
