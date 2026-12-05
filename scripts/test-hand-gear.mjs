// Issue #424: gear in a fight, as the Hand deals it and the rules charge it.
//
// SRD 5.1, Actions in Combat: one object interaction a turn is free (draw or
// stow a weapon, pick something up, hand it over); a second takes the Use an
// Object action. Dropping something costs nothing. A shield takes an action
// to don or doff. Dual Wielder draws or stows two one-handed weapons where
// one would go. The cards here are judged by the same spend functions the
// tools call (src/lib/dm/gear-hands.ts), so a card never promises a cost the
// engine would not charge.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { deriveHand, FRESH_TURN } = await import("../src/lib/battlemap/hand.ts");
const { composeSentence, intentBody, afterCommit } = await import("../src/lib/battlemap/hand-play.ts");
const { spendInteraction, drawRow, holdIfFree } = await import("../src/lib/dm/gear-hands.ts");
const { describeBudget } = await import("../src/lib/dm/action-budget.ts");
const { intentTools, describeIntent, messageIntentSchema } = await import("../src/lib/dm/intent-logic.ts");
const { autoGroups } = await import("../src/lib/dm/tool-profiles.ts");
const { handedOverRow, addRowMath } = await import("../src/lib/dm/mutation-math.ts");
const { resolveAttackWeapon } = await import("../src/lib/dm/attack-logic.ts");
const { defaultHeld, keepHeldGuess, wearGained } = await import("../src/lib/dm/held-default.ts");
const { guessedRehand, handsFullError, handsFullForPlayer, handSwaps } = await import("../src/lib/dm/gear-hands.ts");
const { handsFullOf, handsFullWords } = await import("../src/components/sheet/sheet-state.ts");
const { installCatalog, translate } = await import("../src/lib/i18n/translate.ts");
const { cardFullText } = await import("../src/lib/battlemap/hand-full-text-logic.ts");

let passed = 0;
function test(name, fn) {
  try {
    fn();
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
  passed += 1;
}

function sheet(overrides = {}) {
  return {
    id: "s1", campaignId: "c1", userId: "u1", libraryCharacterId: null,
    name: "Kael", race: "human", class: "fighter", subclass: "", background: "", alignment: "", gender: "",
    level: 4, xp: 0,
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 10 },
    maxHp: 36, currentHp: 36, tempHp: 0, ac: 16, acOverride: false, speed: 30,
    hitDice: { die: "d10", total: 4, spent: 0 }, classes: [], hitDicePools: null,
    proficiencies: { saves: ["str", "con"], skills: ["athletics"], expertise: [], languages: [], tools: [], armor: ["light", "medium", "heavy", "shields"], weapons: ["simple", "martial"] },
    equipment: [], gold: 0, copper: 0, feats: [], features: [], spellcasting: null,
    conditions: [], conditionMeta: {}, resources: {}, wildShape: null, pets: [], exhaustion: 0,
    deathSaves: null, concentratingOn: null, portrait: null, notes: "", backstory: "",
    isCompanion: false, companionKind: null, personality: "", createdAt: "", updatedAt: "",
    ...overrides,
  };
}
const byId = (cards, id) => cards.find((card) => card.id === id);
const budget = (overrides = {}) => ({
  ownerId: "s1", round: 1, actionUsed: false, bonusUsed: false, reactionUsed: false,
  attacksMade: 0, attacksAllowed: 1, oncePerTurn: [], dashed: false, disengaged: false, ...overrides,
});

// A fighter who says what they hold: a longsword in hand and a shield on
// the arm, a dagger and a greatsword stowed, a potion in the pack.
const ARMED = [
  { name: "Chain Mail", qty: 1, equipped: true },
  { name: "Shield", qty: 1, equipped: true },
  { name: "Longsword", qty: 1, equipped: true },
  { name: "Dagger", qty: 2, equipped: false },
  { name: "Greatsword", qty: 1, equipped: false },
  { name: "Potion of Healing", qty: 2 },
];

// ---- the interaction ----

test("the first object interaction a turn is free; a second takes the Use an Object action; with the action gone it waits", () => {
  const first = spendInteraction(budget(), { what: "drawing a dagger", who: "Kael" });
  assert.equal(first.ok, true);
  assert.equal(first.budget.actionUsed, false);
  assert.deepEqual(first.budget.interaction, { what: "drawing a dagger", weapons: 0 });
  const second = spendInteraction(first.budget, { what: "picking up a torch", who: "Kael" });
  assert.equal(second.ok, true);
  assert.equal(second.budget.actionUsed, true);
  const third = spendInteraction(second.budget, { what: "stowing a dagger", who: "Kael" });
  assert.equal(third.ok, false);
  assert.match(third.error, /Use an Object action, which Kael has already spent/);
});

test("Dual Wielder draws a second one-handed weapon with the same interaction; a third is the action", () => {
  const first = spendInteraction(budget(), { what: "drawing a rapier", who: "Kael", oneHandedWeapon: true, dualWielder: true });
  const second = spendInteraction(first.budget, { what: "drawing a dagger", who: "Kael", oneHandedWeapon: true, dualWielder: true });
  assert.equal(second.ok, true);
  assert.equal(second.budget.actionUsed, false);
  assert.match(second.note, /Dual Wielder/);
  const third = spendInteraction(second.budget, { what: "drawing a handaxe", who: "Kael", oneHandedWeapon: true, dualWielder: true });
  assert.equal(third.budget.actionUsed, true);
});

