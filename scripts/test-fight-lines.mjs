// Issue 1499: the notes a fight leaves in the chat ("Bless wears off.",
// "Bram is dying: their turn is a death save.") read in English at every
// table. The engine keeps its English, the model reads the same notes; the
// chat translates them as it shows them (src/lib/i18n/fight-lines.ts). Every
// expected line is read from the catalogs, never written here, the English
// screen keeps the engine's own words, and a sentence the engine rewords
// fails here instead of going back to English unseen.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-jsx.mjs", import.meta.url);

const { fightLine, fightClauses, FIGHT_SENTENCES, SHORT_FIGHT_SENTENCES, FIGHT_PHRASES } = await import("../src/lib/i18n/fight-lines.ts");
// As the app does at start: the chat asks for its readers through this.
await import("../src/lib/i18n/line-readers-install.ts");
const { TURN_SENTENCES } = await import("../src/lib/i18n/turn-lines.ts");
const { RETURNED_LINES, returnedLine } = await import("../src/lib/i18n/returned-lines.ts");
const { returnReason } = await import("../src/lib/dm/intent-logic.ts");
const { beyondReachWords } = await import("../src/lib/dm/fight-away-logic.ts");
const { attackLine, aimLine, standStillLine } = await import("../src/lib/dm/turn-lines-logic.ts");
const { translateCardReturnedReason } = await import("../src/app/campaigns/[campaignId]/CardReturnedNote.tsx");
const { inMetres, readsMetres } = await import("../src/lib/i18n/distance.ts");
const { translate, installCatalog } = await import("../src/lib/i18n/translate.ts");
const { pluralOf } = await import("../src/lib/messages-logic.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { conditionWord } = await import("../src/lib/battlemap/hand-display.ts");
const { damageTypeWord } = await import("../src/lib/dm/damage-logic.ts");
const { describeEffect } = await import("../src/lib/dm/effects-logic.ts");
const { specialLine } = await import("../src/lib/dm/enemy-special-logic.ts");
const { fightOverLine } = await import("../src/lib/dm/encounter-logic.ts");
const { failLine } = await import("../src/lib/dm/long-casting-logic.ts");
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
const shows = (line) => (typeof line === "string" ? line : line.shows);
const EVERY = [...FIGHT_SENTENCES, ...TURN_SENTENCES, ...SHORT_FIGHT_SENTENCES];

// A value for each slot that reads the same in every language: numbers, and
// names no table knows.
const NUMBERS = { ac: 15, bonus: 2, count: 4, damage: 8, dc: 13, feet: 10, hours: 3, hp: 7, left: 24, level: 5, lost: 6, max: 30, rolled: 18, roll: 17, from: 5, to: 14, total: 9 };
const NAMES = { attacker: "Goblin 1", walker: "Bram", healer: "Kara", rider: "Grusha", mount: "Dapple", steed: "Dapple", target: "Goblin 2", ally: "Tovin", caster: "Ilvane", creature: "Goblin 1", list: "Fern, Moss", names: "Fern", spell: "Ashfall Hymn", effect: "Ashfall Hymn", source: "Ashfall Hymn", condition: "Ashmarked", item: "Ashen Loop", weapon: "Ashen Claw", tool: "resolve_spell", cause: "the tide turned", why: "the tide turned", slot: "the tide turned", parry: "the tide turned", helper: "Ottilie", roller: "Bram", feature: "Ashen Favour", change: "+3", did: "+3", pool: "Channel Divinity" };
const SAMPLE = { name: "Sera", ...NUMBERS, ...NAMES, ability: "WIS", check: "Perception", type: "fire" };
const inLanguage = (locale) => ({ ...SAMPLE, ability: translate(locale, "WIS"), check: translate(locale, "Perception"), type: damageTypeWord("fire", locale), pool: translate(locale, "Channel Divinity") });
const fill = (line, vars = SAMPLE) => line.replace(/\{(\w+)\}/g, (_, slot) => {
  assert.ok(vars[slot] !== undefined, `a sample for {${slot}}`);
  return String(vars[slot]);
});

test("every sentence of the table reads as the catalog's in every language", () => {
  for (const line of EVERY) {
    const raw = fill(says(line));
    for (const locale of LOCALES) {
      assert.equal(fightLine(tFor(locale), raw), expected(locale, shows(line), inLanguage(locale)), `${locale}: ${raw}`);
    }
  }
});

test("the English screen keeps the engine's own words", () => {
  for (const line of EVERY) {
    const raw = fill(says(line));
    assert.equal(fightLine(enT, raw), null);
    assert.equal(fightClauses(enT, raw), raw);
    assert.equal(fightLine((key) => key, raw), null, "a t with no locale is the English screen");
  }
});

// Each stretch of words between two slots must still stand in the engine's
// source. Where the source chooses between words, the choice is cut out.
const engine = [fs.readFileSync(new URL("../src/lib/srd/sense-checks.ts", import.meta.url), "utf8")];
for (const file of fs.readdirSync(new URL("../src/lib/dm/", import.meta.url), { recursive: true })) {
  if (/\.ts$/.test(file)) engine.push(fs.readFileSync(new URL(`../src/lib/dm/${String(file).replaceAll("\\", "/")}`, import.meta.url), "utf8"));
}
const ENGINE = engine.join("\n").replaceAll('\\"', '"');
// Words the source assembles from pieces, checked piece by piece.
const PIECES = {
  " is still dying: their death saves roll as time passes until they are stabilized.": ['${names.length === 1 ? "is" : "are"} still dying: their death saves roll as time passes until they are stabilized.'],
  " are still dying: their death saves roll as time passes until they are stabilized.": ['"are"} still dying: '],
  "The GM moved the turn on.": ['The GM moved the turn on${leaving ? ` from ${leaving}` : ""}.'],
  " damage, slaying ": [" damage${result.dead ? `, slaying ${target.displayName}!`"],
  " is knocked out of the saddle and lands on their feet; ": [' is knocked out of the saddle${standing ? " and lands on their feet" : falls ? " and falls" : ""}; '],
  " is knocked out of the saddle and falls; ": ['falls ? " and falls" : ""}; '],
  " is riderless: it stands where the pair stood, on a token of its own, and keeps its turn.": [" is riderless: it stands where the pair stood, on a token of its own, and ${turnWords}.", '"keeps its turn"'],
  " is riderless: it stands where the pair stood, on a token of its own, and takes a turn of its own from now on, on ": ["takes a turn of its own from now on, on "],
  "'s place in the order, with all its actions.": ["'s place in the order, with all its actions`"],
  " rolled (HP ": [" fire damage of the ${amount} rolled`} (HP "],
  " fire (HP ": ["`${amount} fire`"],
  " check fails automatically, with no dice to roll.": [" fails automatically, with no dice to roll${notes.length", "`${skill} check`"],
  " check fails automatically, with no dice to roll: ": ['`: ${notes.join("; ")}` : ""}.'],
  " save fails automatically, with no dice to roll.": ['"saving_throw" ? "save" : "check"'],
  " save fails automatically, with no dice to roll: ": ['`: ${notes.join("; ")}` : ""}.'],
  "If it is not resolved by the end of ": ["If it is not resolved ${inFight ? `by the end of ${who}'s turn` : \"within the minute\"}, the spell is lost and nothing is spent."],
  "'s turn, the spell is lost and nothing is spent.": ["}, the spell is lost and nothing is spent."],
  "If it is not resolved within the minute, the spell is lost and nothing is spent.": ['"within the minute"'],
  " and cannot return for 24 hours.": ['" and cannot return for 24 hours"'],
  ", held there the whole minute, and does not return.": ['", held there the whole minute, and does not return"'],
  " is left behind as ": ['"is" : "are"} left behind as '],
  " are left behind as ": ['"is" : "are"} left behind as '],
  " goes: out of it, prone where it was.": [" ${going}: out of it, prone where it was.", '"goes"'],
  " casts Spare the Dying: ": [" casts Spare the Dying`"],
  ", and Death's Old Acquaintance needs no Medicine check: ": [" needs no Medicine check`", "Death's Old Acquaintance"],
  ", who stabilizes and is warded against being raised as undead: ": [", who stabilizes and is warded against being raised as undead`"],
  " slot is spent then.": [" slot is spent ${when}.", 'ritual, "then")'],
  " casts Shield (its reaction, a level-": [" casts Shield (its reaction${cost.slot ? `, a level-${cost.slot} slot`"],
  " slot): +5 AC until its next turn turns ": ["): +5 AC until its next turn turns "],
  " casts Shield (its reaction): +5 AC until its next turn turns ": ["): +5 AC until its next turn turns "],
  ...Object.fromEntries(
    ["save", "death save", "check"].flatMap((roll) => [
      [` turned the failed ${roll}: `, [" turned the ${failure}: ", `"failed ${roll}"`]],
      [` was spent on the failed ${roll} and it still fails: `, [" was spent on the ${failure} and it still ", '"misses" : "fails"}: ', `"failed ${roll}"`]],
      [` did not carry the failed ${roll} (`, [" did not carry the ${failure} (", `"failed ${roll}"`]],
      [`'s failed ${roll}: `, ["turned ${roller.name}'s ${failure}`", `"failed ${roll}"`]],
      [`'s failed ${roll} and it still fails: `, ["was spent on ${roller.name}'s ${failure} and it still ", '"misses" : "fails"}`', `"failed ${roll}"`]],
    ]),
  ),
  "), and its use is kept: ": ['), and its ${ROLLS_AGAIN.includes(row.id) ? "use" : "die"} is kept: '],
  "), and its die is kept: ": ['), and its ${ROLLS_AGAIN.includes(row.id) ? "use" : "die"} is kept: '],
  "pact slot level ": ['"pact slot " : ""}level '],
};
test("the engine still writes the words of every sentence", () => {
  const lost = [];
  for (const line of [...EVERY, ...Object.values(FIGHT_PHRASES).flat()]) {
    for (const words of says(line).split(/\{\w+\}/)) {
      if (words.replace(/[^A-Za-z]/g, "").length < 5) continue;
      for (const piece of PIECES[words] ?? [words]) if (!ENGINE.includes(piece)) lost.push(`${says(line)}\n    ${JSON.stringify(piece)}`);
    }
  }
  assert.deepEqual(lost, [], lost.join("\n"));
});

test("several sentences in one note are each read", () => {
  const raw = "Kara's Bless has run its course; their concentration on it ends. Bless wears off. Bram regains 8 hit points (Survivor).";
  for (const locale of LOCALES) {
    const bless = contentName("spells", "Bless", locale);
    assert.equal(
      fightLine(tFor(locale), raw),
      [
        expected(locale, "{name}'s {spell} has run its course; their concentration on it ends.", { name: "Kara", spell: bless }),
        expected(locale, "{effect} wears off.", { effect: bless }),
        expected(locale, "{name} regains {hp} hit points (Survivor).", { name: "Bram", hp: 8 }),
      ].join(" "),
    );
  }
  const lines = "Bram dismounts.\nBless lifts from Bram.";
  assert.equal(fightLine(tFor("fr"), lines), lines.split("\n").map((line) => fightLine(tFor("fr"), line)).join("\n"));
});

test("a note with one sentence nobody knows is left to the other rules", () => {
  assert.equal(fightLine(tFor("fr"), "Bless wears off. The bell tolls thrice."), null);
  assert.equal(fightLine(tFor("fr"), "The bell tolls thrice."), null);
  assert.equal(fightLine(tFor("fr"), ""), null);
  assert.equal(fightClauses(tFor("fr"), "The bell tolls thrice."), "The bell tolls thrice.");
});

test("spells, conditions, items and damage read in the language when a table knows them", () => {
  for (const locale of LOCALES) {
    const t = tFor(locale);
    assert.equal(
      fightLine(t, "Bram is no longer poisoned (the effect ran its course)."),
      expected(locale, "{name} is no longer {condition} (the effect ran its course).", { name: "Bram", condition: conditionWord("poisoned", t, locale) }),
    );
    assert.equal(
      fightLine(t, "Bram's Periapt of Wound Closure closes their wounds: they are stable (unconscious at 0 HP) and regain 1 hit point in 1 hour."),
      expected(locale, "{name}'s {item} closes their wounds: they are stable (unconscious at 0 HP) and regain 1 hit point in {hours} hour.", { name: "Bram", item: contentName("items", "Periapt of Wound Closure", locale), hours: 1 }),
    );
    assert.equal(
      fightLine(t, "Tovin's turn resolves automatically: Tovin attacks Goblin 1 with their weapon and hits for 8 damage."),
      [
        expected(locale, "{name}'s turn resolves automatically:", { name: "Tovin" }),
        expected(locale, "{name} attacks {target} with {weapon} and hits for {damage} damage.", { name: "Tovin", target: "Goblin 1", weapon: expected(locale, "their weapon"), damage: 8 }),
      ].join(" "),
    );
    assert.equal(
      fightLine(t, "Imp 1 is forced back to its home plane by Prismatic Spray's violet ray and cannot return for 24 hours."),
      expected(locale, "{name} is forced back to its home plane by {source} and cannot return for 24 hours.", {
        name: "Imp 1",
        source: expected(locale, "{spell}'s violet ray", { spell: contentName("spells", "Prismatic Spray", locale) }),
      }),
    );
  }
  assert.equal(
    fightLine(tFor("fr"), "Bram at (3,4), Kara at (4,4) are left behind as Worm 1 goes: out of it, prone where it was."),
    expected("fr", "{list} are left behind as {name} goes: out of it, prone where it was.", { list: "Bram (3,4), Kara (4,4)", name: "Worm 1" }),
  );
  assert.notEqual(contentName("spells", "Bless", "fr"), "Bless");
});

test("why a casting failed, and why a check had no dice", () => {
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const line = "{name}'s casting of {spell} fails ({cause}): the spell does not take effect, and no spell slot is spent.";
    const spell = contentName("spells", "Raise Dead", locale);
    const raw = failLine("Kara", "Raise Dead", "failed the DC 12 CON save");
    assert.equal(fightLine(t, raw), expected(locale, line, { name: "Kara", spell, cause: expected(locale, "failed the DC {dc} CON save", { dc: 12 }) }));
    const unknown = failLine("Kara", "Raise Dead", "the tide turned");
    assert.equal(fightLine(t, unknown), expected(locale, line, { name: "Kara", spell, cause: "the tide turned" }));
    assert.equal(
      fightLine(t, "Avery's Dexterity save fails automatically, with no dice to roll: paralyzed: automatically fails DEX saves."),
      expected(locale, "{name}'s {check} save fails automatically, with no dice to roll: {why}.", {
        name: "Avery",
        check: translate(locale, "Dexterity"),
        why: expected(locale, "{condition}: automatically fails {ability} saves", { condition: conditionWord("paralyzed", t, locale), ability: translate(locale, "DEX") }),
      }),
    );
  }
});

