// Issue 1499: the notes a fight posts as a turn starts or ends ("Goblin 1
// regenerates 10 hit points.") read in English at every table. The engine
// keeps its English, the model reads the same notes; the chat translates them
// as it shows them (src/lib/i18n/turn-note-lines.ts). Every expected line is
// read from the catalogs, never written here, the English screen keeps the
// engine's own words, and a sentence the engine rewords fails here instead of
// going back to English unseen.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-jsx.mjs", import.meta.url);

await import("../src/lib/i18n/line-readers-install.ts");
const { turnNoteLine, turnNoteClauses, TURN_SENTENCES, QUAKE_SENTENCES, TURN_FEATURES } = await import("../src/lib/i18n/turn-note-lines.ts");
const { inMetres, readsMetres } = await import("../src/lib/i18n/distance.ts");
const { translate, installCatalog } = await import("../src/lib/i18n/translate.ts");
const { nameTables } = await import("../src/lib/i18n/fr-tables.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { conditionWord } = await import("../src/lib/battlemap/hand-display.ts");
const { translateZoneNote } = await import("../src/lib/battlemap/zone-note-words.ts");
const { damageTypeWord } = await import("../src/lib/dm/damage-logic.ts");
const { fightLine } = await import("../src/lib/i18n/fight-lines.ts");
const { parseRegeneration } = await import("../src/lib/dm/regeneration-text.ts");
const { translateSystemNote } = await import("../src/app/campaigns/[campaignId]/MessageParts.tsx");

const LOCALES = ["fr", "es", "de", "zh", "tr", "ru"];
const readCatalog = (code) => JSON.parse(fs.readFileSync(new URL(`../src/lib/i18n/${code}.json`, import.meta.url), "utf8"));
const catalogs = Object.fromEntries(LOCALES.map((code) => [code, readCatalog(code)]));
// The names of spells, conditions and items come with each language.
for (const code of LOCALES) await import(`../src/lib/i18n/${code}-catalog.ts`);
// The browser installs the reader's catalog; here every one is installed.
for (const code of LOCALES) installCatalog(code, catalogs[code]);
const tFor = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const enT = tFor("en");

// The catalog's own line for a key, its placeholders filled in, a distance
// in metres where the reader's rulebook counts them (issue 1493).
function expected(locale, key, vars = {}) {
  const line = catalogs[locale].messages[key];
  assert.ok(line, `${locale} carries "${key}"`);
  const shown = readsMetres(locale) ? inMetres(locale, key, vars) : vars;
  return line.replace(/\{(\w+)\}/g, (_, name) => String(shown[name]));
}

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL: ${name}`);
    throw error;
  }
}

const says = (line) => (typeof line === "string" ? line : line.says);
const shows = (line) => [typeof line === "string" ? line : line.shows].flat();
const EVERY = [...TURN_SENTENCES, ...QUAKE_SENTENCES];

// A value for each slot that reads the same in every language: numbers, and
// names no table knows.
const SAMPLE = {
  name: "Sera", caster: "Ilvane", source: "Bram", knight: "Grusha", swallower: "Old Worm", target: "Goblin 2", bard: "Tovin", druid: "Fern", inside: "Dapple", list: "Bram, Kara",
  damage: 8, dc: 13, roll: 17, hp: 7, max: 30, healed: 5, hours: 3, feet: 60, from: 4, to: 5, count: 4, failed: 1, passed: 2,
  spell: "Ashfall Hymn", condition: "Ashmarked", feature: "The Engine Eternal", action: "Ashen Claw", only: "the ash still falls",
  ability: "WIS", type: "fire", held: "charmed",
};
// A feature's name: the language's own table, then its catalog, then as written.
const featureName = (locale, name, row) => nameTables(locale)?.classFeatures?.[row] ?? translate(locale, name);
const inLanguage = (locale) => ({
  ...SAMPLE,
  feature: featureName(locale, SAMPLE.feature, "steam_knight:the-engine-eternal"),
  ability: translate(locale, "WIS"),
  type: damageTypeWord("fire", locale),
  held: conditionWord("charmed", tFor(locale), locale),
});
// The one sentence read for a single spell needs that spell.
const vars = (line, locale) => {
  const slots = locale ? inLanguage(locale) : SAMPLE;
  return QUAKE_SENTENCES.includes(line) ? { ...slots, spell: locale ? contentName("spells", "Earthquake", locale) : "Earthquake" } : slots;
};
const fill = (line) => says(line).replace(/\{(\w+)\}/g, (_, slot) => {
  assert.ok(SAMPLE[slot] !== undefined, `a sample for {${slot}}`);
  return String(vars(line)[slot]);
});
const expectedLine = (locale, line) => shows(line).map((key) => expected(locale, key, vars(line, locale))).join(" ");

test("every sentence of the table reads as the catalog's in every language", () => {
  for (const line of EVERY) {
    const raw = fill(line);
    for (const locale of LOCALES) {
      assert.equal(turnNoteLine(tFor(locale), raw), expectedLine(locale, line), `${locale}: ${raw}`);
    }
  }
});

test("the chat reads each one, alone and beside a turn line of its own", () => {
  // A rule of translateSystemNote that caught half of a sentence before this
  // table reads it would show here.
  for (const locale of LOCALES) {
    const t = tFor(locale);
    for (const line of EVERY) {
      assert.equal(translateSystemNote(t, fill(line)), expectedLine(locale, line), `${locale}: ${says(line)}`);
    }
    for (const line of EVERY) {
      const raw = `Kara ends their turn. ${fill(line)} It is now Bram's turn (round 3).`;
      const around = [expected(locale, "{character} ends their turn.", { character: "Kara" }), expected(locale, "It is now {character}'s turn (round {n}).", { character: "Bram", n: 3 })];
      assert.equal(translateSystemNote(t, raw), [around[0], expectedLine(locale, line), around[1]].join(" "), `${locale}: ${raw}`);
    }
  }
});