test("a thief's Fast Hands pays the second interaction with the bonus action once the action is gone", () => {
  const used = budget({ interaction: { what: "drawing a dagger", weapons: 1 }, actionUsed: true });
  const fast = spendInteraction(used, { what: "picking up a key", who: "Vex", fastHands: true });
  assert.equal(fast.ok, true);
  assert.equal(fast.budget.bonusUsed, true);
});

test("an attack cannot draw a second weapon: the Attack action is not also Use an Object", () => {
  const used = budget({ interaction: { what: "drawing a dagger", weapons: 1 } });
  const refused = spendInteraction(used, { what: "drawing Greatsword", who: "Kael", withAction: false });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /an attack cannot draw it as well/);
});

test("the GAME STATE budget line says the interaction is still free, and stops saying so once it is spent", () => {
  assert.match(describeBudget(budget()), /free object interaction/);
  assert.doesNotMatch(describeBudget(budget({ interaction: { what: "x", weapons: 0 } })), /free object interaction/);
});

// ---- the hands ----

test("a draw needs a free hand: with a sword and a shield in hand nothing more is drawn, and putting one away is never folded into it", () => {
  const great = ARMED.find((item) => item.name === "Greatsword");
  const refused = drawRow(ARMED, great, null);
  assert.deepEqual(refused.full, ["Shield", "Longsword"]);
  assert.deepEqual(refused.equipment, ARMED);
  // With the longsword dropped (free), the dagger fits beside the shield.
  const freed = ARMED.filter((item) => item.name !== "Longsword");
  const dagger = freed.find((item) => item.name === "Dagger");
  const drawn = drawRow(freed, dagger, null);
  assert.deepEqual(drawn.full, []);
  assert.equal(drawn.equipment.find((item) => item.name === "Dagger").equipped, true);
  // A greatsword takes both hands: not with the shield on.
  assert.deepEqual(drawRow(freed, freed.find((item) => item.name === "Greatsword"), null).full, ["Shield"]);
});

test("a weapon picked up or handed over is held when a hand is free, and goes to the pack when both are full", () => {
  const oneFree = [{ name: "Chain Mail", qty: 1, equipped: true }, { name: "Longsword", qty: 1, equipped: true }, { name: "Mace", qty: 1 }];
  const held = holdIfFree(oneFree, "Mace");
  assert.equal(held.held, true);
  assert.equal(held.equipment.find((item) => item.name === "Mace").equipped, true);
  const full = holdIfFree(ARMED.concat([{ name: "Mace", qty: 1 }]), "Mace");
  assert.equal(full.held, false);
});

test("an item handed over keeps what it is (a scroll's spell, a wand's charges, its tags) and drops what was the giver's (worn, attuned)", () => {
  const scroll = { name: "Spell Scroll", qty: 2, srdName: "Spell Scroll (1st Level)", spell: "Cure Wounds", tags: ["scroll"], equipped: true, attuned: true };
  const given = handedOverRow(scroll, 1);
  assert.equal(given.qty, 1);
  assert.equal(given.spell, "Cure Wounds");
  assert.equal(given.srdName, "Spell Scroll (1st Level)");
  assert.deepEqual(given.tags, ["scroll"]);
  assert.equal(given.equipped, undefined);
  assert.equal(given.attuned, undefined);
  const wand = { name: "Wand of Magic Missiles", qty: 1, charges: { max: 7, used: 2 } };
  assert.deepEqual(handedOverRow(wand, 1).charges, { max: 7, used: 2 });
  // Two scrolls of different spells stay two rows.
  const merged = addRowMath([{ name: "Spell Scroll", qty: 1, spell: "Shield" }], given);
  assert.equal(merged.length, 2);
});

test("an attack that names no weapon swings what is in hand before a better blade still sheathed", () => {
  const gear = [
    { name: "Leather Armor", qty: 1, equipped: true },
    { name: "Dagger", qty: 1, equipped: true },
    { name: "Greataxe", qty: 1, equipped: false },
  ];
  assert.equal(resolveAttackWeapon(gear, ["simple", "martial"], undefined).displayName, "Dagger");
  // A sheet that never said what it holds still takes the best it carries.
  const loose = gear.map((item) => ({ name: item.name, qty: item.qty }));
  assert.equal(resolveAttackWeapon(loose, ["simple", "martial"], undefined).displayName, "Greataxe");
});

// ---- the cards ----

test("with both hands full the Draw card waits and says how to free one; the stowed weapon's attack card says the same", () => {
  const cards = deriveHand(sheet({ equipment: ARMED }), FRESH_TURN);
  assert.match(byId(cards, "gear:draw").disabled ?? "", /hands are full \(Shield and Longsword\).*Dropping one is free/);
  assert.match(byId(cards, "attack:dagger").disabled ?? "", /hands are full/);
  assert.equal(byId(cards, "attack:longsword").disabled, null);
});

// The same fighter with the shield slung: one hand free.
const ONE_FREE = ARMED.map((item) => (item.name === "Shield" ? { ...item, equipped: false } : item));

