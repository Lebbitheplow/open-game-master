// Issue 1499: the rest of the table's notes in the chat (a monster's missed
// blow, who runs, a lever pulled, the initiative the GM moved) read in English
// at every table. The engine keeps its English, the model reads the same
// notes; the chat translates them as it shows them
// (src/lib/i18n/table-note-lines.ts). Every expected line is read from the
// catalogs, never written here, the English screen keeps the engine's own
// words, and a sentence the engine rewords fails here instead of going back to
// English unseen.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-jsx.mjs", import.meta.url);

const lines = await import("../src/lib/i18n/table-note-lines.ts");
const { tableNoteLine, tableNoteClauses, TABLE_SENTENCES, SHORT_TABLE_SENTENCES, PART_DOES, OBJECT_DOES, WHOLE_NOTES, TEST_SENTENCES, TABLE_PHRASES } = lines;
// The chat's readers, installed as a language's catalog installs them.
await import("../src/lib/i18n/line-readers-install.ts");
const { inMetres, readsMetres } = await import("../src/lib/i18n/distance.ts");
const { translate, installCatalog } = await import("../src/lib/i18n/translate.ts");
const { pluralOf } = await import("../src/lib/messages-logic.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { damageTypeWord } = await import("../src/lib/dm/damage-logic.ts");
const { conditionWord } = await import("../src/lib/battlemap/hand-display.ts");
const { coinLabel } = await import("../src/lib/srd/currency.ts");
const { attackLine } = await import("../src/lib/dm/turn-lines-logic.ts");
const { rallyLine } = await import("../src/lib/dm/rally-logic.ts");
const { groundLine } = await import("../src/lib/dm/fight-ground-logic.ts");
const { outcomeLine } = await import("../src/lib/dm/fight-event-logic.ts");
const { letGoNote, timedOutNote } = await import("../src/lib/dm/opportunity-ask-logic.ts");
const { helpLine } = await import("../src/lib/dm/help-claim-logic.ts");
const { failLine } = await import("../src/lib/dm/long-casting-logic.ts");
const { describeMount } = await import("../src/lib/srd/mounts.ts");
const { featureWord } = await import("../src/lib/i18n/turn-note-lines.ts");
const { SWING_REASONS } = await import("../src/lib/i18n/turn-lines.ts");
const { translateSystemNote } = await import("../src/app/campaigns/[campaignId]/MessageParts.tsx");

const LOCALES = ["fr", "es", "de", "zh", "tr", "ru"];
const catalogs = Object.fromEntries(LOCALES.map((code) => [code, JSON.parse(fs.readFileSync(new URL(`../src/lib/i18n/${code}.json`, import.meta.url), "utf8"))]));
// The names of attacks, items and creatures come with each language.
for (const code of LOCALES) await import(`../src/lib/i18n/${code}-catalog.ts`);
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
const apart = (locale, parts) => parts.reduceRight((rest, first) => expected(locale, "{first}; {rest}", { first, rest }));
// A condition as the catalog has the bare word, or as a card prints it.
const condition = (name, locale) => {
  const word = translate(locale, name);
  return word === name ? conditionWord(name, tFor(locale), locale) : word;
};
const capital = (words) => `${words.charAt(0).toUpperCase()}${words.slice(1)}`;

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
const alone = (t, raw) => tableNoteLine(t, raw, (rest) => rest);

// A value for each slot: numbers, names no table knows, and the engine's own
// words where the slot takes nothing else, with what they read as.
const SAMPLE = {
  ac: 15, before: 12, bonus: 2, count: 4, damage: 8, dc: 13, feet: 10, hp: 7, left: 2, level: 5, max: 30, roll: 17, seed: 9, size: 4, stage: 1, stages: 3,
  name: "Sera", names: "Fern", target: "Bram", attacker: "Goblin 1", helper: "Kara", mount: "Dapple", caster: "Ilvane", owner: "Tovin", other: "Worm 1",
  part: "Winch", place: "Low Hall", trap: "ashfall snare", monster: "an Ashfall Beast", object: "ashen urn", look: "an ashen door",
  item: "Ashen Loop", form: "Ashen Crown", weapon: "Ashen Claw", ammo: "Ashen Darts", spell: "Ashfall Hymn", shop: "The Ashen Cup", price: "3 gp 5 sp", counter: "oaths",
  feature: "Ashen Ward", type: "fire", save: "WIS", check: "Perception", square: "(3,4)", when: "07:30", why: "turned", cause: "damage", condition: "prone",
  mapError: "the tide turned", who: "Fern (the tide turned)", text: "the tide turned", phase: "Ashen Wrath", tail: "The tide turned.",
  fight: "Ashfall", title: "The Low Road", heroes: "Fern", allies: "Moss", date: "2027-01-02", party: "the tide turned", foes: "Goblin 1", parry: "the tide turned", order: "Fern 12", dice: "d20: 4",
};
const inLanguage = (locale) => ({
  ...SAMPLE,
  save: translate(locale, "WIS"),
  type: damageTypeWord("fire", locale),
  check: translate(locale, "Perception"),
  why: expected(locale, "turned"),
  cause: expected(locale, "set off by damage"),
  condition: condition("prone", locale),
  price: `3 ${coinLabel("gp", locale)} 5 ${coinLabel("sp", locale)}`,
  monster: "Ashfall Beast",
  look: "ashen door",
  trap: "Ashfall snare",
});
const fill = (line, vars = SAMPLE) => line.replace(/\{(\w+)\}/g, (_, slot) => {
  assert.ok(vars[slot] !== undefined, `a sample for {${slot}}`);
  return String(vars[slot]);
});
const said = (locale, line) => shows(line).map((key) => expected(locale, key, inLanguage(locale))).join(" ");

test("every sentence of the table reads as the catalog's in every language", () => {
  for (const line of [...TABLE_SENTENCES, ...SHORT_TABLE_SENTENCES]) {
    for (const locale of LOCALES) assert.equal(alone(tFor(locale), fill(says(line))), said(locale, line), `${locale}: ${says(line)}`);
  }
  for (const line of WHOLE_NOTES) {
    const tail = says(line).endsWith("{tail}") ? ` ${SAMPLE.tail}` : "";
    for (const locale of LOCALES) assert.equal(alone(tFor(locale), fill(says(line))), `${said(locale, line)}${tail}`, `${locale}: ${says(line)}`);
  }
});

test("what a part of the board does reads after its name, after the hand on it and alone", () => {
  for (const line of [...PART_DOES, ...OBJECT_DOES]) {
    // An object that opens the sentence has its own capital.
    const opens = (words) => (says(line).startsWith("{object}") ? capital(words) : words);
    const raw = opens(fill(says(line)));
    for (const locale of LOCALES) {
      const t = tFor(locale);
      const what = said(locale, line).replace(SAMPLE.object, opens(SAMPLE.object));
      assert.equal(alone(t, `Winch: ${raw}`), expected(locale, "{part}: {what}", { part: "Winch", what }), `${locale}: ${raw}`);
      assert.equal(alone(t, `Sera works the lever: ${raw}`), expected(locale, "{name} works {part}: {what}", { name: "Sera", part: translate(locale, "the lever"), what }));
      const checked = `Sera works Winch: it gives (17 against DC 13). ${capital(raw)}`;
      assert.equal(alone(t, checked), `${expected(locale, "{name} works {part}: it gives ({roll} against DC {dc}).", { name: "Sera", part: "Winch", roll: 17, dc: 13 })} ${capital(what)}`);
    }
  }
});

test("an author's test fight and its set-up read whole", () => {
  const [opens] = TEST_SENTENCES;
  for (const line of TEST_SENTENCES.slice(3)) {
    for (const locale of LOCALES) assert.equal(alone(tFor(locale), `${fill(says(opens))} ${fill(says(line))}`), `${said(locale, opens)} ${said(locale, line)}`, `${locale}: ${says(line)}`);
    assert.equal(alone(tFor("fr"), fill(says(line))), null, "read only after the words that open such a note");
  }
  const raw = "Opened from the fight's saved set-up. Saved 2027-01-02 from a test with 2 characters from your library. Foes: Goblin 1 (3 of 7 HP; prone), Goblin 2 down and Goblin 3 gone. Party: Fern (dying; 2 slots spent) and Moss (at 0 HP).";
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const and = translate(locale, " and ");
    const party = pluralOf(t)("{count} character from your library", "{count} characters from your library", { count: 2 });
    const hurt = apart(locale, [expected(locale, "{hp} of {max} HP", { hp: 3, max: 7 }), conditionWord("prone", t, locale)]);
    const spent = apart(locale, [expected(locale, "dying"), pluralOf(t)("{count} slot spent", "{count} slots spent", { count: 2 })]);
    assert.equal(alone(t, raw), [
      expected(locale, "Opened from the fight's saved set-up."),
      expected(locale, "Saved {date} from a test with {party}.", { date: "2027-01-02", party }),
      expected(locale, "Foes: {foes}.", { foes: `Goblin 1 (${hurt}), Goblin 2 (${expected(locale, "out of the fight")})${and}Goblin 3 (${expected(locale, "fled the fight")})` }),
      expected(locale, "Party: {heroes}.", { heroes: `Fern (${spent})${and}Moss (${expected(locale, "at 0 HP")})` }),
    ].join(" "));
  }
});