test("the English screen keeps the engine's own words", () => {
  for (const line of EVERY) {
    const raw = fill(line);
    assert.equal(turnNoteLine(enT, raw), null);
    assert.equal(turnNoteClauses(enT, raw), raw);
    assert.equal(translateSystemNote(enT, raw), raw);
    assert.equal(turnNoteLine((key) => key, raw), null, "a t with no locale is the English screen");
  }
});

// Each stretch of words between two slots must still stand in the engine's
// source. Where the source chooses between words, the choice is cut out.
const engine = [fs.readFileSync(new URL("../src/lib/srd/afflictions.ts", import.meta.url), "utf8"), fs.readFileSync(new URL("../src/lib/srd/authored-effects-channel.ts", import.meta.url), "utf8")];
for (const file of fs.readdirSync(new URL("../src/lib/dm/", import.meta.url), { recursive: true })) {
  if (/\.ts$/.test(file)) engine.push(fs.readFileSync(new URL(`../src/lib/dm/${String(file).replaceAll("\\", "/")}`, import.meta.url), "utf8"));
}
const ENGINE = engine.join("\n").replaceAll('\\"', '"');
// Words the source assembles from pieces, checked piece by piece.
const SANCTUARY = '"cleric::Channel Divinity: Twilight Sanctuary": {';
const PIECES = {
  "'s mad laughter and catches cackle fever (": ["'s mad laughter and catches cackle fever (${String(caught.note)}).`"],
  " is infected with Cackle Fever; symptoms show in ": [" is infected with ${disease.name}; symptoms show in ", 'name: "Cackle Fever"'],
  " hours, when the clock gets there.).": [" ${disease.onset.unit}, when the clock gets there.`", 'onset: { dice: "1d4", unit: "hours" }'],
  "'s mad laughter: ": ["'s mad laughter: ${String(caught.note)}"],
  " resists Cackle Fever (CON save ": [" resists ${disease.name} (CON save "],
  " is a gnome, and gnomes are strangely immune to Cackle Fever: nothing takes hold.": [" is a gnome, and gnomes are strangely immune to ${disease.name}: nothing takes hold.`"],
  " hit points (": [" hit points${halved.note ? ` (${halved.note})` : \"\"}.", " hit points (${healed}/${cap})."],
  "'s Sepulchral Dominion halves it).": ["'s Sepulchral Dominion halves it`"],
  " damage from inside on its own turn and keeps it down (CON save ": [" damage from inside ${when} and keeps it down (CON save ", '"on its own turn"'],
  " damage from inside this turn and keeps it down (CON save ": [" damage from inside ${when} and keeps it down (CON save ", '"this turn"'],
  " damage from inside on its own turn and fails its CON save (": [" damage from inside ${when} and fails its CON save ("],
  " damage from inside this turn and fails its CON save (": [" damage from inside ${when} and fails its CON save ("],
  " save made (DC ": [' save ${save.success ? "made" : "failed"} (DC '],
  " save failed (DC ": [' save ${save.success ? "made" : "failed"} (DC '],
  " on the d10: it moves in a random direction and takes no action.": ["on the d10: ${", '"it moves in a random direction and takes no action"'],
  " on the d10: it does not move and takes no action.": ['"it does not move and takes no action"'],
  " on the d10: it acts as it chooses.": ['"it acts as it chooses"'],
  " is no longer held by champion challenge.": [" is no longer held by ${name}.", 'condition: "champion challenge", leashFeet: 30'],
  " is no longer held by goaded.": [" is no longer held by ${name}.", "does.goads ? { panache: true, leashFeet: 60"],
  "'s echo is gone: it ended ": ["'s echo is gone: ${why}.", "`it ended ${name}'s turn more than 30 feet from them`"],
  "'s turn more than 30 feet from them.": ["'s turn more than 30 feet from them`"],
  "'s echo is gone: it was destroyed or dismissed.": ['"it was destroyed or dismissed"'],
  "'s echo is gone: ": ["'s echo is gone: ${why}."],
  " is incapacitated.": ["${sheet.name} is incapacitated`"],
  "'s spellbook mind is gone: it was more than 300 feet from them.": ["'s spellbook mind is gone: ${why}.", '"it was more than 300 feet from them"'],
  "Channel Divinity: Twilight Sanctuary ends: ": ["${held.feature} ends: ", SANCTUARY],
  " is dead.": ['? "dead" : "incapacitated"}.'],
  "Channel Divinity: Twilight Sanctuary: ": ["${held.feature}: ${now.name} is no longer ", SANCTUARY],
  " by one of its sources.": ['" by one of its sources"}.'],
  " resists: ": ['${save.success ? "resists" : "stiffens"}: '],
  " stiffens: ": ['${save.success ? "resists" : "stiffens"}: '],
  " for good: ": ["is ${rule.becomes} for good"],
  " stays as it is, no longer held by the spell: ": ['"stays as it is, no longer held by the spell"', "${outcome}: ${spell} was held for its whole duration."],
  " fissure opens in the ": [' fissure${count === 1 ? "" : "s"} open${count === 1 ? "s" : ""} in the '],
  " fissures open in the ": [' fissure${count === 1 ? "" : "s"} open${count === 1 ? "s" : ""} in the '],
  " feet deep opens along rows ": [" feet deep opens ${across ? `along rows "],
  " feet deep opens along columns ": ["`along columns "],
  " bludgeoning damage from falling ": ['landed, "bludgeoning", `falling ${depth} feet into a fissure`', '${type ? ` ${type}` : ""} damage from ${why}`'],
  " feet into a fissure.": ["feet into a fissure`"],
  " feet into a fissure and falls.": ['out.dead ? " and falls."'],
  " takes no damage from falling ": [" takes no damage from ${why}."],
};
test("the engine still writes the words of every sentence", () => {
  const lost = [];
  for (const line of EVERY) {
    for (const words of says(line).split(/\{\w+\}/)) {
      if (words.replace(/[^A-Za-z]/g, "").length < 5) continue;
      for (const piece of PIECES[words] ?? [words]) if (!ENGINE.includes(piece)) lost.push(`${says(line)}\n    ${JSON.stringify(piece)}`);
    }
  }
  assert.deepEqual(lost, [], lost.join("\n"));
});