test("the Hand deals the gear cards an armed fighter can use: the shield (an action), draw and stow (the free interaction), drop (free)", () => {
  const cards = deriveHand(sheet({ equipment: ONE_FREE }), FRESH_TURN);
  const shield = byId(cards, "gear:don-shield");
  assert.equal(shield.cost, "action");
  assert.equal(shield.name, "Strap on Shield");
  const draw = byId(cards, "gear:draw");
  assert.equal(draw.cost, "free");
  assert.equal(draw.resource, "Interaction");
  assert.equal(draw.disabled, null);
  // The greatsword wants both hands, and one holds the longsword.
  assert.deepEqual(draw.choice.options.map((option) => option.value), ["Dagger"]);
  const stow = byId(cards, "gear:stow");
  assert.deepEqual(stow.choice.options.map((option) => option.value), ["Longsword"]);
  const drop = byId(cards, "gear:drop");
  assert.equal(drop.cost, "free");
  assert.equal(drop.disabled, null);
  const potion = byId(cards, "gear:potion");
  assert.equal(potion.cost, "action");
  assert.equal(potion.target, "ally");
});

test("a sheet that never said what it holds holds everything, so there is nothing to draw", () => {
  const cards = deriveHand(sheet({ equipment: [{ name: "Longsword", qty: 1 }, { name: "Dagger", qty: 1 }] }), FRESH_TURN);
  assert.equal(byId(cards, "gear:draw"), undefined);
  assert.ok(byId(cards, "gear:stow"));
});

test("once the interaction is spent, drawing costs the Use an Object action, and with the action gone too the card waits", () => {
  const spent = { ...FRESH_TURN, interactionUsed: true };
  const draw = byId(deriveHand(sheet({ equipment: ONE_FREE }), spent), "gear:draw");
  assert.equal(draw.cost, "action");
  assert.equal(draw.disabled, null);
  assert.match(draw.rules, /Use an Object action/);
  const none = byId(deriveHand(sheet({ equipment: ONE_FREE }), { ...spent, actionUsed: true }), "gear:draw");
  assert.ok(none.disabled);
  assert.equal(none.spent, true);
  // Dropping stays free.
  assert.equal(byId(deriveHand(sheet({ equipment: ARMED }), { ...spent, actionUsed: true }), "gear:drop").disabled, null);
});

test("a stowed weapon's attack card waits once the interaction is spent; the one in hand still swings", () => {
  const spent = { ...FRESH_TURN, interactionUsed: true };
  const cards = deriveHand(sheet({ equipment: ONE_FREE }), spent);
  assert.match(byId(cards, "attack:dagger").disabled ?? "", /an attack cannot draw it as well/);
  assert.equal(byId(cards, "attack:longsword").disabled, null);
  // With the interaction free, the attack draws it (pc-attack-plan.ts).
  assert.equal(byId(deriveHand(sheet({ equipment: ONE_FREE }), FRESH_TURN), "attack:dagger").disabled, null);
});

test("Pick up appears for what lies within 5 ft, Hand to an ally only with an ally, Stabilize for a dying ally, Dismount when mounted", () => {
  const gear = {
    drops: [{ id: "d1", name: "Handaxe", reach: true }, { id: "d2", name: "Torch", reach: false }],
    allies: 1,
    dying: [{ id: "s2", name: "Mira" }],
    mount: "Warhorse",
  };
  const cards = deriveHand(sheet({ equipment: ARMED }), FRESH_TURN, { gear });
  assert.deepEqual(byId(cards, "gear:pick-up").choice.options, [{ value: "d1", label: "Handaxe" }]);
  assert.equal(byId(cards, "gear:hand").target, "ally");
  assert.equal(byId(cards, "basic:stabilize").cost, "action");
  assert.equal(byId(cards, "basic:dismount").cost, "free");
  const alone = deriveHand(sheet({ equipment: ARMED }), FRESH_TURN, { gear: { allies: 0 } });
  for (const id of ["gear:pick-up", "gear:hand", "basic:stabilize", "basic:dismount"]) {
    assert.equal(byId(alone, id), undefined, id);
  }
});

test("each card says its move in a plain sentence and sends the item with it", () => {
  const hero = sheet({ equipment: ARMED });
  const freeHand = deriveHand(sheet({ equipment: ONE_FREE }), FRESH_TURN);
  const gear = { drops: [{ id: "d1", name: "Handaxe", reach: true }], allies: 1, dying: [{ id: "s2", name: "Mira" }], mount: "Warhorse" };
  const cards = deriveHand(hero, FRESH_TURN, { gear });
  const mira = { id: "s2", name: "Mira", kind: "ally" };
  const me = { id: "s1", name: "Kael", kind: "self" };
  assert.equal(composeSentence(byId(freeHand, "gear:draw"), null, [], { choice: "Dagger" }), "I draw my Dagger.");
  assert.equal(composeSentence(byId(cards, "gear:stow"), null), "I stow my Longsword.");
  assert.equal(composeSentence(byId(cards, "gear:drop"), null), "I drop my Longsword.");
  assert.equal(composeSentence(byId(cards, "gear:doff-shield"), null), "I take off my Shield.");
  assert.equal(composeSentence(byId(cards, "gear:pick-up"), null), "I pick up the Handaxe.");
  assert.equal(composeSentence(byId(cards, "gear:hand"), mira, [], { choice: "Dagger" }), "I hand my Dagger to Mira.");
  assert.equal(composeSentence(byId(cards, "gear:potion"), me), "I drink my Potion of Healing.");
  assert.equal(composeSentence(byId(cards, "gear:potion"), mira), "I give Mira my Potion of Healing to drink.");
  assert.equal(composeSentence(byId(cards, "basic:stabilize"), mira), "I try to stabilize Mira.");
  assert.equal(composeSentence(byId(cards, "basic:dismount"), null), "I dismount.");
  const body = intentBody(byId(cards, "gear:pick-up"), null);
  assert.equal(body.card, "gear");
  assert.equal(body.action, "pick_up");
  assert.equal(body.item, "d1");
});