test("the English screen keeps the engine's own words", () => {
  for (const line of [...TABLE_SENTENCES, ...SHORT_TABLE_SENTENCES, ...WHOLE_NOTES, ...TEST_SENTENCES]) {
    const raw = fill(says(line));
    assert.equal(alone(enT, raw), null);
    assert.equal(tableNoteClauses(enT, raw), raw);
    assert.equal(alone((key) => key, raw), null, "a t with no locale is the English screen");
  }
  for (const raw of ["Goblin 1 attacks Bram with Scimitar (9 vs AC 15: miss).", "The party takes a long rest (8 hours). No benefit from it for Fern (dead).", "Sera mounts up: Dapple, speed 60 ft., independent (keeps its own turn in the order and acts as it wishes)."]) {
    assert.equal(translateSystemNote(enT, raw), raw);
  }
});

// Each stretch of words between two slots must still stand in the engine's
// source. Where the source chooses between words, the choice is cut out.
const ENGINE = ["../src/lib/dm/", "../src/lib/workshop/", "../src/lib/bestiary/", "../src/app/api/campaigns/"]
  .flatMap((folder) => fs.readdirSync(new URL(folder, import.meta.url), { recursive: true }).map((file) => new URL(`${folder}${String(file).replaceAll("\\", "/")}`, import.meta.url)))
  .filter((file) => /\.ts$/.test(file.pathname))
  .concat(["dice-script-logic", "srd/feat-combat"].map((name) => new URL(`../src/lib/${name}.ts`, import.meta.url)))
  .map((file) => fs.readFileSync(file, "utf8"))
  .join("\n")
  .replaceAll('\\"', '"');