test("the end of a fight names who is still dying", () => {
  for (const locale of LOCALES) {
    const one = fightOverLine(["Bram"]);
    assert.equal(fightLine(tFor(locale), one), expected(locale, "The fight is over. {name} is still dying: their death saves roll as time passes until they are stabilized.", { name: "Bram" }));
    const three = fightOverLine(["Bram", "Kara", "Tovin"]);
    assert.equal(
      fightLine(tFor(locale), three),
      expected(locale, "The fight is over. {names} are still dying: their death saves roll as time passes until they are stabilized.", { names: `Bram, Kara${translate(locale, " and ")}Tovin` }),
    );
  }
});

const effect = (over) => describeEffect({ id: "e1", name: "Bless", modifiers: [], duration: "scene", remaining: 0, ...over });

test("a lasting effect reads with what it changes and how long it stays", () => {
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const inside = (field) => {
      const label = translate(locale, field);
      return locale === "de" ? label : `${label.charAt(0).toLocaleLowerCase(locale)}${label.slice(1)}`;
    };
    const name = conditionWord("Bless", t, locale) === "Bless" ? contentName("spells", "Bless", locale) : conditionWord("Bless", t, locale);
    const raw = `Bram: ${effect({ modifiers: [{ field: "ac", mode: "add", value: 2 }, { field: "attack", mode: "advantage", value: 0 }, { field: "speed", mode: "add", value: -10 }], duration: "rounds", remaining: 3 })}`;
    assert.equal(
      fightLine(t, raw),
      expected(locale, "{name}: {effect}: {changes} ({left})", {
        name: "Bram",
        effect: name,
        changes: [
          expected(locale, "{amount} {field}", { amount: "+2", field: inside("Armor Class") }),
          expected(locale, "{field} with advantage", { field: inside("Attack rolls") }),
          expected(locale, "speed -{feet} ft", { feet: 10 }),
        ].join(", "),
        left: pluralOf(t)("{count} round left", "{count} rounds left", { count: 3 }),
      }),
      `${locale}: ${raw}`,
    );
  }
  const held = `Bram: ${effect({ modifiers: [{ field: "save", mode: "disadvantage", value: 0 }], saveAbility: "wis", saveDc: 13 })}`;
  assert.ok(fightLine(tFor("fr"), held)?.includes(expected("fr", "until removed")), held);
  assert.equal(fightLine(tFor("fr"), "Bram: Bless: something odd (3 rounds left)"), null, "a change no field knows stays the engine's");
});