test("the server reads a gear card: it parses and names handle_item (use_item for a potion)", () => {
  const sent = { card: "gear", action: "equip", item: "Greatsword" };
  const parsed = messageIntentSchema.parse(sent);
  assert.equal(parsed.item, "Greatsword");
  assert.deepEqual(intentTools(parsed), ["handle_item"]);
  assert.deepEqual(intentTools(messageIntentSchema.parse({ card: "gear", action: "use", item: "Potion of Healing" })), ["use_item"]);
  assert.deepEqual(intentTools(messageIntentSchema.parse({ card: "basic", action: "stabilize", targetId: "s2" })), ["stabilize"]);
  assert.deepEqual(intentTools(messageIntentSchema.parse({ card: "basic", action: "dismount" })), ["dismount"]);
  const handed = messageIntentSchema.parse({ card: "gear", action: "hand", item: "Dagger", targetId: "s2", targetName: "Mira", targetKind: "ally" });
  assert.match(describeIntent(handed, "s1"), /toCharacterId=s2/);
});

test("playing a draw marks the interaction spent; playing a drop or the shield does not", () => {
  const hero = sheet({ equipment: ONE_FREE });
  const cards = deriveHand(hero, FRESH_TURN);
  assert.equal(afterCommit(FRESH_TURN, byId(cards, "gear:draw")).interactionUsed, true);
  assert.equal(afterCommit(FRESH_TURN, byId(cards, "gear:drop")).interactionUsed, undefined);
  const shield = afterCommit(FRESH_TURN, byId(cards, "gear:don-shield"));
  assert.equal(shield.interactionUsed, undefined);
  assert.equal(shield.actionUsed, true);
});

test("a played gear sentence opens the gear tools for a compact call", () => {
  for (const text of ["I draw my Greatsword.", "I take off my Shield.", "I drop my Longsword.", "I pick up the Handaxe.", "I hand my Dagger to Mira."]) {
    assert.ok(autoGroups({ inEncounter: true, englishPlayerText: text }).has("gear"), text);
  }
});

// ---- which weapon is out (held-default.ts) ----
// A player could not tell which weapon was drawn, and the storyteller chose
// for them; every sheet now says, and every weapon card shows it.

test("a weapon card says whether it is in hand or packed, and a packed one says the attack draws it", () => {
  const cards = deriveHand(sheet({ equipment: ARMED }), FRESH_TURN);
  assert.equal(byId(cards, "attack:longsword").wield, "in-hand");
  assert.equal(byId(cards, "attack:dagger").wield, "stowed");
  assert.match(byId(cards, "attack:dagger").description, /Packed away: the attack draws it with your free object interaction/);
  assert.doesNotMatch(byId(cards, "attack:longsword").description ?? "", /Packed away/);
  // A sheet that has not said marks nothing.
  const unsaid = deriveHand(sheet({ equipment: [{ name: "Longsword", qty: 1 }, { name: "Dagger", qty: 1 }] }), FRESH_TURN);
  assert.equal(byId(unsaid, "attack:longsword").wield, undefined);
  assert.equal(byId(unsaid, "attack:dagger").wield, undefined);
});

// The Hand's "Full text" (#926) writes a card's description less its rules
// line. A weapon's notes are one run of sentences whose start is that line,
// so a packed versatile sword its owner is not trained with wrote it twice.
test("a packed weapon's full text tells what its rules line does not, once", () => {
  const base = sheet();
  const untrained = { ...base.proficiencies, weapons: ["simple"] };
  const cards = deriveHand(sheet({ proficiencies: untrained, equipment: [{ name: "Chain Mail", qty: 1, equipped: true }, { name: "Longsword", qty: 1, equipped: false }] }), FRESH_TURN);
  const sword = byId(cards, "attack:longsword");
  assert.equal(sword.wield, "stowed");
  assert.match(sword.rules, /^Packed away/);
  const full = cardFullText(sword);
  assert.ok(full.length > 0, "there is more to read");
  assert.ok(!full.includes(sword.rules), `the rules line is not written again: ${full}`);
  assert.match(full, /Versatile/);
  // A card whose description is its rules line has nothing more to open.
  assert.equal(cardFullText({ rules: "One line.", description: "One line." }), "");
  // A spell's notes: the paragraph that repeats the line goes, the rest stays.
  assert.equal(cardFullText({ rules: "Three darts.", description: "You create three darts.\n\nThree darts.\n\nAt higher levels: one more." }), "You create three darts.\n\nAt higher levels: one more.");
});

const NO_ARMOR = { armorName: null, shieldName: null };
const held = (rows) => rows.filter((row) => row.equipped).map((row) => row.name);

test("the default holds the first weapon the character is trained with, packs the rest, and leaves a sheet that already said alone", () => {
  const wizard = defaultHeld([{ name: "Sling", qty: 1 }, { name: "Quarterstaff", qty: 1 }, { name: "Spellbook", qty: 1 }], NO_ARMOR, ["daggers", "darts", "slings", "quarterstaffs", "light crossbows"]);
  assert.deepEqual(held(wizard), ["Sling"]);
  assert.ok(wizard.every((row) => row.equipped !== undefined), "every row says");
  const untrained = defaultHeld([{ name: "Greataxe", qty: 1 }, { name: "Quarterstaff", qty: 1 }], NO_ARMOR, ["simple"]);
  assert.deepEqual(held(untrained), ["Quarterstaff"]);
  assert.equal(defaultHeld(ARMED, NO_ARMOR, ["martial"]), null);
  assert.equal(defaultHeld([], NO_ARMOR, ["martial"]), null);
});

