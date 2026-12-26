// The Level Up add-on's pure half (issue #1586): the two tracks' names and
// arithmetic, what a table without the add-on is shown of a stored list and
// what a write there keeps, what each level does as a condition row, what a
// failed save's text lays, and what a 5.1 table is offered with it on.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import { suite } from "./lib/enforce-harness.mjs";

register("./lib/register-alias.mjs", import.meta.url);

const { test, finish } = suite("test-level-up-logic");
const track = await import("../src/lib/srd/level-up-logic.ts");
const { conditionEffectsFor, conditionRollRiders } = await import("../src/lib/srd/condition-effects.ts");
const queries = await import("../src/lib/srd/condition-effect-queries.ts");
const { parseSaveEffect } = await import("../src/lib/dm/save-effect.ts");
const offered = await import("../src/lib/content/levelup-logic.ts");
const { renderVariantRules } = await import("../src/lib/dm/rules-logic.ts");
const { gameSettingsSchema } = await import("../src/lib/schemas/game-settings.ts");
const { glyphFor } = await import("../src/lib/battlemap/condition-glyphs.ts");
const { conditionWord } = await import("../src/lib/battlemap/hand-display.ts");
const { installCatalog, translate } = await import("../src/lib/i18n/translate.ts");
const { conditionOptions, CONDITION_OPTIONS } = await import("../src/lib/dm/catalog-vocab.ts");

await test("a track is named by its word or its level, and nothing else is one", () => {
  assert.deepEqual(track.trackOf("Fatigue 3"), { track: "fatigue", level: 3 });
  assert.equal(track.trackOf("fatigue 8"), null);
  assert.equal(track.trackOf("exhaustion 3"), null);
  assert.deepEqual(track.namedTrack("a level of strife"), { track: "strife" });
  assert.deepEqual(track.namedTrack("fatigue 4"), { track: "fatigue", level: 4 });
  assert.equal(track.namedTrack("exhaustion"), null);
});

await test("a table's own story word is not the add-on's condition", () => {
  assert.equal(track.isLevelUpCondition("rattled"), false);
  assert.equal(track.isLevelUpCondition("doomed"), false);
  assert.equal(track.isLevelUpCondition(track.RATTLED), true);
  assert.equal(track.levelUpName("rattled"), track.RATTLED);
});

await test("a level moves in place, stops at seven and leaves at nothing", () => {
  assert.deepEqual(track.withTrackLevel(["prone", "fatigue 2", "poisoned"], "fatigue", 3), ["prone", "fatigue 3", "poisoned"]);
  assert.deepEqual(track.withTrackLevel(["prone"], "strife", 12), ["prone", "strife 7"]);
  assert.deepEqual(track.withTrackLevel(["fatigue 1", "prone"], "fatigue", 0), ["prone"]);
  assert.deepEqual(track.tracksEased(["fatigue 2", "strife 1"])?.conditions, ["fatigue 1"]);
  assert.equal(track.tracksEased(["prone"]), null);
});

await test("off: hidden from the reader, kept by the writer", () => {
  const stored = { conditions: ["prone", "fatigue 3", track.RATTLED], meta: { prone: { rounds: 2 }, [track.RATTLED]: { rounds: 4 } } };
  const shown = track.shownConditions(stored.conditions, stored.meta);
  assert.deepEqual(shown, { conditions: ["prone"], meta: { prone: { rounds: 2 } } });
  const kept = track.keptDormant({ conditions: ["blinded"], meta: {} }, stored);
  assert.deepEqual(kept.conditions, ["blinded", "fatigue 3", track.RATTLED]);
  assert.deepEqual(kept.meta, { [track.RATTLED]: { rounds: 4 } });
  // An undo that names the track is the newer word: one entry, not two.
  assert.deepEqual(track.keptDormant({ conditions: ["fatigue 1"], meta: {} }, stored).conditions, ["fatigue 1", track.RATTLED]);
});