// Words the source assembles from pieces, checked piece by piece.
const COMMAND = "obeys Command and comes toward its caster`";
const WARD = ') and cannot bring itself to ${act}.';
const ASKS = 'asks the GM to write ${mode === "guests" ? "a temporary ally" : "a companion"} into the story at the next natural moment.';
const START = ["They start ${CONDITION_WORDS[condition]}."];
const VERB = '${names.length === 1 ? "fights" : "fight"} it';
const BESIDE = [" beside them`", '"the AI GM runs the enemies" : "you run the enemies"'];
const TURNS = "${why}: it ${dashed.error ? \"runs\" : \"takes the Dash action and runs\"}${unseen ? \"\" : ` to ${";
const PIECES = {
  " has half cover: +2 AC": ['has ${cover === 2 ? "half" : "three-quarters"} cover: +${cover} AC`'],
  " has three-quarters cover: +5 AC": ['has ${cover === 2 ? "half" : "three-quarters"} cover: +${cover} AC`'],
  "d8 radiant, against an undead or fiend": [' slot): +${dice}d8 radiant${undeadOrFiend ? ", against an undead or fiend"'],
  " save (automatic failure)": ['${saved ? "makes" : "fails"} the ${onHit.save.toUpperCase()} save (${save.autoFailed ? "automatic failure"'],
  " casts Shield (its reaction, a level-": [" casts Shield (its reaction${cost.slot ? `, a level-${cost.slot} slot`"],
  " slot): +5 AC until its next turn turns ": ["): +5 AC until its next turn turns "],
  " casts Shield (its reaction): +5 AC until its next turn turns ": ["): +5 AC until its next turn turns "],
  ": Mobile (attacked in melee this turn).": ['?? "Mobile"} (attacked in melee this turn).'],
  ": Skirmisher (attacked in melee this turn).": ['"Skirmisher"', "} (attacked in melee this turn)."],
  ") and cannot bring itself to attack ": [WARD, "`attack ${target.name}; the attack is lost`"],
  "; the attack is lost.": ["; the attack is lost`"],
  ") and cannot bring itself to cast at ": [WARD, "`cast at ${target.name}; the spell is lost`"],
  "; the spell is lost.": ["; the spell is lost`"],
  " pulls away: the attack goes to one of ": [" pulls away: ${decoy}.", "`the attack goes to one of "],
  ") and destroys it; the spell ends.": [') and destroys it; ${next > 0 ? `${next} left` : "the spell ends"}`'],
  " and held fast: it tries to escape (and breaks free).": [' and held fast: it tries to escape (${freed.success ? "and breaks free" : "and fails"}).'],
  " and held fast: it tries to escape (and fails).": ['"and breaks free" : "and fails"}).'],
  ": it takes the Dash action and runs to ": [TURNS],
  ": it runs to ": [TURNS],
  ": it runs.": [TURNS],
  " obeys Command and comes toward its caster, walking to ": [COMMAND, "`${line}, walking to ${"],
  " obeys Command and comes toward its caster: within 5 feet of them, its turn ends.": [COMMAND, '": within 5 feet of them, its turn ends."'],
  " obeys Command and comes toward its caster.": [COMMAND],
  ": it gives (": [': ${made ? "it gives" : "it does not give"} ('],
  ": it does not give (": [': ${made ? "it gives" : "it does not give"} ('],
  " moves up the order.": [" moves ${edit.direction} the order.", '"up"'],
  " moves down the order.": [" moves ${edit.direction} the order."],
  " rolls check with advantage.": [" rolls ${check} with advantage.", '` : ""}check`'],
  "'s player asks the GM to write a companion into the story at the next natural moment.": ["`${hero}'s player`", ASKS],
  "'s player asks the GM to write a temporary ally into the story at the next natural moment.": [ASKS],
  "A player asks the GM to write a companion into the story at the next natural moment.": ['"A player"', ASKS],
  "A player asks the GM to write a temporary ally into the story at the next natural moment.": [ASKS],
  "A long rest begun from now on will count.": ['A long rest begun ${fromWhen === "now" ? "from now on" : `at ${fromWhen} or later`} will count.'],
  "A long rest begun at ": ["`at ${fromWhen} or later`"],
  " or later will count.": ["or later`} will count."],
  " turns back to fight.": ['? "turns" : "turn"} back to fight.'],
  " turn back to fight.": ['? "turns" : "turn"} back to fight.'],
  " keeps running.": ['? "keeps" : "keep"} running.'],
  " keep running.": ['? "keeps" : "keep"} running.'],
  " joins the fight.": ['? "joins" : "join"} the fight.'],
  " join the fight.": ['? "joins" : "join"} the fight.'],
  " is bloodied.": [' is ${outcome.half ? "bloodied" : "wounded"}.'],
  " is wounded.": [' is ${outcome.half ? "bloodied" : "wounded"}.'],
  " is pushed clear.": ['? "is" : "are"} pushed clear.'],
  " are pushed clear.": ['? "is" : "are"} pushed clear.'],
  " is forced back.": ['? "is" : "are"} forced back.'],
  " are forced back.": ['? "is" : "are"} forced back.'],
  "it slides across, carrying ": ["it slides across${moved.length ? `, carrying "],
  "it slides across.": ["it slides across${moved.length"],
  "with a grinding of stone it makes a quarter turn, and ": ["with a grinding of stone it makes a quarter turn${moved.length ? `, and "],
  "with a grinding of stone it makes a quarter turn.": ["with a grinding of stone it makes a quarter turn${moved.length"],
  "something here is ": ['"something here"', "${what} is ${withArticle("],
  " turns against the party. ": [" turns against the party.${why}"],
  " fights beside the party again. ": [" fights beside the party again.${why}"],
  "Opened from the fight's saved set-up: its initiative order replaces the opening rolls above.": ["Opened from the fight's saved set-up${", '": its initiative order replaces the opening rolls above"'],
  "Opened from the fight's saved set-up.": ["Opened from the fight's saved set-up${"],
  " fights it, with ": [VERB, "`, with ${listed(beside)}"],
  " fight it, with ": [VERB],
  " beside them; the AI GM runs the enemies.": BESIDE,
  " beside them; you run the enemies.": BESIDE,
  " fights it; the AI GM runs the enemies.": [VERB, BESIDE[1]],
  " fight it; the AI GM runs the enemies.": [VERB, BESIDE[1]],
  " fights it; you run the enemies.": [VERB, BESIDE[1]],
  " fight it; you run the enemies.": [VERB, BESIDE[1]],
  "They start after a fight and a short rest: three quarters of their hit points, a third of their spell slots spent.": [...START, '"after a fight and a short rest: three quarters of their hit points, a third of their spell slots spent"'],
  "They start worn down, two or three fights in with no rest: half their hit points, two thirds of their slots and uses spent.": [...START, '"worn down, two or three fights in with no rest: half their hit points, two thirds of their slots and uses spent"'],
  "Dice: Seed ": ["`Dice: ${diceText}`", "`Seed ${"],
  "Dice: Forced next: ": ["`Dice: ${diceText}`", "`Forced next: ${"],
  "'s mount is out of this attack's reach": ["'s mount`", "${what} is out of this attack's reach"],
  "its Multiattack's melee attacks leave one attack at range a turn": ['its Multiattack\'s melee attacks leave ${allowed === 1 ? "one attack" : `${allowed} attacks`} at range a turn'],
  " attacks at range a turn": [" attacks`} at range a turn"],
  "'s Wind Wall stands between them: the shot at ": ["'s ` : \"\"}Wind Wall stands between them: the shot at "],
};
test("the engine still writes the words of every sentence", () => {
  const lost = [];
  for (const line of [TABLE_SENTENCES, SHORT_TABLE_SENTENCES, PART_DOES, OBJECT_DOES, WHOLE_NOTES, TEST_SENTENCES, ...Object.values(TABLE_PHRASES)].flat()) {
    for (const words of says(line).split(/\{\w+\}/)) {
      if (words.replace(/[^A-Za-z]/g, "").length < 5) continue;
      for (const piece of PIECES[words] ?? [words]) if (!ENGINE.includes(piece)) lost.push(`${says(line)}\n    ${JSON.stringify(piece)}`);
    }
  }
  assert.deepEqual(lost, [], lost.join("\n"));
});