test("the default keeps the armor and shield the armor class counted, and a weapon that fits beside the shield", () => {
  const rows = defaultHeld(
    [{ name: "Chain Mail", qty: 1 }, { name: "Shield", qty: 1 }, { name: "Greatsword", qty: 1 }, { name: "Longsword", qty: 1 }],
    { armorName: "Chain Mail", shieldName: "Shield" },
    ["simple", "martial"],
  );
  assert.deepEqual(held(rows), ["Chain Mail", "Shield", "Longsword"]);
});

test("a caster keeps a hand free for a spell's gestures: with a shield on the arm the weapon stays packed", () => {
  const cleric = defaultHeld(
    [{ name: "Chain Mail", qty: 1 }, { name: "Shield", qty: 1 }, { name: "Mace", qty: 1 }],
    { armorName: "Chain Mail", shieldName: "Shield" },
    ["simple"],
    true,
  );
  assert.deepEqual(held(cleric), ["Chain Mail", "Shield"]);
  const bladesinger = defaultHeld([{ name: "Shortsword", qty: 1 }, { name: "Dagger", qty: 1 }], NO_ARMOR, ["simple", "shortswords"], true);
  assert.deepEqual(held(bladesinger), ["Shortsword"]);
});

test("a light blade beside a light main weapon stays in hand too, so a two-weapon fighter keeps both", () => {
  const rogue = defaultHeld([{ name: "Shortsword", qty: 1 }, { name: "Shortbow", qty: 1 }, { name: "Dagger", qty: 2 }], NO_ARMOR, ["simple", "shortswords"]);
  assert.deepEqual(held(rogue), ["Shortsword", "Dagger"]);
  const fighter = defaultHeld([{ name: "Longsword", qty: 1 }, { name: "Dagger", qty: 1 }], NO_ARMOR, ["simple", "martial"]);
  assert.deepEqual(held(fighter), ["Longsword"]);
});

// ---- the engine's guess never costs a turn (held-default.ts, gear-hands.ts) ----
// An archer whose pack reads Shortsword, Longbow and whose sheet never said
// was handed the sword: the bow's card was shut for full hands, and the only
// way to shoot on turn one was to drop the sword.

const ARCHER_GUESS = () => [
  { name: "Leather Armor", qty: 1, equipped: true },
  { name: "Shortsword", qty: 1, equipped: true, heldGuess: true },
  { name: "Longbow", qty: 1, equipped: false, heldGuess: true },
];
const flagsOf = (rows) => rows.filter((row) => row.heldGuess).map((row) => row.name);

test("the default marks each weapon it decided as its guess, and the archer's last attack picks the bow", () => {
  const rows = defaultHeld([{ name: "Leather Armor", qty: 1 }, { name: "Shortsword", qty: 1 }, { name: "Longbow", qty: 1 }], { armorName: "Leather Armor", shieldName: null }, ["simple", "martial"]);
  assert.deepEqual(held(rows), ["Leather Armor", "Shortsword"]);
  assert.deepEqual(flagsOf(rows), ["Shortsword", "Longbow"]);
  const shooter = defaultHeld([{ name: "Leather Armor", qty: 1 }, { name: "Shortsword", qty: 1 }, { name: "Longbow", qty: 1 }], { armorName: "Leather Armor", shieldName: null }, ["simple", "martial"], false, "Longbow");
  assert.deepEqual(held(shooter), ["Leather Armor", "Longbow"]);
});

test("while the guess stands the bow's card opens: playing it puts the sword away, free, and the chip still says Packed", () => {
  const cards = deriveHand(sheet({ equipment: ARCHER_GUESS() }), FRESH_TURN);
  const bow = byId(cards, "attack:longbow");
  assert.equal(bow.disabled, null);
  assert.equal(bow.wield, "stowed");
  assert.match(bow.description, /playing it puts away Shortsword and takes it up, free this once/);
  // Even with the interaction already gone: the change spends none.
  assert.equal(byId(deriveHand(sheet({ equipment: ARCHER_GUESS() }), { ...FRESH_TURN, interactionUsed: true }), "attack:longbow").disabled, null);
  const draw = byId(cards, "gear:draw");
  assert.equal(draw.cost, "free");
  assert.ok(!draw.interaction, "the draw card spends no interaction");
  assert.equal(draw.disabled, null);
  // The same pack marked by the player: the card is shut for full hands.
  const marked = ARCHER_GUESS().map(({ heldGuess, ...row }) => (void heldGuess, row));
  assert.match(byId(deriveHand(sheet({ equipment: marked }), FRESH_TURN), "attack:longbow").disabled ?? "", /hands are full \(Shortsword\)/);
});