test("every feature that heals or shields at a turn's edge is listed", () => {
  const rows = fs.readdirSync(new URL("../src/lib/srd/", import.meta.url)).filter((file) => /^authored-effects-(data|genre|channel)/.test(file));
  const missing = [];
  for (const file of rows) {
    let feature = null;
    for (const line of fs.readFileSync(new URL(`../src/lib/srd/${file}`, import.meta.url), "utf8").split("\n")) {
      feature = /^ {2}"[\w-]+::([^"]+)": \{/.exec(line)?.[1] ?? /^ {2}row\((?:"[a-z_]+", )?"([^"]+)"/.exec(line)?.[1] ?? feature;
      if (/kind: "(turn_heal|kill_temp_hp|turn_end_aura|rest_temp_hp)"/.test(line) && !TURN_FEATURES.includes(feature)) missing.push(`${file}: ${feature}`);
    }
  }
  assert.deepEqual(missing, []);
});

test("a turn's note is read whole, with the fight's and the areas' sentences in it", () => {
  const known = "Bless wears off. Goblin 1 regenerates 10 hit points. Goblin 1's Bite recharges (d6: 5). Goblin 1 takes 14 radiant damage from Spirit Guardians and falls.";
  const areaFirst = "The ground heaves under Earthquake. Bram is knocked prone by Earthquake. Kara loses their concentration on Bless.";
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const spell = (name) => contentName("spells", name, locale);
    assert.equal(
      translateSystemNote(t, known),
      [
        expected(locale, "{effect} wears off.", { effect: spell("Bless") }),
        expected(locale, "{name} regenerates {hp} hit points.", { name: "Goblin 1", hp: 10 }),
        expected(locale, "{name}'s {action} recharges (d6: {roll}).", { name: "Goblin 1", action: contentName("actions", "Bite", locale), roll: 5 }),
        translateZoneNote(t, "Goblin 1 takes 14 radiant damage from Spirit Guardians and falls."),
      ].join(" "),
    );
    assert.equal(
      translateSystemNote(t, areaFirst),
      [
        expected(locale, "The ground heaves under {spell}.", { spell: spell("Earthquake") }),
        expected(locale, "{name} is prone by {spell}.", { name: "Bram", spell: spell("Earthquake") }),
        expected(locale, "{name} loses its concentration on {spell}.", { name: "Kara", spell: spell("Bless") }),
      ].join(" "),
    );
    // A sentence nobody knows stays, and costs the others nothing.
    const odd = "The ground heaves under Earthquake. The bell tolls thrice. St. Ivo does not regenerate this turn.";
    assert.equal(
      translateSystemNote(t, odd),
      [expected(locale, "The ground heaves under {spell}.", { spell: spell("Earthquake") }), "The bell tolls thrice.", expected(locale, "{name} does not regenerate this turn.", { name: "St. Ivo" })].join(" "),
    );
  }
});