const strike = (swings, over = {}) => attackLine({ name: "Goblin 1", target: "Bram", attack: "Scimitar", vsAc: 15, fell: false, swings, ...over });
const HIT = "{roll} vs AC {ac}: {outcome} for {dmg}";
const MISS = "{roll} vs AC {ac}: {outcome}";
const MANY = "{enemy} attacks {target} with {weapon} ({swings}).";
// The attack with one swing in its bracket.
const one = (locale, swing, { roll, ac, outcome, dmg, ...who }) => expected(locale, MANY, { ...who, swings: expected(locale, swing, { roll, ac, outcome, dmg }) });
const actionName = (name, locale) => {
  const action = contentName("actions", name, locale);
  return action === name ? contentName("items", name, locale) : action;
};

test("an enemy's blows read whole: hit, missed, critical, on a duplicate, not made", () => {
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const base = { enemy: "Goblin 1", target: "Bram", weapon: actionName("Scimitar", locale), ac: 15 };
    const reads = (raw, want) => assert.equal(translateSystemNote(t, raw), want, `${locale}: ${raw}`);
    reads(strike([{ rolled: 9 }]), one(locale, MISS, { ...base, roll: 9, outcome: translate(locale, "MISS") }));
    reads(strike([{ rolled: 18, hit: true, damage: 6 }]), one(locale, HIT, { ...base, roll: 18, outcome: translate(locale, "HIT"), dmg: 6 }));
    reads(
      strike([{ rolled: 27, hit: true, damage: 11, crit: true }], { fell: true }),
      `${one(locale, HIT, { ...base, roll: 27, outcome: translate(locale, "CRIT"), dmg: 11 })} ${expected(locale, "{target} falls!", { target: "Bram" })}`,
    );
    reads(
      strike([{ rolled: 18, hit: true, damage: 6 }, { rolled: 12, duplicate: true }, { attack: "Bite", skipped: "it follows only a hit, and the attack before it missed" }], { attack: "Scimitar, Bite", died: true }),
      `${expected(locale, MANY, {
        ...base,
        weapon: `${base.weapon}, ${actionName("Bite", locale)}`,
        swings: apart(locale, [
          expected(locale, "{roll} vs AC {ac}: {outcome} for {dmg}", { roll: 18, ac: 15, outcome: translate(locale, "HIT"), dmg: 6 }),
          expected(locale, "{roll}: strikes a duplicate", { roll: 12 }),
          expected(locale, "{weapon} not made: {why}", { weapon: actionName("Bite", locale), why: expected(locale, "it follows only a hit, and the attack before it missed") }),
        ]),
      })} ${expected(locale, "{target} dies!", { target: "Bram" })}`,
    );
  }
  assert.notEqual(actionName("Scimitar", "fr"), "Scimitar");
});