test("the free change takes the bow, puts the sword away, and ends the guess, so the next change is the normal rule", () => {
  const rows = ARCHER_GUESS();
  const once = guessedRehand(rows, rows[2]);
  assert.deepEqual(once.putAway, ["Shortsword"]);
  assert.deepEqual(held(once.equipment), ["Leather Armor", "Longbow"]);
  assert.deepEqual(flagsOf(once.equipment), []);
  assert.equal(guessedRehand(once.equipment, once.equipment[1]), null, "a second change is not free");
  // A shield the armor class counted stays: with it on the arm a two-handed
  // weapon still has no room, and the normal refusal holds.
  const guard = [{ name: "Shield", qty: 1, equipped: true }, { name: "Longsword", qty: 1, equipped: true, heldGuess: true }, { name: "Greatsword", qty: 1, equipped: false, heldGuess: true }];
  assert.equal(guessedRehand(guard, guard[2]), null);
  // Two guessed blades: a third one-handed weapon puts away only the last.
  const pair = [{ name: "Shortsword", qty: 1, equipped: true, heldGuess: true }, { name: "Dagger", qty: 1, equipped: true, heldGuess: true }, { name: "Handaxe", qty: 1, equipped: false, heldGuess: true }];
  assert.deepEqual(guessedRehand(pair, pair[2]).putAway, ["Dagger"]);
});

test("any change to what is held or worn ends the guess on every row; a write that leaves the marks keeps it and never adds it", () => {
  const before = ARCHER_GUESS();
  const same = keepHeldGuess(before, ARCHER_GUESS().map((row) => (row.name === "Leather Armor" ? { ...row, qty: 1 } : row)));
  assert.deepEqual(flagsOf(same), ["Shortsword", "Longbow"]);
  const toggled = keepHeldGuess(before, ARCHER_GUESS().map((row) => (row.name === "Longbow" ? { ...row, equipped: true } : row)));
  assert.deepEqual(flagsOf(toggled), []);
  const offArmor = keepHeldGuess(before, ARCHER_GUESS().map((row) => (row.name === "Leather Armor" ? { ...row, equipped: false } : row)));
  assert.deepEqual(flagsOf(offArmor), []);
  const dropped = keepHeldGuess(before, ARCHER_GUESS().filter((row) => row.name !== "Shortsword"));
  assert.deepEqual(flagsOf(dropped), []);
  // A player's edit cannot hand itself the free change.
  const marked = before.map(({ heldGuess, ...row }) => (void heldGuess, row));
  assert.deepEqual(flagsOf(keepHeldGuess(marked, ARCHER_GUESS())), []);
  // The guess itself writes its marks.
  assert.deepEqual(flagsOf(keepHeldGuess(marked, ARCHER_GUESS(), true)), ["Shortsword", "Longbow"]);
});

// ---- a player never reads a tool's name ----
// The hands-full refusal told players "Dropping one is free (handle_item
// drop)": the storyteller's words, on the Hand's card and the sheet.
const TOOL_NAME = /\b[a-z]+_[a-z_]+\b/;

test("the hands-full reasons a player reads name no tool; the storyteller's still names handle_item", () => {
  const marked = ARCHER_GUESS().map(({ heldGuess, ...row }) => (void heldGuess, row));
  const reasons = [
    byId(deriveHand(sheet({ equipment: marked }), FRESH_TURN), "attack:longbow").disabled,
    byId(deriveHand(sheet({ equipment: ARMED }), FRESH_TURN), "gear:draw").disabled,
    byId(deriveHand(sheet({ equipment: ARMED }), FRESH_TURN), "attack:dagger").disabled,
  ];
  for (const reason of reasons) {
    assert.match(reason ?? "", /hands are full .*Dropping one is free; putting one away takes your object interaction this turn\./);
    assert.doesNotMatch(reason ?? "", TOOL_NAME);
  }
  const told = handsFullError("Kael", "Greatsword", ["Longsword"]);
  assert.match(told, /\(handle_item drop\)/);
  // A tool's refusal a person reads (a card the GM's seat played) is turned
  // into the player's words, and anything else passes through.
  assert.doesNotMatch(handsFullForPlayer(`${told} Something else.`), TOOL_NAME);
  assert.match(handsFullForPlayer(`${told} Something else.`), /takes your object interaction this turn\. Something else\.$/);
  assert.equal(handsFullForPlayer("Out of range."), "Out of range.");
});

// ---- full hands ask which weapon goes back in the pack (issue 1105) ----
// A dagger dragged onto a scimitar and a shortsword put the shortsword away
// unasked, and dragging it back was refused for an object interaction no
// fight was charging.
test("full hands name each weapon that could go back in the pack, both for a two-handed weapon, and none past a shield", () => {
  const twin = [
    { name: "Scimitar", qty: 1, equipped: true },
    { name: "Shortsword", qty: 1, equipped: true },
    { name: "Dagger", qty: 1, equipped: false },
    { name: "Greatsword", qty: 1, equipped: false },
    { name: "Shield", qty: 1, equipped: false },
  ];
  const named = (rows, name) => rows.find((row) => row.name === name);
  assert.deepEqual(handSwaps(twin, named(twin, "Dagger")), [["Scimitar"], ["Shortsword"]]);
  assert.deepEqual(handSwaps(twin, named(twin, "Shield")), [["Scimitar"], ["Shortsword"]]);
  // A two-handed weapon wants both hands: the one choice is both blades.
  assert.deepEqual(handSwaps(twin, named(twin, "Greatsword")), [["Scimitar", "Shortsword"]]);
  // A bow in both hands goes away whole for a dagger.
  const archer = [{ name: "Longbow", qty: 1, equipped: true }, { name: "Dagger", qty: 1, equipped: false }];
  assert.deepEqual(handSwaps(archer, archer[1]), [["Longbow"]]);
  // A shield stays on the arm: beside it the sword is the only choice for a
  // dagger, and nothing put away makes room for a greatsword.
  const guard = [
    { name: "Shield", qty: 1, equipped: true },
    { name: "Longsword", qty: 1, equipped: true },
    { name: "Dagger", qty: 1, equipped: false },
    { name: "Greatsword", qty: 1, equipped: false },
  ];
  assert.deepEqual(handSwaps(guard, named(guard, "Dagger")), [["Longsword"]]);
  assert.deepEqual(handSwaps(guard, named(guard, "Greatsword")), []);
  // With a hand free there is nothing to ask, and a sheet that never said
  // what it holds has no full hands at all.
  const oneFree = [{ name: "Scimitar", qty: 1, equipped: true }, { name: "Dagger", qty: 1, equipped: false }];
  assert.deepEqual(handSwaps(oneFree, oneFree[1]), []);
  assert.deepEqual(handSwaps([{ name: "Scimitar", qty: 1 }, { name: "Shortsword", qty: 1 }, { name: "Dagger", qty: 1 }], { name: "Dagger", qty: 1 }), []);
});

