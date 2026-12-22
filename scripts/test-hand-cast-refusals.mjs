// Issue 1499 (cases 3 and 5): a cleric's Hand at a French table showed the
// cast guard's English on a shut spell card ("Cure Wounds needs a free hand
// for its gestures, and both of the character's hands are full…"), and the
// effect a spell card lays under its name as stored ("blessed", "shield of
// faith"). The engine keeps its English, the model reads it; the card and the
// actions route read the refusal in the reader's words
// (src/lib/battlemap/cast-refusal-words.ts), and conditionWord reads a spell's
// effect through the spells table (src/lib/battlemap/hand-display.ts). Every
// expected line is read from the catalog or the name tables, never written
// here, and the English screen keeps the engine's own words.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-jsx.mjs", import.meta.url);

const { castRefusalLine } = await import("../src/lib/battlemap/cast-refusal-words.ts");
const { conditionWord } = await import("../src/lib/battlemap/hand-display.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { casterStateProblem, silenceRefusal, bonusSpellProblem, spentSlotRefusal, LEVELLED_SPELL } = await import("../src/lib/dm/cast-rules.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");

const LOCALES = ["fr", "es", "de", "zh", "tr", "ru"];
const catalogs = {};
for (const code of LOCALES) {
  catalogs[code] = JSON.parse(fs.readFileSync(new URL(`../src/lib/i18n/${code}.json`, import.meta.url), "utf8")).messages;
}
// The name tables come with each language's catalog, as the browser loads them.
assert.equal(contentName("spells", "Bless", "fr"), "Bless");
for (const code of LOCALES) await import(`../src/lib/i18n/${code}-catalog.ts`);
const tFor = (locale) => (key, vars) => translate(locale, key, vars);

// The catalog's own line for a key, its placeholders filled in.
function expected(locale, key, vars) {
  const line = catalogs[locale][key];
  assert.ok(line, `${locale} carries "${key}"`);
  return line.replace(/\{(\w+)\}/g, (_, name) => String(vars[name]));
}

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    console.error(`not ok - ${name}`);
    throw error;
  }
}

const who = "the character";
const spell = (name, locale) => contentName("spells", name, locale);

// Each case: the engine's own sentence (from cast-rules.ts where it is cheap
// to make), the catalog key it reads as, and the key's values.
const cases = [
  {
    name: "raging",
    english: casterStateProblem({ name: who, conditions: ["raging"], equipment: [] }).error,
    key: "{name} is raging and cannot cast spells or concentrate on them. They can cast once the rage ends.",
    vars: () => ({ name: who }),
  },
  {
    name: "silence, cast by someone",
    english: silenceRefusal(who, "Goblin 1", "Cure Wounds").error,
    key: "{name} stands inside {caster}'s Silence, where no sound is made: {spell} has a verbal component and cannot be cast there. Step out of the silence first, or cast a spell with no verbal component. Nothing was spent.",
    vars: (locale) => ({ name: who, caster: "Goblin 1", spell: spell("Cure Wounds", locale) }),
  },
  {
    name: "silence",
    english: silenceRefusal(who, null, "Cure Wounds").error,
    key: "{name} stands inside Silence, where no sound is made: {spell} has a verbal component and cannot be cast there. Step out of the silence first, or cast a spell with no verbal component. Nothing was spent.",
    vars: (locale) => ({ name: who, spell: spell("Cure Wounds", locale) }),
  },
  {
    name: "a levelled spell, then a bonus action spell",
    english: bonusSpellProblem([LEVELLED_SPELL], { who, name: "Healing Word", time: "bonus", levelled: true })?.error,
    key: "{name} has already cast a levelled spell this turn, so {spell} cannot be cast with the bonus action: beside a bonus action spell the only other spell of the turn is a cantrip.",
    vars: (locale) => ({ name: who, spell: spell("Healing Word", locale) }),
  },
  {
    name: "no slot left",
    english: spentSlotRefusal(who, { slots: {} }, { level: 1, lowest: 1, what: "Cure Wounds", withPact: true }).error,
    key: "{name} has no spell slot of level {level} or higher left for {spell}; spent slots come back on a long rest (a Pact Magic slot on a short one).",
    vars: (locale) => ({ name: who, level: 1, spell: spell("Cure Wounds", locale) }),
  },
  // The hands refusal Jéjé's table showed (cast-rules.ts componentProblem):
  // its words, as the engine composes them, are pinned against the source.
  {
    name: "no free hand for the gestures",
    english: `Cure Wounds needs a free hand for its gestures, and both of ${who}'s hands are full. They must put a weapon away or lower the shield first (unequip it on the sheet).`,
    source: "needs a free hand for its gestures, and both of ${sheet.name}'s hands are full. They must put a weapon away or lower the shield first (unequip it on the sheet).",
    key: "{spell} needs a free hand for its gestures, and both of {name}'s hands are full. They must put a weapon away or lower the shield first (unequip it on the sheet).",
    vars: (locale) => ({ name: who, spell: spell("Cure Wounds", locale) }),
  },
  {
    name: "no free hand for the material, War Caster",
    english: `Bless needs a free hand for its material component (the same hand makes the gestures), and both of ${who}'s hands are full; War Caster frees the gestures, not the material. They must put a weapon away or lower the shield first (unequip it on the sheet).`,
    source: "needs a free hand for its material component${facts.somatic ? \" (the same hand makes the gestures)\" : \"\"}, and both of ${sheet.name}'s hands are full${castsWithHandsFull(sheet) ? \"; War Caster frees the gestures, not the material\" : \"\"}. They must put a weapon away",
    key: "{spell} needs a free hand for its material component (the same hand makes the gestures), and both of {name}'s hands are full; War Caster frees the gestures, not the material. They must put a weapon away or lower the shield first (unequip it on the sheet).",
    vars: (locale) => ({ name: who, spell: spell("Bless", locale) }),
  },
];