test("why a swing was not made, or missed whatever it rolled", () => {
  for (const line of SWING_REASONS) {
    const missed = says(line).includes("Wind Wall");
    const raw = strike([{ attack: "Ashen Claw", [missed ? "missed" : "skipped"]: fill(says(line)) }]);
    for (const locale of LOCALES) {
      const swing = expected(locale, missed ? "{weapon}: {why}" : "{weapon} not made: {why}", { weapon: "Ashen Claw", why: said(locale, line) });
      assert.equal(alone(tFor(locale), raw), expected(locale, MANY, { enemy: "Goblin 1", target: "Bram", weapon: actionName("Scimitar", locale), swings: swing }), `${locale}: ${raw}`);
    }
  }
});

test("the lines after The monsters act are each read, and the model's reasons stay", () => {
  const raw = `The monsters act: ${strike([{ rolled: 9 }])} (It hates elves. Badly.) Goblin 2 is fleeing: it takes the Dash action and runs to (3,4). Goblin 3 cannot reach Bram this turn. St. Orla holds.`;
  for (const locale of LOCALES) {
    const text = [
      one(locale, MISS, { enemy: "Goblin 1", target: "Bram", weapon: actionName("Scimitar", locale), roll: 9, ac: 15, outcome: translate(locale, "MISS") }),
      "(It hates elves. Badly.)",
      expected(locale, "{name} is {why}: it takes the Dash action and runs to {square}.", { name: "Goblin 2", why: expected(locale, "fleeing"), square: "(3,4)" }),
      expected(locale, "{name} cannot reach {target} this turn.", { name: "Goblin 3", target: "Bram" }),
      expected(locale, "{name} holds.", { name: "St. Orla" }),
    ].join(" ");
    const t = tFor(locale);
    assert.equal(translateSystemNote(t, raw), expected(locale, "The monsters act: {text}", { text }));
    assert.equal(translateSystemNote(t, raw.replace("The monsters act:", "Legendary action:")), `${expected(locale, "Legendary action:")} ${text}`);
    assert.equal(translateSystemNote(t, raw.replace("The monsters act:", "Skipped enemy turns resolve automatically:")), `${expected(locale, "Skipped enemy turns resolve automatically:")} ${text}`);
  }
  const unknown = "The monsters act: The bell tolls thrice. And then twice.";
  assert.equal(translateSystemNote(tFor("fr"), unknown), expected("fr", "The monsters act: {text}", { text: "The bell tolls thrice. And then twice." }));
});

test("an opportunity attack reads with what followed it, and with who did not answer", () => {
  const blow = "Goblin 1 takes an opportunity attack as Bram pulls away: hit for 5 damage.";
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const hit = expected(locale, "{attacker} takes an opportunity attack as {walker} pulls away: hit for {damage} damage.", { attacker: "Goblin 1", walker: "Bram", damage: 5 });
    const both = ["prone", "restrained"].map((name) => condition(name, locale)).join(translate(locale, " and "));
    assert.equal(translateSystemNote(t, blow), hit);
    assert.equal(translateSystemNote(t, `${blow} Bram is prone and restrained.`), `${hit} ${expected(locale, "{name} is {condition}.", { name: "Bram", condition: both })}`);
    assert.equal(translateSystemNote(t, timedOutNote("Kara", blow)), `${expected(locale, "{name}'s player did not answer in time, so the opportunity attack was taken.", { name: "Kara" })} ${hit}`);
    assert.equal(translateSystemNote(t, letGoNote("Kara", "Goblin 1")), expected(locale, "{name} lets {target} go: no opportunity attack, and the reaction is kept.", { name: "Kara", target: "Goblin 1" }));
  }
});

test("a rally, a fight's events and the ground read as the engine joins them", () => {
  const rolled = [{ name: "Goblin 1", total: 14, back: true }, { name: "Goblin 2", total: 15, back: true }, { name: "Goblin 3", total: 3, back: false }];
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const names = `Goblin 1${translate(locale, " and ")}Goblin 2`;
    assert.equal(alone(t, rallyLine(null, rolled)), [
      expected(locale, "A voice among the enemy calls its side back."),
      expected(locale, "{names} turn back to fight.", { names }),
      expected(locale, "{names} keeps running.", { names: "Goblin 3" }),
    ].join(" "));
    const events = [{ kind: "reinforce", names: ["Goblin 1", "Goblin 2"] }, { kind: "hurt", name: "Goblin 3", half: true }, { kind: "condition", name: "Goblin 3", condition: "prone", remove: true }, { kind: "visibility", name: "Goblin 4", hidden: false }];
    assert.equal(alone(t, `${events.map(outcomeLine).join(" ")} ${groundLine("water", ["Goblin 1", "Goblin 2"])}`), [
      expected(locale, "{names} join the fight.", { names }),
      expected(locale, "{name} is bloodied.", { name: "Goblin 3" }),
      expected(locale, "{name} is no longer {condition}.", { name: "Goblin 3", condition: condition("prone", locale) }),
      expected(locale, "{name} appears.", { name: "Goblin 4" }),
      capital(expected(locale, "Water floods the ground.")),
      expected(locale, "{names} are pushed clear.", { names }),
    ].join(" "));
  }
});