test("out of a fight full hands are told what is true there: nothing is charged, and the storyteller the two calls that make the swap", () => {
  const atEase = handsFullError("Jason", "Shortsword", ["Scimitar", "Dagger"], "drawn", "atEase");
  assert.equal(atEase, "Jason's hands are full (Scimitar and Dagger), so Shortsword cannot be drawn yet. Put one of them away first: out of a fight that costs nothing.");
  assert.doesNotMatch(atEase, TOOL_NAME);
  assert.doesNotMatch(atEase, /object interaction|this turn|Dropping/);
  const guess = handsFullError("Jason", "Dagger", ["Scimitar", "Shortsword"], "drawn", "firstChange");
  assert.match(guess, /Put one of them away first: nobody had said which weapon was out, so this first change costs nothing\.$/);
  assert.doesNotMatch(guess, TOOL_NAME);
  const told = handsFullError("Jason", "Shortsword", ["Scimitar", "Dagger"], "drawn", "storytellerAtEase");
  assert.match(told, /Out of a fight putting one away is free: call handle_item unequip for the one the player named, then equip again\. If they named none, ask them which\.$/);
  assert.doesNotMatch(told, /object interaction/);
  // A person who reads that refusal (a card the GM's seat played) reads no tool's name.
  assert.equal(handsFullForPlayer(told), atEase);
  // In a fight the words a player reads are the ones the Hand translates, to the letter.
  assert.equal(
    handsFullError("Jason", "Shortsword", ["Scimitar", "Dagger"], "drawn", "player"),
    "Jason's hands are full (Scimitar and Dagger), so Shortsword cannot be drawn yet. Dropping one is free; putting one away takes your object interaction this turn.",
  );
});

test("the sheet reads the route's full-hands answer, and says a fight's refusal in the reader's language", () => {
  const asked = { item: "Dagger", holding: ["Scimitar", "Shortsword"], swaps: [["Scimitar"], ["Shortsword"]] };
  assert.deepEqual(handsFullOf(asked), asked);
  // An older server sends none, and a shape that is not the route's is not trusted.
  for (const not of [undefined, null, "Dagger", {}, { item: "Dagger" }, { item: "Dagger", holding: ["Scimitar"], swaps: "Scimitar" }, { item: "Dagger", holding: [1], swaps: [] }, { item: "Dagger", holding: [], swaps: [[1]] }]) {
    assert.equal(handsFullOf(not), null, JSON.stringify(not));
  }
  installCatalog("fr", JSON.parse(fs.readFileSync(new URL("../src/lib/i18n/fr.json", import.meta.url), "utf8")));
  const fr = (english, vars) => translate("fr", english, vars);
  const en = (english, vars) => translate("en", english, vars);
  const said = handsFullError("Jason", "Shortsword", ["Scimitar", "Dagger"], "drawn", "player");
  const hands = { item: "Shortsword", holding: ["Scimitar", "Dagger"] };
  assert.equal(handsFullWords(en, said, "Jason", hands), said);
  assert.match(handsFullWords(fr, said, "Jason", hands), /^Jason a les mains pleines \(Scimitar and Dagger\)/);
  // A sentence it has not met keeps the engine's words.
  const other = handsFullError("Jason", "Shield", ["Scimitar", "Dagger"], "strapped on", "player");
  assert.equal(handsFullWords(fr, other, "Jason", { item: "Shield", holding: ["Scimitar", "Dagger"] }), other);
  // The question's own words are in the French catalog.
  for (const key of ["Take up {name}?", "Put away {off}, take up {name}", "{who}'s hands are full ({items}), so something has to be put away before {name} is taken up.", "Nobody has said which weapon is out yet, so this change is free."]) {
    assert.notEqual(fr(key), key, key);
  }
});