const castRules = fs.readFileSync(new URL("../src/lib/dm/cast-rules.ts", import.meta.url), "utf8");

for (const each of cases) {
  test(`${each.name}: the engine's sentence is the one read`, () => {
    assert.ok(each.english, "the engine refuses");
    if (each.source) assert.ok(castRules.includes(each.source), "cast-rules.ts still composes these words");
  });
  test(`${each.name}: English unchanged`, () => {
    assert.equal(castRefusalLine(each.english, tFor("en"), "en"), each.english);
  });
  for (const locale of LOCALES) {
    test(`${each.name}: ${locale}`, () => {
      const line = castRefusalLine(each.english, tFor(locale), locale);
      assert.equal(line, expected(locale, each.key, each.vars(locale)));
      assert.notEqual(line, each.english);
    });
  }
}

test("the French table names the spell from the spells table", () => {
  const line = castRefusalLine(cases[5].english, tFor("fr"), "fr");
  assert.ok(line.startsWith(spell("Cure Wounds", "fr")));
  assert.notEqual(spell("Cure Wounds", "fr"), "Cure Wounds");
});

test("a sentence worded for the model keeps the engine's English", () => {
  const ritual = "A ritual is a named spell with the ritual tag; name the spell being cast.";
  assert.equal(castRefusalLine(ritual, tFor("fr"), "fr"), ritual);
});

// Case 5: a spell's own effect under a card's name.
test("an effect named as its spell reads through the spells table", () => {
  const fr = spell("Shield of Faith", "fr");
  assert.notEqual(fr, "Shield of Faith");
  assert.equal(conditionWord("shield of faith", tFor("fr"), "fr"), fr);
});

test("an effect worded for its spell reads as the spell the card names", () => {
  for (const [word, spellName] of [["blessed", "Bless"], ["hasted", "Haste"]]) {
    const fr = spell(spellName, "fr");
    assert.notEqual(fr, spellName);
    assert.equal(conditionWord(word, tFor("fr"), "fr", spellName), fr, word);
  }
});

test("an SRD condition still reads through the conditions table", () => {
  assert.equal(conditionWord("charmed", tFor("fr"), "fr"), contentName("conditions", "charmed", "fr"));
});

// The dice line under a buff card's name is where the table saw the word:
// the hand deals its spell cards in the reader's language.
const { deriveHand, FRESH_TURN } = await import("../src/lib/battlemap/hand.ts");
const cleric = {
  id: "s1", campaignId: "c1", userId: "u1", libraryCharacterId: null,
  name: who, race: "human", class: "cleric", subclass: "", background: "", alignment: "", gender: "",
  level: 3, xp: 0,
  abilities: { str: 10, dex: 10, con: 14, int: 10, wis: 16, cha: 12 },
  maxHp: 20, currentHp: 20, tempHp: 0, ac: 14, acOverride: false, speed: 30,
  hitDice: { die: "d8", total: 3, spent: 0 }, classes: [], hitDicePools: null,
  proficiencies: { saves: ["wis", "cha"], skills: [], expertise: [], languages: [], tools: [], armor: ["light", "medium", "shields"], weapons: ["simple"] },
  equipment: [], gold: 0, copper: 0, feats: [], features: [],
  spellcasting: { ability: "wis", slots: { 1: { max: 4, used: 0 } }, prepared: ["Bless", "Shield of Faith"], known: [], cantrips: [] },
  conditions: [], conditionMeta: {}, resources: {}, wildShape: null, pets: [], exhaustion: 0,
  deathSaves: null, concentratingOn: null, portrait: null, notes: "", backstory: "",
  isCompanion: false, companionKind: null, personality: "", createdAt: "", updatedAt: "",
};
test("a buff card's dice line names its effect in the reader's words", () => {
  for (const [name, word] of [["Bless", "blessed"], ["Shield of Faith", "shield of faith"]]) {
    const en = deriveHand(cleric, FRESH_TURN, {}, tFor("en"), "en").find((card) => card.name === name);
    assert.ok(en?.dice.startsWith(word), `${name} names "${word}" in English (${en?.dice})`);
    const fr = deriveHand(cleric, FRESH_TURN, {}, tFor("fr"), "fr").find((card) => card.name === name);
    assert.ok(fr?.dice.startsWith(spell(name, "fr")), `${name} reads "${spell(name, "fr")}" (${fr?.dice})`);
    assert.equal(fr.name, name, "the card keeps the engine's name, translated where it is shown");
  }
});