test("one sentence takes no word of the one before it", () => {
  const raw = "The bell tolls. Goblin 1 starts its turn at 0 hit points and cannot regenerate: it dies. No enemy is left standing; end the encounter.";
  for (const locale of LOCALES) {
    assert.equal(turnNoteLine(tFor(locale), raw), null);
    assert.equal(
      turnNoteClauses(tFor(locale), raw),
      ["The bell tolls.", expected(locale, "{name} starts its turn at 0 hit points and cannot regenerate: it dies.", { name: "Goblin 1" }), expected(locale, "No enemy is left standing.")].join(" "),
    );
  }
});

test("spells, conditions, features and saves with no die read in the language", () => {
  for (const locale of LOCALES) {
    const t = tFor(locale);
    assert.equal(
      turnNoteLine(t, "Imp 1 fails its CON save against Flesh to Stone a third time and is petrified."),
      expected(locale, "{name} fails its {ability} save against {spell} a third time and is {condition}.", {
        name: "Imp 1", ability: translate(locale, "CON"), spell: contentName("spells", "Flesh to Stone", locale), condition: conditionWord("petrified", t, locale),
      }),
    );
    for (const roll of ["null", "failed"]) {
      assert.equal(
        turnNoteLine(t, `Old Worm took 31 damage from inside this turn and fails its CON save (${roll} vs DC 21): it regurgitates Bram at (3,4), Kara, prone beside it.`),
        expected(locale, "{name} took {damage} damage from inside this turn and fails its CON save ({roll} vs DC {dc}): it regurgitates {list}, prone beside it.", {
          name: "Old Worm", damage: 31, roll: expected(locale, "automatic"), dc: 21, list: "Bram (3,4), Kara",
        }),
      );
    }
    assert.equal(
      turnNoteLine(t, "Channel Divinity: Twilight Sanctuary: Bram gains 9 temporary hit points."),
      expected(locale, "{feature}: {name} gains {hp} temporary hit points.", { feature: featureName(locale, "Twilight Sanctuary", "cleric:twilight-sanctuary"), name: "Bram", hp: 9 }),
    );
  }
  // A feature a rules table names takes its name there.
  const blessing = turnNoteLine(tFor("fr"), "Dark One's Blessing: Bram gains 9 temporary hit points.");
  assert.ok(blessing && !blessing.includes("Dark One"), blessing);
});