// The journey's shop cloak (63-journey-artifact-to-shop): every sheet now
// says what it wears, so a row gained unmarked read as packed and a bought
// magic cloak added nothing to AC until its toggle was found.
test("gained gear arrives as it did before the marks: a cloak worn while its place has room, a weapon, a suit and a second cloak packed, and the guess stands", () => {
  const before = ARCHER_GUESS();
  const cloak = (name) => ({ name, qty: 1, gear: { wornOn: "cloak" } });
  const gained = wearGained(before, [...before, cloak("Cloak of the Ferry"), { name: "Longsword", qty: 1 }, { name: "Chain Mail", qty: 1 }]);
  const mark = (rows, name) => rows.find((row) => row.name === name)?.equipped;
  assert.equal(mark(gained, "Cloak of the Ferry"), true, "the bought cloak arrives worn");
  assert.equal(mark(gained, "Longsword"), false, "a weapon arrives packed: drawing it is the object interaction");
  assert.equal(mark(gained, "Chain Mail"), false, "a suit arrives packed: donning it takes minutes");
  const second = wearGained(gained, [...gained, cloak("Spare Cloak")]);
  assert.equal(mark(second, "Spare Cloak"), false, "a second cloak waits for the first to come off");
  assert.deepEqual(flagsOf(keepHeldGuess(before, gained)), ["Shortsword", "Longbow"], "gaining a cloak is nobody setting a mark");
  // An older sheet marked one row and left the rest unmarked: those read as
  // packed, and a patch does not put them on.
  const older = [{ name: "Shortsword", qty: 1, equipped: true }, cloak("Old Cloak")];
  assert.equal(mark(wearGained(older, older.map((row) => ({ ...row }))), "Old Cloak"), undefined);
  assert.equal(wearGained([{ name: "Rope", qty: 1 }], [{ name: "Rope", qty: 1 }, cloak("New Cloak")])[1].equipped, undefined, "a sheet that never said wears everything already");
});

test("while the guess holds two blades, the Draw card offers no draw that would have to pick which one goes, and says stowing one is free (issue 1105)", () => {
  const guessed = (name, equipped) => ({ name, qty: 1, equipped, heldGuess: true });
  const twin = [guessed("Scimitar", true), guessed("Shortsword", true), guessed("Dagger", false)];
  const draw = byId(deriveHand(sheet({ equipment: twin })), "gear:draw");
  assert.ok(draw.disabled, "a draw that would put away a blade nobody chose");
  assert.match(draw.disabled, /hands are full \(Scimitar and Shortsword\).*Put one of them away first: nobody had said which weapon was out, so this first change costs nothing\./);
  assert.doesNotMatch(draw.disabled, /object interaction/);
  // The Stow card makes the choice, free while the guess stands.
  const stow = byId(deriveHand(sheet({ equipment: twin })), "gear:stow");
  assert.equal(stow.disabled, null);
  assert.equal(stow.cost, "free");
  // A guessed archer's bow has one weapon in its way: nothing to choose.
  const archer = [guessed("Shortsword", true), guessed("Longbow", false)];
  const bow = byId(deriveHand(sheet({ equipment: archer })), "gear:draw");
  assert.equal(bow.disabled, null);
  assert.deepEqual(bow.choice.options.map((option) => option.value), ["Longbow"]);
});

test("a workshop item that heals and is no potion is a card of its own, and each row says what it heals", () => {
  const bread = { name: "Baker's Bread", qty: 3, tags: ["food"], gear: { tags: ["food"], heals: "5" } };
  const potion = { name: "Potion of Healing", qty: 1 };
  const cards = deriveHand(sheet({ equipment: [bread, potion] }), FRESH_TURN);
  const eat = byId(cards, "gear:consume");
  assert.equal(eat.cost, "action");
  assert.equal(eat.target, "ally");
  assert.deepEqual(eat.choice.options, [{ value: "Baker's Bread", label: "Baker's Bread", note: "×3 · heals 5", detail: "×3 · heals 5" }]);
  // The potion keeps its own card, with its dice beside it; the loaf is not on it.
  const drink = byId(cards, "gear:potion");
  assert.deepEqual(drink.choice.options, [{ value: "Potion of Healing", label: "Potion of Healing", note: "heals 2d4+2", detail: "heals 2d4+2" }]);
  // A workshop potion that heals sits on the potion card, not on both.
  const tonic = { name: "Elderberry Tonic", qty: 1, tags: ["potion"], gear: { tags: ["potion"], heals: "1d4+1" } };
  const both = deriveHand(sheet({ equipment: [tonic] }), FRESH_TURN);
  assert.equal(byId(both, "gear:consume"), undefined);
  assert.deepEqual(byId(both, "gear:potion").choice.options.map((option) => option.note), ["heals 1d4+1"]);
  // With the action spent the card waits, as the potion's does.
  // Tagged only a healing potion, it is still a potion to drink.
  const draught = { name: "Healing Draught", qty: 1, tags: ["healing_potion"] };
  assert.deepEqual(byId(deriveHand(sheet({ equipment: [draught] }), FRESH_TURN), "gear:potion").choice.options.map((option) => option.value), ["Healing Draught"]);
  const spent = deriveHand(sheet({ equipment: [bread] }), { ...FRESH_TURN, actionUsed: true });
  assert.notEqual(byId(spent, "gear:consume").disabled, null);
  const mira = { id: "s2", name: "Mira", kind: "ally" };
  const me = { id: "s1", name: "Kael", kind: "self" };
  assert.equal(composeSentence(eat, me), "I use my Baker's Bread.");
  assert.equal(composeSentence(eat, mira), "I use my Baker's Bread on Mira.");
  const body = intentBody(eat, mira);
  assert.equal(body.card, "gear");
  assert.equal(body.action, "use");
  assert.equal(body.item, "Baker's Bread");
});

console.log(`test-hand-gear: ${passed} passed`);