test("what the engine puts inside its sentences reads in the language", () => {
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const help = "With {helper}'s help, {name} rolls {check} with advantage.";
    assert.equal(alone(t, helpLine("Kara", "Bram", "Dexterity check")), expected(locale, help, { helper: "Kara", name: "Bram", check: expected(locale, "{ability} check", { ability: translate(locale, "Dexterity") }) }));
    assert.equal(alone(t, "Someone unseen is broken and runs for it."), expected(locale, "{name} is broken and runs for it.", { name: expected(locale, "Someone unseen") }));
    assert.equal(
      alone(t, "Bram buys Rope, Hempen (50 feet) x2 at The Ashen Cup for 2 gp."),
      expected(locale, "{name} buys {item} x{count} at {shop} for {price}.", { name: "Bram", item: contentName("items", "Rope, Hempen (50 feet)", locale), count: 2, shop: "The Ashen Cup", price: `2 ${coinLabel("gp", locale)}` }),
    );
    assert.equal(
      alone(t, "Gathered from the field after the fight: Bram recovers 4 of the Ashen Darts they loosed; Kara takes back the Javelin they threw."),
      expected(locale, "Gathered from the field after the fight: {rows}.", {
        rows: apart(locale, [
          expected(locale, "{name} recovers {count} of the {ammo} they loosed", { name: "Bram", count: 4, ammo: "Ashen Darts" }),
          expected(locale, "{name} takes back the {weapon} they threw", { name: "Kara", weapon: actionName("Javelin", locale) }),
        ]),
      }),
    );
    for (const [cause, vars] of [["casting {spell} took the concentration", { spell: "Ashfall Hymn" }], ["{spell} took the concentration", { spell: "Ashfall Hymn" }], ["their concentration on it was gone", {}], ["{name} no longer carries {item}", { name: "Sera", item: "Ashen Loop" }], ["{item} failed to cast it", { item: "Ashen Loop" }]]) {
      assert.ok(translateSystemNote(t, failLine("Kara", "Ashfall Dirge", fill(cause))).includes(expected(locale, cause, vars)), `${locale}: ${cause}`);
    }
    const mount = translateSystemNote(t, `Sera mounts up: ${describeMount({ name: "Dapple", speed: 60, controlled: false })}.`);
    assert.ok(mount.includes(expected(locale, "independent (keeps its own turn in the order and acts as it wishes)")), mount);
    // In French the metre's sign takes no full stop, least of all before a comma.
    if (locale === "fr") assert.match(mount, /\d m, /, mount);
  }
});

test("a long rest says who gains nothing, why, and from when the next one counts", () => {
  const raw = "The party takes a long rest (8 hours). No benefit from it for Fern (dead); Moss (at 0 hit points; a long rest needs at least 1 to begin with). Too soon for another long rest for Bram, Kara (one in 24 hours): the hours count as a short rest for them. A long rest begun at 07:30 tomorrow or later will count.";
  for (const locale of LOCALES) {
    const out = translateSystemNote(tFor(locale), raw);
    const who = apart(locale, [`Fern (${expected(locale, "no longer alive")})`, `Moss (${expected(locale, "at 0 hit points; a long rest needs at least 1 to begin with")})`]);
    const want = [
      expected(locale, "No benefit from it for {who}.", { who }),
      expected(locale, "Too soon for another long rest for {names} (one in 24 hours): the hours count as a short rest for them.", { names: "Bram, Kara" }),
      expected(locale, "A long rest begun at {when} or later will count.", { when: expected(locale, "{time} tomorrow", { time: "07:30" }) }),
    ].join(" ");
    assert.ok(out.endsWith(want), `${locale}: ${out}`);
    const date = expected(locale, "{weekday}, {date}", { weekday: "Ashday", date: expected(locale, "{month} {day}, {time}", { month: "Bloom", day: 3, time: "07:30" }) });
    assert.equal(alone(tFor(locale), "A long rest begun at 07:30 on Ashday, Bloom 3 or later will count."), expected(locale, "A long rest begun at {when} or later will count.", { when: date }));
  }
});

test("a sentence is read inside a note other rules have the rest of", () => {
  const raw = `The bell tolls. ${strike([{ rolled: 9 }])} Sera swings at Goblin 2 as it breaks away and misses (9 vs AC 15). The bell tolls.`;
  for (const locale of LOCALES) {
    const blow = one(locale, MISS, { enemy: "Goblin 1", target: "Bram", weapon: actionName("Scimitar", locale), roll: 9, ac: 15, outcome: translate(locale, "MISS") });
    assert.equal(tableNoteClauses(tFor(locale), raw), `The bell tolls. ${blow} ${expected(locale, "{name} swings at {target} as it breaks away and misses ({roll} vs AC {ac}).", { name: "Sera", target: "Goblin 2", roll: 9, ac: 15 })} The bell tolls.`);
  }
});