test("the English card keeps the engine's word", () => {
  assert.equal(conditionWord("blessed", tFor("en"), "en"), "blessed");
  assert.equal(conditionWord("shield of faith", tFor("en"), "en"), "shield of faith");
});

// Follow-up review of #1517. Untrained armor worn with a shield: the two
// read joined by the reader's own "and", not a comma.
test("untrained armor and a shield read joined by the reader's and", () => {
  assert.ok(castRules.includes('[armor.armorName, armor.shieldName].filter(Boolean).join(" and ")'), "cast-rules.ts still joins the two with \" and \"");
  const english = `${who} is wearing armor they are not trained in (Plate and Shield) and cannot cast spells in it. They cast again once it is off.`;
  const key = "{name} is wearing armor they are not trained in ({armor}) and cannot cast spells in it. They cast again once it is off.";
  for (const locale of LOCALES) {
    const armor = expected(locale, "{first} and {second}", { first: contentName("items", "Plate", locale), second: contentName("items", "Shield", locale) });
    assert.equal(castRefusalLine(english, tFor(locale), locale), expected(locale, key, { name: who, armor }), locale);
  }
});

// A sheet keeps a buff's word as it was cast (cast-buff.ts), and the party
// panel reads it with no spell at hand: every word a spell row lays reads as
// one of the spells that lay it, wherever the spells table names that spell.
const { SRD_EFFECT_ROWS } = await import("../src/lib/srd/spell-mech-rows.ts");
const { MECH_OVERRIDES } = await import("../src/lib/srd/spell-mech-overrides.ts");
const { damageTypeWord } = await import("../src/lib/dm/damage-logic.ts");
const { CONDITIONS: SRD_CONDITIONS } = await import("../src/lib/bestiary/kit.ts");
const layers = new Map();
for (const [spellKey, mech] of [...Object.entries(SRD_EFFECT_ROWS), ...Object.entries(MECH_OVERRIDES)]) {
  const word = mech?.buff?.condition;
  if (word) layers.set(word, [...new Set([...(layers.get(word) ?? []), spellKey])]);
}
test("a buff word on a sheet reads as its spell with no spell at hand", () => {
  assert.ok(layers.size > 40, `${layers.size} buff words`);
  let read = 0;
  for (const [word, spells] of layers) {
    for (const locale of LOCALES) {
      const prints = spells.map((name) => spell(name, locale)).filter((print, index) => print !== spells[index]);
      if (!prints.length) continue;
      const line = conditionWord(word, tFor(locale), locale);
      // An SRD condition reads through the conditions table, and a keyed
      // engine word through its own catalog line, not as a spell.
      if (SRD_CONDITIONS.includes(word) || (line !== word && !prints.some((print) => line.startsWith(print)))) continue;
      assert.ok(prints.some((print) => line.startsWith(print)), `${locale}: "${word}" should read as ${prints.join(" or ")}, read "${line}"`);
      read += 1;
    }
  }
  assert.ok(read > 100, `${read} words read`);
});

test("a cast variant rides after its spell's name, on the card and on the sheet", () => {
  for (const locale of LOCALES) {
    const fire = spell("Fire Shield", locale);
    if (fire !== "Fire Shield") {
      const line = `${fire} (${damageTypeWord("cold", locale)})`;
      assert.equal(conditionWord("fire shield (cold)", tFor(locale), locale), line, locale);
      assert.equal(conditionWord("fire shield (cold)", tFor(locale), locale, "Fire Shield"), line, `${locale}: the card's own spell keeps the variant`);
    }
    const weapon = spell("Magic Weapon", locale);
    if (weapon !== "Magic Weapon") assert.equal(conditionWord("magic weapon +1", tFor(locale), locale), `${weapon} +1`, locale);
  }
  assert.equal(conditionWord("fire shield (cold)", tFor("en"), "en"), "fire shield (cold)", "English keeps the engine's word");
});

// The reaction prompt is the Hand's too: its chips name the card and say why
// one is shut in the reader's words.
test("the reaction prompt reads a chip's name and its reason in the reader's words", () => {
  const prompt = fs.readFileSync(new URL("../src/app/campaigns/[campaignId]/HandReactPrompt.tsx", import.meta.url), "utf8");
  assert.match(prompt, /cardDisplayName\(card, locale\)/);
  assert.match(prompt, /castRefusalLine\(card\.disabled, t, locale\)/);
  assert.doesNotMatch(prompt, /\{card\.name\}|content=\{card\.disabled \?\?/);
});

console.log(`ok - ${passed} hand cast refusal checks`);
