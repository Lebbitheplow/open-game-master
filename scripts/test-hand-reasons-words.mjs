// Issue 1499, the player's Hand: a shut card, a reaction's prompt, a feature
// door or a foe's card named its reason in English at a table in another
// language. Two ways they are read now, both checked here: the Hand's own
// builders take the reader's `t`, and a sentence the engine composes (the
// model reads it too) is read where it is shown, by castRefusalLine and
// enemyRefusalLine. Every expected line comes from the catalog, never written
// here, and the English screen keeps the engine's own words.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-jsx.mjs", import.meta.url);

const { castRefusalLine } = await import("../src/lib/battlemap/cast-refusal-words.ts");
const { enemyRefusalLine } = await import("../src/lib/battlemap/enemy-refusal-words.ts");
const { addToHand, HAND_SEATS } = await import("../src/lib/battlemap/hand-layout.ts");
const { costGate, failedSaveGate } = await import("../src/lib/battlemap/hand-core.ts");
const { deriveHand, FRESH_TURN } = await import("../src/lib/battlemap/hand.ts");
const { spellTargetWords } = await import("../src/lib/battlemap/spell-glyph-logic.ts");
const { mrCardGate } = await import("../src/lib/battlemap/mt-mr-hand.ts");
const { previewRows } = await import("../src/lib/battlemap/hand-play.ts");
const { ringBarrier } = await import("../src/lib/srd/spell-storing.ts");
const { castFirstReason } = await import("../src/lib/dm/ar-ws-tempest-logic.ts");
const { canEnemyAct } = await import("../src/lib/dm/can-act.ts");
const { abilityRefusal } = await import("../src/lib/dm/monster-abilities.ts");
const { spendLegendaryAction } = await import("../src/lib/dm/legendary-logic.ts");
const { spentOnSentence } = await import("../src/lib/dm/enemy-turn-logic.ts");
const { ACTION_TRIGGER_WHAT } = await import("../src/lib/srd/feature-actions.ts");
const { FEAT_BONUS_ATTACK_RULES } = await import("../src/lib/srd/feat-combat.ts");
const { entryRerollNotes } = await import("../src/lib/dice.ts");
const { secretAudience } = await import("../src/lib/dice/secret-audience.ts");
const { DICE_HAND_HINTS, DICE_HAND_SHORT, DICE_HAND_WORDS, ROLL_GROUP_HINTS, ROLL_GROUP_WORDS } = await import("../src/lib/dice/dice-choice-words.ts");
const { guessDrawNote } = await import("../src/lib/battlemap/hand-gear.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { deriveMonsterHand } = await import("../src/lib/battlemap/monster-hand.ts");
const { ringSpellCards } = await import("../src/lib/battlemap/hand-ring.ts");
const { combatRiders } = await import("../src/lib/srd/feature-effects.ts");
const { conditionWord } = await import("../src/lib/battlemap/hand-display.ts");
const { translate, translatePlural } = await import("../src/lib/i18n/translate.ts");

const LOCALES = ["fr", "es", "de", "zh", "tr", "ru"];
const catalogs = {};
for (const code of LOCALES) {
  catalogs[code] = JSON.parse(fs.readFileSync(new URL(`../src/lib/i18n/${code}.json`, import.meta.url), "utf8"));
  await import(`../src/lib/i18n/${code}-catalog.ts`);
}
const tFor = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });

function expected(locale, key, vars = {}) {
  const line = catalogs[locale].messages[key];
  assert.ok(line, `${locale} carries "${key}"`);
  return line.replace(/\{(\w+)\}/g, (_, name) => String(vars[name]));
}