const CATCHES = "{name} catches {target} with an opportunity attack as it breaks away:";
test("a character's opportunity attack on an enemy reads with its notes and how it left the enemy", () => {
  for (const words of [" catches ${enemy.displayName} with an opportunity attack as it breaks away: ${", 'crit ? "a critical hit, " : ""', '} damage${notes.length ? ` (${notes.join("; ")})` : ""}. ${', "`${enemy.displayName} drops.`", "`It is now ${healthState("]) assert.ok(ENGINE.includes(words), words);
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const vars = { name: "St. Orla", target: "Goblin 1", damage: 7 };
    const now = (state) => expected(locale, "It is now {state}.", { state: translate(locale, state) });
    const drops = expected(locale, "{name} drops.", { name: "Goblin 1" });
    const lead = "St. Orla catches Goblin 1 with an opportunity attack as it breaks away:";
    const cases = [
      [`${lead} 7 damage. It is now near death.`, `${expected(locale, `${CATCHES} {damage} damage.`, vars)} ${now("near death")}`],
      [`${lead} a critical hit, 7 damage. Goblin 1 drops.`, `${expected(locale, `${CATCHES} a critical hit, {damage} damage.`, vars)} ${drops}`],
      // A note no table knows, brackets and all, stays as written.
      [`${lead} 7 damage (Bite: Goblin 1 is immune to being prone (by its nature); the tide turned). It is now wounded.`, `${expected(locale, `${CATCHES} {damage} damage ({notes}).`, { ...vars, notes: "Bite: Goblin 1 is immune to being prone (by its nature); the tide turned" })} ${now("wounded")}`],
      ...TABLE_PHRASES.blow.map((line) => [
        `St. Orla swings at Goblin 1 as it breaks away and misses (17 vs AC 15; ${fill(line)}).`,
        expected(locale, "{name} swings at {target} as it breaks away and misses ({roll} vs AC {ac}; {parry}).", { ...vars, roll: 17, ac: 15, parry: said(locale, line) }),
      ]),
    ];
    for (const [raw, want] of cases) {
      assert.equal(translateSystemNote(t, raw), want, `${locale}: ${raw}`);
      assert.equal(translateSystemNote(t, `The monsters act: ${raw} Goblin 2 holds.`), expected(locale, "The monsters act: {text}", { text: `${want} ${expected(locale, "{name} holds.", { name: "Goblin 2" })}` }));
      assert.equal(tableNoteClauses(t, `The bell tolls. ${raw}`).startsWith("The bell tolls. St. Orla catches"), false, `${locale}: inside a longer note: ${raw}`);
      assert.equal(translateSystemNote(enT, raw), raw);
    }
  }
  assert.equal(alone(tFor("fr"), "Sera catches Bram with an opportunity attack as it breaks away: 7 damage. The tide turned."), null);
});

test("a note in a blow's brackets is read whole or left exactly as written", () => {
  const curse = "Hexblade's Curse: Goblin 1 dies cursed, and Kara regains 5 hit points.";
  const drained = "Bite: Goblin 1's hit point maximum is reduced by the damage taken until it finishes a long rest; the GM keeps that count.";
  const parried = "Goblin 1 parries (its reaction): +2 AC turns 17 against AC 15 into a miss";
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const pare = expected(locale, "{name} parries (its reaction): +{bonus} AC turns {roll} against AC {ac} into a miss", { name: "Goblin 1", bonus: 2, roll: 17, ac: 15 });
    for (const [notes, shown] of [
      [curse, curse],
      [drained, drained],
      // Neighbours of the notes that are read, with words of their own.
      ...[
        "Hold the Line: its speed is 0 for the rest of the turn",
        "Bite: Goblin 1 is immune to being prone",
        "Bite: Ogre 1 is Large, too large to be grappled by it (Medium or smaller).",
        "Bite: 7 poison damage (half, on the save)",
        "resistant to all damage: halved",
      ].map((note) => [note, note]),
      // A read note between two that are not.
      [`${curse}; ${parried}; ${drained}`, apart(locale, [curse, pare, drained])],
    ]) {
      const blow = `${expected(locale, `${CATCHES} {damage} damage ({notes}).`, { name: "Kara", target: "Goblin 1", damage: 7, notes: shown })} ${expected(locale, "{name} drops.", { name: "Goblin 1" })}`;
      const raw = `Kara catches Goblin 1 with an opportunity attack as it breaks away: 7 damage (${notes}). Goblin 1 drops.`;
      assert.equal(translateSystemNote(t, raw), blow, locale);
      assert.equal(translateSystemNote(t, `The monsters act: ${raw}`), expected(locale, "The monsters act: {text}", { text: blow }), locale);
      assert.equal(translateSystemNote(t, `The bell tolls. ${raw} The bell tolls.`), `The bell tolls. ${blow} The bell tolls.`, locale);
      assert.equal(translateSystemNote(enT, raw), raw);
    }
  }
});