const special = specialLine({
  name: "Ember Wyrm", ability: "Fire Breath", save: "dex", dc: 17, type: "fire", movedTo: "(4,5)",
  rows: [
    { target: "Scout", save: 9, success: false, damage: 48 },
    { target: "Brace", save: 19, success: true, damage: 24, damageApplied: 12 },
    { target: "Corin", autoFailed: "paralyzed", success: false, damage: 48, dying: "Corin is dying." },
    { target: "Dax", save: 4, success: false, damage: 0, conditionApplied: "frightened" },
  ],
});
function specialIn(locale) {
  const t = tFor(locale);
  const hurt = (damage) => expected(locale, "{damage} {type} damage", { damage, type: damageTypeWord("fire", locale), pool: translate(locale, "Channel Divinity") });
  return expected(locale, "{name} moves to {square} and uses {ability} ({save} save DC {dc}): {results}.", {
    name: "Ember Wyrm", square: "(4,5)", ability: contentName("actions", "Fire Breath", locale), save: translate(locale, "DEX"), dc: 17,
    results: [
      `${expected(locale, "{target} fails ({roll})", { target: "Scout", roll: 9 })}, ${hurt(48)}`,
      `${expected(locale, "{target} saves ({roll})", { target: "Brace", roll: 19 })}, ${hurt(12)}`,
      expected(locale, "{results} and falls", { results: `${expected(locale, "{target} fails", { target: "Corin" })}, ${hurt(48)}` }),
      `${expected(locale, "{target} fails ({roll})", { target: "Dax", roll: 4 })}, ${conditionWord("frightened", t, locale)}`,
    ].reduceRight((rest, first) => expected(locale, "{first}; {rest}", { first, rest })),
  });
}