await test("each level does what is printed, and all that came before it", () => {
  for (const name of track.LEVEL_TRACKS) {
    for (let level = 1; level <= track.TRACK_MAX; level += 1) {
      assert.ok(conditionEffectsFor(`${name} ${level}`)?.summary, `${name} ${level} has no row`);
    }
  }
  const has = (condition, kind, ability) => conditionRollRiders([condition], kind, ability).advantageSources.includes("disadvantage");
  assert.equal(queries.conditionBlocksDash(["fatigue 1"]), "fatigue 1");
  assert.equal(has("fatigue 1", "check", "str"), false);
  assert.equal(has("fatigue 2", "check", "str"), true);
  assert.equal(has("fatigue 2", "check", "wis"), false, "fatigue wears the body alone");
  assert.equal(has("fatigue 3", "save", "con"), false);
  assert.equal(has("fatigue 4", "save", "con"), true);
  assert.equal(has("fatigue 4", "attack", "dex"), true);
  assert.equal(has("fatigue 4", "attack", "cha"), false, "a warlock's spell attack is strife's to weigh on");
  assert.equal(has("strife 1", "check", "int"), true);
  assert.equal(has("strife 4", "attack", "cha"), true);
  assert.equal(has("strife 4", "attack", "str"), false);
  assert.equal(queries.conditionConcentrationDisadvantage(["strife 1"]), null);
  assert.equal(queries.conditionConcentrationDisadvantage(["strife 2"]), "strife 2");
  assert.equal(queries.conditionCantripsOnly(["strife 5"]), null);
  assert.equal(queries.conditionCantripsOnly(["strife 6"]), "strife 6");
});

await test("a failed save reads the levels and the rattling it lays, not a success's", () => {
  const strain = (text) => parseSaveEffect(text).strain;
  assert.deepEqual(strain("Each creature of the dragon's choice within 120 feet and aware of it must succeed on a DC 16 Wisdom saving throw or gain a level of strife."), [{ name: "strife", levels: 1 }]);
  assert.deepEqual(strain("Each creature in that area makes a DC 20 Wisdom saving throw  taking 67 (15d8) necrotic damage and gaining a level of strife on a failed save or half damage on a success."), [{ name: "strife", levels: 1 }]);
  assert.deepEqual(strain("The target makes a DC 12 Wisdom saving throw. On a failure  it takes 14 (4d6) psychic damage and is rattled for 1 minute."), [{ name: "rattled", rounds: 10 }]);
  assert.deepEqual(strain("The target makes a DC 12 Constitution saving throw. On a failure, it gains a level of fatigue and two levels of strife."), [{ name: "fatigue", levels: 1 }, { name: "strife", levels: 2 }]);
  assert.equal(strain("Each creature makes a DC 17 Wisdom saving throw  becoming rattled until the end of its next turn on a success."), undefined);
  assert.equal(strain("The target must succeed on a DC 14 Wisdom saving throw or be frightened for 1 minute."), undefined);
  // The rest of the block reads exactly as it did.
  assert.equal(parseSaveEffect("The target must succeed on a DC 16 Wisdom saving throw or gain a level of strife.").condition, undefined);
});

await test("the add-on's three needs are met by it, the rest of Level Up's are not", () => {
  assert.equal(offered.offeredInPlay(["strife", "fatigue", "rattled"]), false);
  assert.equal(offered.offeredInPlay(["strife", "fatigue", "rattled"], true), true);
  assert.equal(offered.offeredInPlay(["strife", "maneuvers"], true), false);
  assert.deepEqual(offered.needsLeft(["bloodied", "strife"], true), ["bloodied"]);
});

await test("the storyteller hears of it only where it is on", () => {
  const { variantRules, levelUp } = gameSettingsSchema.parse({});
  assert.equal(levelUp, false, "a new campaign starts without it");
  assert.equal(renderVariantRules(variantRules, false), "");
  assert.match(renderVariantRules(variantRules, true), /fatigue and strife.*exhaustion/);
});

await test("the console and the board have words and glyphs for all four", () => {
  assert.equal(conditionOptions(false), CONDITION_OPTIONS);
  assert.deepEqual(conditionOptions(true).slice(-4).map((option) => option.value), ["fatigue", "strife", "rattled", "doomed"]);
  assert.deepEqual(["fatigue 3", "strife 7", track.RATTLED, track.DOOMED].map((entry) => glyphFor(entry).id), ["fatigue", "strife", "rattled", "doomed"]);
});

await test("a chip reads in the player's own language, level and all", () => {
  installCatalog("de", JSON.parse(fs.readFileSync(new URL("../src/lib/i18n/de.json", import.meta.url), "utf8")));
  const german = (key, vars) => translate("de", key, vars);
  assert.equal(conditionWord("fatigue 3"), "fatigue 3");
  assert.equal(conditionWord("fatigue 3", german, "de"), "Ermüdung 3");
  assert.equal(conditionWord(track.RATTLED, german, "de"), "aus der Fassung (keine Reaktionen)");
});

finish();