// A whole fighter's sheet, and the same one wearing a ring that holds a spell.
const hero = { id: "s1", name: "Mira", equipment: [], conditions: [], feats: [], attacks: [], saves: [], skills: [], spells: [], acOverride: true, ac: 12, initiative: 0, speed: 30, race: "", subclass: "", classes: [{ id: "fighter", class: "fighter", name: "fighter", level: 5, subclass: "" }], features: [], maxHp: 40, currentHp: 40, proficiencies: { saves: [], skills: [], weapons: [], armor: [], tools: [] }, class: "fighter", level: 5, abilities: { str: 16, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, resources: {}, spellcasting: null };
const ringHolder = { ...hero, equipment: [{ name: "Ring of Spell Storing", qty: 1, equipped: true, attuned: true, storedSpells: [{ spell: "Hold Person", level: 2, saveDc: 15, attackBonus: 7, abilityMod: 4, by: "Mage" }] }] };

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

// What the engine says, read by `reader`: the catalog's line in every
// language, the engine's own in English.
function readsAs(reader, english, key, vars) {
  assert.equal(reader(english, tFor("en"), "en"), english);
  for (const locale of LOCALES) assert.equal(reader(english, tFor(locale), locale), expected(locale, key, vars));
}

const sheet = { id: "s1", name: "Mira", equipment: [], conditions: [], feats: [], attacks: [] };

test("the engine's own reasons on a card read in the player's language", () => {
  const ring = { name: "Band of Echoes", attuned: false, equipped: true, qty: 1 };
  readsAs(castRefusalLine, ringBarrier(sheet, ring), "{item} works only for someone attuned to it, and {name} is not; attuning takes a short rest with the item. Nothing was spent.", { item: ring.name, name: "Mira" });
  readsAs(castRefusalLine, castFirstReason("Tempest Step", "Mira"), "{feature} follows a spell of 1st level or higher, and {name} has cast none this turn: cast the spell first.", { feature: "Tempest Step", name: "Mira" });
  readsAs(castRefusalLine, "Mira stands in bright light at (3,4); One with Shadows works only in dim light or darkness.", "{name} stands in bright light at ({x},{y}); {feature} works only in dim light or darkness.", { name: "Mira", x: 3, y: 4, feature: "One with Shadows" });
  readsAs(castRefusalLine, "Mira has 1/4 Embers left, and Flare spends 2.", "{name} has {left}/{max} {pool} left, and {action} spends {need}.", { name: "Mira", left: 1, max: 4, pool: "Embers", action: "Flare", need: 2 });
  readsAs(castRefusalLine, "Flare spends Embers, and Mira has none.", "{action} spends {pool}, and {name} has none.", { action: "Flare", pool: "Embers", name: "Mira" });
});

test("a foe's shut card reads in the GM's language", () => {
  const enemy = { id: "e1", displayName: "Gnarl", status: "alive", conditions: [] };
  const fight = { status: "active", orderReady: false, round: 2, order: [], turnIndex: 0, enemies: [enemy] };
  readsAs(enemyRefusalLine, canEnemyAct({ enemy: { ...enemy, status: "dead" }, encounter: null, kind: "action" }).error, "{name} is out of the fight and cannot act.", { name: "Gnarl" });
  const waiting = canEnemyAct({ enemy, encounter: fight, kind: "action" });
  assert.equal(waiting.ok, false);
  readsAs(enemyRefusalLine, waiting.error, "Initiative is still being rolled, so {name} cannot act yet. Roll initiative for every character first.", { name: "Gnarl" });
  const stunned = canEnemyAct({ enemy: { ...enemy, conditions: ["stunned"] }, encounter: null, kind: "action" }).error;
  for (const locale of LOCALES) {
    const condition = conditionWord("stunned", tFor(locale), locale);
    assert.equal(enemyRefusalLine(stunned, tFor(locale), locale), expected(locale, "{name} is {condition} and cannot act until the condition ends.", { name: "Gnarl", condition }));
  }
  const breath = { name: "Cinder Breath", recharge: 5 };
  const key = abilityRefusal("Gnarl", breath, { spent: ["cinder breath", "Cinder Breath"] });
  assert.ok(key);
  readsAs(enemyRefusalLine, key.error, "{name}'s {ability} has not recharged: it comes back on a {value} or higher on the d6 rolled at the start of its turn. Pick another action.", { name: "Gnarl", ability: "Cinder Breath", value: 5 });
  for (const spent of ["dash", "disengage", "dodge", "escape", "wake"]) {
    const english = spentOnSentence("Gnarl", spent);
    readsAs(enemyRefusalLine, english, english.replace("Gnarl", "{name}"), { name: "Gnarl" });
  }
  const dear = spendLegendaryAction({ actions: 1 }, { actions: [{ name: "Wing Attack", cost: 2 }] }, "Wing Attack");
  readsAs(enemyRefusalLine, dear.error, "{action} costs {cost}, and the legendary actions left this round are {left}. Pick a cheaper one, or wait for the next round.", { action: "Wing Attack", cost: 2, left: 1 });
});

test("the foe's cards carry the reason in the GM's language on their face, not only once pressed", () => {
  const refusal = spentOnSentence("Gnarl", "dash");
  const attack = { name: "Claw", kind: "melee", toHit: 4, damage: "1d6+2", damageType: "slashing", range: "5 ft", type: "slashing", swings: [] };
  const foe = { id: "e1", name: "Gnarl", status: "alive", actions: { attacks: [attack], abilities: [], manual: [], swings: [], acted: true, refusal, movement: { speedFeet: 30, leftFeet: 60, disengaged: false } } };
  for (const locale of LOCALES) {
    const cards = deriveMonsterHand(tFor(locale), foe, { enemyActions: true });
    const shut = cards.filter((card) => card.disabled);
    assert.equal(shut.length, 3, "the attack, Dash and Dodge are shut");
    for (const card of shut) assert.equal(card.disabled, expected(locale, refusal.replace("Gnarl", "{name}"), { name: "Gnarl" }));
  }
  assert.equal(deriveMonsterHand(tFor("en"), foe)[0].disabled, refusal);
});

test("the Hand's own reasons take the reader's language", () => {
  for (const locale of LOCALES) {
    const t = tFor(locale);
    assert.equal(failedSaveGate("Indomitable", { failedSave: false }, t).reason, expected(locale, "{name} rerolls a saving throw you have just failed, and there is none on record.", { name: "Indomitable" }));
    assert.equal(mrCardGate(sheet, FRESH_TURN, { name: "Steps of Night", needs: "shadows" }, { bright: true }, t).reason, expected(locale, "{feature} works only in dim light or darkness, and {name} stands in bright light.", { feature: "Steps of Night", name: "Mira" }));
    assert.equal(addToHand({ fan: [] }, { id: "basic:end-turn", name: "End turn" }, t).error, expected(locale, "End turn always keeps the last seat of your hand."));
    const full = { fan: Array.from({ length: HAND_SEATS }, (_, seat) => `card-${seat}`) };
    assert.equal(addToHand(full, { id: "spell:x", name: "Emberlash" }, t).error, expected(locale, "Your hand is full: all {count} seats are taken (End turn keeps the ninth). Move a card to More first, then add {card}.", { count: HAND_SEATS, card: "Emberlash" }));
    assert.equal(spellTargetWords({ target: "enemy" }, t), expected(locale, "1 creature"));
    assert.equal(spellTargetWords({ target: "enemy", shares: { count: 3, unit: "dart" } }, t), translatePlural(locale, "{count} dart", "{count} darts", { count: 3 }));
    // Flurry of Blows lands two strikes, never two beams, in every language.
    const strikes = spellTargetWords({ target: "enemy", shares: { count: 2, unit: "strike" } }, t);
    assert.equal(strikes, translatePlural(locale, "{count} strike", "{count} strikes", { count: 2 }));
    if (locale !== "en") assert.notEqual(strikes, "2 strikes", locale);
  }
});

test("a cost names what it pays for in the reader's words, and the engine still reads its English name", () => {
  // Haste's extra action pays for a Dash by its English name, so `what` stays
  // the engine's while the sentence shows `shown`.
  const spent = { ...FRESH_TURN, myTurn: true, actionUsed: true };
  const english = costGate("action", spent, sheet, "using an item");
  for (const locale of LOCALES) {
    const read = costGate("action", spent, sheet, "using an item", tFor(locale), translate(locale, "using an item"));
    assert.ok(read.reason.includes(translate(locale, "using an item")), read.reason);
  }
  assert.ok(english, "the spent action shuts the card");
});

test("a hasted hero's Dash, Disengage and Hide stay open in every language once the action is spent", () => {
  // SRD 5.1, Haste: the extra action takes the Attack (one weapon attack only),
  // Dash, Disengage, Hide, or Use an Object action.
  const spent = { ...FRESH_TURN, myTurn: true, actionUsed: true };
  const card = (turn, id, locale) => deriveHand(hero, turn, {}, tFor(locale), locale).find((entry) => entry.id === `basic:${id}`);
  for (const locale of ["en", ...LOCALES]) {
    for (const id of ["dash", "disengage", "hide"]) {
      assert.equal(card({ ...spent, extraActions: 1 }, id, locale).disabled, null, `${locale} ${id}`);
      assert.ok(card(spent, id, locale).disabled, `${locale} ${id} is shut with no Haste`);
    }
    const dodge = card({ ...spent, extraActions: 1 }, "dodge", locale).disabled;
    assert.ok(dodge.includes(translate(locale, "Dodge")), `${locale}: Haste does not pay for a Dodge, and the reason names it as the reader does: ${dodge}`);
  }
});

test("a thief's shut Fast Hands keeps the engine's name in English and the reader's in every other language", () => {
  const thief = { ...hero, class: "rogue", subclass: "Thief", classes: [{ id: "rogue", class: "rogue", name: "rogue", level: 5, subclass: "Thief" }] };
  const shut = (locale) => deriveHand(thief, { ...FRESH_TURN, bonusUsed: true }, {}, tFor(locale), locale).find((card) => card.intent.action === "use-object" && card.intent.bonus);
  assert.equal(shut("en").disabled, "Mira has already used their bonus action this turn; Fast Hands (Use an Object) needs one.");
  for (const locale of LOCALES) {
    const card = shut(locale);
    assert.ok(card.disabled.includes(card.name) && !card.disabled.includes("Fast Hands"), `${locale}: ${card.disabled}`);
  }
});

test("a packed weapon's note names what it puts away as the reader does", () => {
  const archer = { ...hero, equipment: [{ name: "Shortsword", qty: 1, equipped: true, heldGuess: true }, { name: "Longbow", qty: 1, equipped: false, heldGuess: true }] };
  for (const locale of LOCALES) {
    const items = contentName("items", "Shortsword", locale);
    if (locale === "fr") assert.notEqual(items, "Shortsword");
    assert.equal(guessDrawNote(archer, "Longbow", tFor(locale)), expected(locale, "Packed away: playing it puts away {items} and takes it up, free this once, as nobody has said which weapon is out.", { items }));
  }
});

test("a spell cast from a ring is a card in the reader's language", () => {
  const spells = { "hold person": { level: 2, school: "", castingTime: "1 action", range: "60 feet", desc: "", higherLevel: "", concentration: true } };
  for (const locale of LOCALES) {
    const [card] = ringSpellCards(ringHolder, { ...FRESH_TURN, myTurn: true }, combatRiders(ringHolder), { spells }, tFor(locale), locale);
    assert.equal(card.fromItem.note, expected(locale, "Holds {count}", { count: 1 }));
    assert.equal(card.targetWords, expected(locale, "1 creature"));
  }
});

test("the closed sets a card reads by key are in every catalog", () => {
  const keys = [
    ...Object.values(ACTION_TRIGGER_WHAT),
    ...Object.values(FEAT_BONUS_ATTACK_RULES),
    ...[DICE_HAND_HINTS, DICE_HAND_SHORT, DICE_HAND_WORDS, ROLL_GROUP_HINTS, ROLL_GROUP_WORDS].flatMap((set) => Object.values(set)),
  ];
  for (const locale of LOCALES) for (const key of keys) assert.ok(catalogs[locale].messages[key], `${locale} carries "${key}"`);
});

test("a card's bubble names the damage's kind, not the verb to type", () => {
  for (const locale of LOCALES) {
    const line = catalogs[locale].contexts.Type?.["table.hand.preview.type"];
    assert.ok(line, `${locale} carries "Type" for a card's bubble`);
    const rows = previewRows({ damageType: "fire" }, null, undefined, undefined, tFor(locale), locale);
    assert.ok(rows.some((row) => row.key === line), `${locale}: ${rows.map((row) => row.key).join(", ")}`);
  }
});

test("the dice a player enters and who sees a secret roll", () => {
  assert.deepEqual(entryRerollNotes("1d8r2"), ["A d8 that shows 2 or less: roll it again, once, and enter the new number."]);
  for (const locale of LOCALES) {
    assert.deepEqual(entryRerollNotes("1d8r2", tFor(locale)), [expected(locale, "A d{sides} that shows {value} or less: roll it again, once, and enter the new number.", { sides: 8, value: 2 })]);
    assert.equal(secretAudience({ dmSeat: true, steersStory: false, aiTable: false }, tFor(locale)), expected(locale, "Only you see it. The table is not told a die was rolled."));
  }
});

test("every reason a subclass card gives is a line of the catalog, none put together in English", () => {
  const source = fs.readFileSync(new URL("../src/lib/battlemap/hand-subclass.ts", import.meta.url), "utf8");
  assert.deepEqual(source.match(/reason: [`"][^\n]*/g) ?? [], []);
});

console.log(`${passed} tests passed`);