test("a creature's special action reads whole, alone and inside a longer note", () => {
  for (const locale of LOCALES) {
    assert.equal(fightLine(tFor(locale), special), specialIn(locale));
    assert.equal(fightClauses(tFor(locale), `The bell tolls. ${special} The bell tolls.`), `The bell tolls. ${specialIn(locale)} The bell tolls.`);
  }
  const immune = specialLine({ name: "Hag", ability: "Howl", save: "wis", dc: 12, type: "", rows: [{ target: "Bram", immune: "charmed", success: true, damage: 0 }] });
  assert.ok(fightLine(tFor("fr"), immune).includes(expected("fr", "{target} is immune to it", { target: "Bram" })), immune);
});

test("a clause is read beside a turn line the chat has already translated", () => {
  const raw = "Kara ends their turn. Sera is dying: their turn is a death save. It is now Sera's turn (round 3). Initiative 20: the lair stirs (lair_action).";
  for (const locale of LOCALES) {
    const out = fightClauses(tFor(locale), translateSystemNote(tFor(locale), raw));
    assert.ok(out.includes(expected(locale, "{name} is dying: their turn is a death save.", { name: "Sera" })), out);
    assert.ok(out.includes(expected(locale, "Initiative 20: the lair stirs.")), out);
    assert.ok(!/lair_action|Kara ends/.test(out), out);
  }
});