test("the vampire's own condition on its Regeneration reads in the language", () => {
  const { onlyIf } = parseRegeneration("Regeneration. The vampire regains 20 hit points at the start of its turn if it has at least 1 hit point and isn't in sunlight or running water.");
  for (const locale of LOCALES) {
    assert.equal(
      turnNoteLine(tFor(locale), `Its Regeneration works only if ${onlyIf}: if it does not, take them back with apply_damage.`),
      expected(locale, "Its Regeneration works only if {only}: if it does not, the GM takes them back.", { only: expected(locale, "isn't in sunlight or running water") }),
    );
  }
});

test("no tool's name and no order to the model reaches the reader", () => {
  for (const line of EVERY) {
    for (const key of shows(line)) assert.ok(!/[a-z]_[a-z]|end the encounter|narrate/.test(key), key);
  }
});

test("a note of the fight's or the areas' alone is left to their tables", () => {
  for (const raw of ["Bless wears off.", "The ground heaves under Earthquake.", "The bell tolls thrice.", ""]) {
    assert.equal(turnNoteLine(tFor("fr"), raw), null, raw);
    assert.equal(turnNoteClauses(tFor("fr"), raw), raw);
  }
  assert.ok(fightLine(tFor("fr"), "Bless wears off."));
});

test("what a person wrote is not read as the engine's", () => {
  for (const raw of [
    "Word reaches you: Kara regains 8 hit points.",
    "Word reaches you: Bram is no longer held by the guards.",
    "Word reaches you: Bram is knocked prone by the blast.",
    "Word reaches you: the siege ends: the king is dead.",
    "Kara: “Goblin 1 does not regenerate this turn.”",
    "She says: “Bram's doom comes for them: they die.”",
  ]) {
    assert.equal(turnNoteLine(tFor("fr"), raw), null, raw);
    assert.equal(turnNoteClauses(tFor("fr"), raw), raw);
  }
});

console.log(`test-turn-note-lines: ${passed} passed`);