test("what rides on a character's blow reads by its names, its dice and its saves", () => {
  const BITE = "{weapon}: {name} ";
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const bite = { weapon: actionName("Bite", locale), name: "Goblin 1", save: translate(locale, "STR"), dc: 11 };
    const feature = (name) => featureWord(name, t, locale);
    const notes = [
      ["Sneak Attack: +4d6", "Sneak Attack: +{count}d6", { count: 4 }],
      ["Sneak Attack: +7d6 (Eye for Weakness: +3d6)", "Sneak Attack: +{count}d6 ({feature}: +{bonus}d6)", { count: 7, bonus: 3, feature: feature("Eye for Weakness") }],
      ["St. Ivo has three-quarters cover: +5 AC", "{name} has three-quarters cover: +5 AC", { name: "St. Ivo" }],
      ["Divine Smite (level 1 slot): +3d8 radiant, against an undead or fiend", "Divine Smite (level {level} slot): +{count}d8 radiant, against an undead or fiend", { level: 1, count: 3 }],
      ["Bite: Goblin 1 makes the STR save (15 vs DC 11)", `${BITE}makes the {save} save ({roll} vs DC {dc})`, { ...bite, roll: 15 }],
      ["Bite: Goblin 1 fails the STR save (-1 vs DC 11)", `${BITE}fails the {save} save ({roll} vs DC {dc})`, { ...bite, roll: -1 }],
      ["Bite: Goblin 1 is grappled and restrained (escape DC 14, until the grapple ends)", `${BITE}is {condition} (escape DC {dc}, until the grapple ends)`, { ...bite, dc: 14, condition: `${condition("grappled", locale)}${translate(locale, " and ")}${condition("restrained", locale)}` }],
      ["Bite: Goblin 1 is poisoned (it saves again at the end of each of its turns)", `${BITE}is {condition} (it saves again at the end of each of its turns)`, { ...bite, condition: condition("poisoned", locale) }],
      ["Touch of Death: Kara gains 9 temporary hit points.", "{feature}: {name} gains {hp} temporary hit points.", { feature: feature("Touch of Death"), name: "Kara", hp: 9 }],
      ["Dark One's Blessing: Kara gains 9 temporary hit points.", "{feature}: {name} gains {hp} temporary hit points.", { feature: feature("Dark One's Blessing"), name: "Kara", hp: 9 }],
    ].map(([raw, key, vars]) => [raw, expected(locale, key, vars)]);
    const all = [notes.map(([raw]) => raw).join("; "), apart(locale, notes.map(([, want]) => want))];
    for (const [raw, want] of [...notes, all]) {
      const line = `Kara catches Goblin 1 with an opportunity attack as it breaks away: 7 damage (${raw}). Goblin 1 drops.`;
      assert.equal(translateSystemNote(t, line), `${expected(locale, `${CATCHES} {damage} damage ({notes}).`, { name: "Kara", target: "Goblin 1", damage: 7, notes: want })} ${expected(locale, "{name} drops.", { name: "Goblin 1" })}`, `${locale}: ${raw}`);
      assert.equal(translateSystemNote(enT, line), line);
    }
  }
  assert.notEqual(featureWord("Dark One's Blessing", tFor("fr"), "fr"), "Dark One's Blessing");
});

test("the fight's and the table's sentences after a blow or an area are read once, after it", () => {
  const blow = "Goblin 1 takes an opportunity attack as Bram pulls away: hit for 7 damage (7 slashing).";
  const pushed = "Bram is pushed to (3,4).";
  const broken = "Sera is broken and flees the fight.";
  const faded = "Kara is no longer concentrating on Ashfall Hymn (the spell has ended).";
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const area = expected(locale, "{name} is pushed to ({x},{y}).", { name: "Bram", x: 3, y: 4 });
    const after = `${expected(locale, "{name} is broken and flees the fight.", { name: "Sera" })} ${expected(locale, "{name} is no longer concentrating on {spell} (the spell has ended).", { name: "Kara", spell: "Ashfall Hymn" })}`;
    // "The tide turned." is no table's: the note is read clause by clause.
    assert.equal(translateSystemNote(t, `${pushed} ${broken} ${faded} The tide turned.`), `${area} ${after} The tide turned.`, locale);
    const read = translateSystemNote(t, `${blow} ${broken} ${faded}`);
    assert.ok(read.endsWith(` ${after}`), `${locale}: ${read}`);
    // What is in the reader's language already is left alone.
    const shown = translateSystemNote(t, `${pushed} ${faded}`);
    assert.equal(translateSystemNote(t, shown), shown, locale);
    assert.equal(translateSystemNote(enT, `${pushed} ${broken}`), `${pushed} ${broken}`);
  }
});

test("what a person wrote is not read as the engine's", () => {
  const fr = tFor("fr");
  for (const raw of [
    "The bell tolls thrice.",
    "Kara: “Bram is broken and flees the fight.”",
    "The door holds. For now.",
    "Bram is late.",
    "the wolf appears.",
    "She says it jams.",
    "Goblin 1 attacks Bram with fury (and no small joy).",
    "Bram attacks the problem with Scimitar (his best idea: wait).",
  ]) {
    assert.equal(alone(fr, raw), null, raw);
    assert.equal(tableNoteClauses(fr, raw), raw);
  }
  const kept = "The fight goes by turns now. Kept for their own turn (say go when it comes): Sera, “I hit the wolf. It falls!”";
  assert.ok(translateSystemNote(fr, kept).endsWith("Sera, “I hit the wolf. It falls!”"));
  // Somebody's own words inside the engine's note stay theirs.
  const clue = "Goblin 1 appears. Sera is prone.";
  assert.equal(alone(fr, `A clue: ${clue}`), expected("fr", "A clue: {text}", { text: clue }));
  assert.equal(alone(fr, `Sera turns against the party. ${clue}`), `${expected("fr", "{name} turns against the party.", { name: "Sera" })} ${clue}`);
});

// Every pattern of every table used to search the whole of a note: an act's
// recap of 1,400 characters took over a second, and longer on a phone. The
// bound is a hundred times what it takes now, for a busy machine.
test("a long recap is shown at once", () => {
  const recap = `Act II, "The Grey Passage", comes to a close. ${"You followed the sailors down to the quay and asked each of them by name what they had seen in the fog that night; none would say. ".repeat(20)}`.trim();
  const from = performance.now();
  for (const locale of LOCALES) assert.ok(translateSystemNote(tFor(locale), recap).includes("none would say."));
  const took = performance.now() - from;
  assert.ok(took < 6000, `${Math.round(took)} ms`);
});

console.log(`test-table-note-lines: ${passed} passed`);