test("what the server spent for a seat with no card reads clause by clause", () => {
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const said = (...clauses) => clauses.reduceRight((rest, first) => expected(locale, "{first}; {rest}", { first, rest }));
    const became = (from, to) => expected(locale, "{from} became {to}", { from, to });
    const left = (count, max) => expected(locale, "{left} of {max} left", { left: count, max });
    assert.equal(
      fightLine(t, "Mirel: Chronal Shift turned Bram's failed save: 5 became 18, 1/2 left."),
      expected(locale, "{helper}: {feature} turned {roller}'s failed roll: {did}.", { helper: "Mirel", feature: expected(locale, "Chronal Shift"), roller: "Bram", did: said(became(5, 18), left(1, 2)) }),
    );
    assert.equal(
      fightLine(t, "Sera: Lucky was spent on the failed death save and it still fails: one more d20 and the higher kept, 3 became 6, luck points 2/3 left."),
      expected(locale, "{name}: {feature} was spent on the failed roll and it still fails: {did}.", {
        name: "Sera",
        feature: expected(locale, "Lucky"),
        did: said(expected(locale, "one more d20 and the higher kept"), became(3, 6), expected(locale, "{pool}: {left} of {max} left", { pool: expected(locale, "Luck points"), left: 2, max: 3 })),
      }),
    );
    assert.equal(
      fightLine(t, "Ottilie: War God's Blessing turned Bram's failed check: 4 became 14, a level of exhaustion, now 1, their reaction is spent."),
      expected(locale, "{helper}: {feature} turned {roller}'s failed roll: {did}.", {
        helper: "Ottilie",
        feature: expected(locale, "War God's Blessing"),
        roller: "Bram",
        did: said(became(4, 14), expected(locale, "Exhaustion {level}", { level: 1 }), expected(locale, "their reaction is spent")),
      }),
    );
  }
});

test("what a person wrote is not read as the engine's", () => {
  for (const raw of [
    "Word reaches you: Grusha dismounts.",
    "Kara: “Bram has died of their wounds.”",
    "Somewhere upstream a heron lifts from the reeds.",
    "The curse wears off. Or does it?",
    "She says the pain wears off.\nThen she laughs.",
    "Kara keeps a promise: “Bram is dying: their turn is a death save.”",
  ]) {
    assert.equal(fightLine(tFor("fr"), raw), null, raw);
    assert.equal(fightClauses(tFor("fr"), raw), raw);
  }
});

// The attack as the engine writes it, built by its own writer: the chat used
// to read one swing that hit, and nothing else.
test("an attack is read with every swing of it, and with what became of its target", () => {
  const swing = { attack: "Scimitar", rolled: 17, hit: true, damage: 8 };
  const line = (over = {}) => attackLine({ name: "Goblin 1", target: "Dr. Vex", attack: "Scimitar", vsAc: 15, fell: false, swings: [swing], ...over });
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const weapon = contentName("items", "Scimitar", locale);
    const hit = (word) => expected(locale, "{roll} vs AC {ac}: {outcome} for {dmg}", { roll: 17, ac: 15, outcome: translate(locale, word), dmg: 8 });
    const missed = expected(locale, "{roll} vs AC {ac}: {outcome}", { roll: 3, ac: 15, outcome: translate(locale, "MISS") });
    const whole = (swings, enemy = "Goblin 1") =>
      expected(locale, "{enemy} attacks {target} with {weapon} ({swings}).", { enemy, target: "Dr. Vex", weapon, swings: swings.reduceRight((rest, first) => expected(locale, "{first}; {rest}", { first, rest })) });
    const reads = (raw, shown) => {
      assert.equal(translateSystemNote(t, raw), shown, `${locale}: ${raw}`);
      // Beside words nobody knows, it is still read.
      assert.equal(fightClauses(t, `The bell tolls. ${raw}`), `The bell tolls. ${shown}`);
    };
    reads(line(), whole([hit("HIT")]));
    reads(line({ fell: true }), `${whole([hit("HIT")])} ${expected(locale, "{target} falls!", { target: "Dr. Vex" })}`);
    reads(line({ died: true, swings: [{ ...swing, crit: true }] }), `${whole([hit("CRIT")])} ${expected(locale, "{target} dies!", { target: "Dr. Vex" })}`);
    reads(
      line({ swings: [swing, { rolled: 3 }, { rolled: 12, duplicate: true }, { attack: "Scimitar", skipped: "Dr. Vex is out of this attack's reach" }] }),
      whole([hit("HIT"), missed, expected(locale, "{roll}: strikes a duplicate", { roll: 12 }), expected(locale, "{weapon} not made: {target} is out of this attack's reach", { weapon, target: "Dr. Vex" })]),
    );
    reads(line({ swings: [swing, { attack: "Scimitar", missed: "the tide turned" }] }), whole([hit("HIT"), "Scimitar: the tide turned"]));
    const unseen = expected(locale, "someone unseen");
    const someone = `${unseen.charAt(0).toLocaleUpperCase()}${unseen.slice(1)}`;
    reads(line({ name: "Someone unseen" }), whole([hit("HIT")], someone));
    reads(aimLine("Someone unseen", "Dr. Vex", "near"), expected(locale, "{name} goes for {target}, the nearest.", { name: someone, target: "Dr. Vex" }));
  }
  const raw = `Skipped enemy turns resolve automatically: ${aimLine("Goblin 1", "Kara", "hurt")} ${line({ target: "Kara", died: true })}`;
  assert.equal(translateSystemNote(enT, raw), raw);
  for (const locale of LOCALES) assert.doesNotMatch(translateSystemNote(tFor(locale), raw), /Skipped|goes for|attacks|HIT for|dies/, locale);
});

test("a creature that did not attack says why in the reader's language", () => {
  const stills = [
    { why: "surprised" }, { why: "no_foe" }, { why: "no_target" }, { why: "waiting" }, { why: "other" }, { why: "held", holder: "Kara" },
    ...["reach", "range", "sight", "fear"].flatMap((why) => [true, false].map((closedIn) => ({ why, target: "Kara", closedIn }))),
  ];
  for (const still of stills) {
    const raw = standStillLine("Goblin 1", still);
    for (const locale of LOCALES) assert.notEqual(translateSystemNote(tFor(locale), raw), raw, `${locale}: ${raw}`);
  }
});

test("why a card went back to the hand reads in the reader's language", () => {
  const values = { x: 3, y: 4, width: 20, height: 15, distance: 45, range: 30, caster: "Ilvane", name: "Sera", feature: "Ashfall Step", spell: "Antimagic Field" };
  for (const line of RETURNED_LINES) {
    const raw = fill(says(line), values);
    assert.equal(translateCardReturnedReason(enT, raw), raw);
    for (const locale of LOCALES) {
      assert.equal(translateCardReturnedReason(tFor(locale), raw), expected(locale, shows(line), { ...values, spell: contentName("spells", "Antimagic Field", locale) }), `${locale}: ${raw}`);
    }
    for (const words of says(line).split(/\{\w+\}/)) {
      if (words.replace(/[^A-Za-z]/g, "").length < 5) continue;
      // zone-rules.ts writes the one field's name into its sentence.
      const piece = words === ", and no teleport works into it or out of it." ? `Antimagic Field${words}` : words;
      assert.ok(ENGINE.includes(piece), `${says(line)}: ${JSON.stringify(words)}`);
    }
  }
  const played = { name: "Sera", characterId: "s", intent: { type: "attack", targetName: "Goblin 1" } };
  for (const locale of LOCALES) {
    const t = tFor(locale);
    assert.equal(translateCardReturnedReason(t, returnReason(played, [])), expected(locale, "Nothing the GM did this turn carried it out."));
    const first = (raw) => raw.slice(0, raw.indexOf(". ") + 1);
    assert.equal(
      translateCardReturnedReason(t, first(beyondReachWords(["Bram", "Kara"], true, "this cannot reach them"))),
      ["Bram", "Kara"].map((name) => expected(locale, "{name} is behind a shut door and comes in on their own turn.", { name })).join(" "),
    );
    assert.equal(translateCardReturnedReason(t, first(beyondReachWords(["Bram"], false, "this cannot reach it"))), expected(locale, "{name} is not at this fight.", { name: "Bram" }));
    assert.equal(returnedLine(t, "The tide turned."), null);
    assert.equal(translateCardReturnedReason(t, "The tide turned."), "The tide turned.", "an unknown reason stays as written, never blank");
  }
});

console.log(`test-fight-lines: ${passed} passed`);
