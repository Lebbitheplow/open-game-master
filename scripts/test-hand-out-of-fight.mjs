// The folded hand outside a fight (discussion 1762): which of the fight
// Hand's cards a character holds when no fight is on. The rule is the
// maintainer's: what lands on the character or a party member is in;
// attacks, reactions, anything aimed at an enemy, anything that needs a
// square and the three named spells are out; a spell cast on a thing stays
// typed. src/lib/battlemap/hand-out-of-fight-logic.ts. Pure.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { deriveHand } = await import("../src/lib/battlemap/hand.ts");
const { turnFromEncounter } = await import("../src/lib/battlemap/hand-table.ts");
const { intentBody, handReady } = await import("../src/lib/battlemap/hand-play.ts");
const { leftOut, outOfFightCards, hasOutOfFightHand, asksNumber, numberLeft, attachAims, attachWait, attachedSentence, attachedPost } = await import("../src/lib/battlemap/hand-out-of-fight-logic.ts");
const { attachedCardProblem } = await import("../src/lib/dm/typed-words-logic.ts");
const { directCardCalls, messageIntentSchema } = await import("../src/lib/dm/intent-logic.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

function sheet(overrides = {}) {
  return {
    id: "s1", campaignId: "c1", userId: "u1", libraryCharacterId: null,
    name: "Kael", race: "human", class: "fighter", subclass: "", background: "", alignment: "", gender: "",
    level: 5, xp: 0,
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 16, cha: 14 },
    maxHp: 40, currentHp: 40, tempHp: 0, ac: 16, acOverride: false, speed: 30,
    hitDice: { die: "d10", total: 5, spent: 0 }, classes: [], hitDicePools: null,
    proficiencies: { saves: ["str", "con"], skills: [], expertise: [], languages: [], tools: [], armor: ["light", "medium", "heavy", "shields"], weapons: ["simple", "martial"] },
    equipment: [], gold: 0, copper: 0, feats: [], features: [], spellcasting: null,
    conditions: [], conditionMeta: {}, resources: {}, wildShape: null, pets: [], exhaustion: 0,
    deathSaves: null, concentratingOn: null, portrait: null, notes: "", backstory: "",
    isCompanion: false, companionKind: null, personality: "", createdAt: "", updatedAt: "",
    ...overrides,
  };
}

const fact = (level, castingTime, range, desc, concentration = false) => ({ level, school: "evocation", castingTime, range, concentration, desc, higherLevel: "" });
const FACTS = {
  guidance: fact(0, "1 action", "Touch", "You touch one willing creature. Once before the spell ends, the target can roll a d4 and add the number rolled to one ability check of its choice.", true),
  "cure wounds": fact(1, "1 action", "Touch", "A creature you touch regains a number of hit points equal to 1d8 + your spellcasting ability modifier."),
  bless: fact(1, "1 action", "30 feet", "You bless up to three creatures of your choice within range.", true),
  "sacred flame": fact(0, "1 action", "60 feet", "Flame-like radiance descends on a creature that you can see within range. The target must succeed on a Dexterity saving throw or take 1d8 radiant damage."),
  "fire bolt": fact(0, "1 action", "120 feet", "You hurl a mote of fire at a creature or object within range. Make a ranged spell attack against the target."),
  knock: fact(2, "1 action", "60 feet", "Choose an object that you can see within range. The object can be a door, a box, a chest, a set of manacles, a padlock, or another object."),
  "true strike": fact(0, "1 action", "30 feet", "You extend your hand and point a finger at a target in range.", true),
  "divine favor": fact(1, "1 bonus action", "Self", "Your prayer empowers you with divine radiance.", true),
  "hunter's mark": fact(1, "1 bonus action", "90 feet", "You choose a creature you can see within range and mystically mark it as your quarry.", true),
  shield: fact(1, "1 reaction, which you take when you are hit by an attack", "Self", "An invisible barrier of magical force appears and protects you."),
  fireball: fact(3, "1 action", "150 feet", "A bright streak flashes from your pointing finger to a point you choose within range and then blossoms with a low roar into an explosion of flame."),
  revivify: fact(3, "1 action", "Touch", "You touch a creature that has died within the last minute. That creature returns to life with 1 hit point."),
};
const slots = { 1: { max: 4, used: 0 }, 2: { max: 3, used: 0 }, 3: { max: 2, used: 0 } };
const cleric = (overrides = {}) =>
  sheet({
    name: "Mira", class: "cleric",
    spellcasting: { ability: "wis", slots, prepared: Object.keys(FACTS).map((name) => name.replace(/\b\w/g, (letter) => letter.toUpperCase())), known: [], cantrips: [] },
    ...overrides,
  });

// No fight: the turn the folded hand is dealt for.
const noFight = (who) => turnFromEncounter(null, who, { myTurn: true });
const dealt = (who, options = {}) => deriveHand(who, noFight(who), { spells: FACTS, ...options });
const byId = (cards, id) => cards.find((card) => card.id === id);
const why = (cards, id) => {
  const card = byId(cards, id);
  assert.ok(card, `the fight Hand deals ${id}`);
  return leftOut(card);
};

test("the helpful spells are dealt: on an ally, on oneself, and on the dead", () => {
  const cards = dealt(cleric());
  for (const id of ["spell:guidance", "spell:cure wounds", "spell:bless", "spell:revivify"]) {
    assert.equal(why(cards, id), null, id);
  }
  const folded = outOfFightCards(cards);
  assert.ok(byId(folded, "spell:guidance"));
  assert.ok(hasOutOfFightHand(cards));
});

test("attacks, reactions and anything aimed at an enemy stay out", () => {
  const cards = dealt(cleric({ equipment: [{ name: "Mace", qty: 1 }] }));
  assert.equal(why(cards, "spell:sacred flame"), "enemy");
  assert.equal(why(cards, "spell:fire bolt"), "enemy");
  assert.equal(why(cards, "spell:shield"), "reaction");
  // With no board there is no square to lay it on: it is nobody's outside a fight.
  assert.notEqual(why(cards, "spell:fireball"), null);
  for (const card of cards.filter((entry) => entry.type === "attack" || entry.type === "rider")) {
    assert.equal(leftOut(card), "attack", card.id);
  }
  assert.ok(!outOfFightCards(cards).some((card) => card.target === "enemy" || card.intent.card === "attack" || card.intent.card === "reaction"));
});

test("the three spells the ruling names stay out though they land on their caster", () => {
  const cards = dealt(cleric());
  for (const id of ["spell:true strike", "spell:divine favor", "spell:hunter s mark"]) {
    assert.ok(["named", "enemy"].includes(why(cards, id)), `${id}: ${why(cards, id)}`);
  }
  // Divine Favor passes every other test of the rule: only its name stops it.
  assert.equal(why(cards, "spell:divine favor"), "named");
});

test("a spell cast on a thing stays typed", () => {
  assert.equal(why(dealt(cleric()), "spell:knock"), "typed");
});

test("of the basic actions only the ones that help someone are dealt", () => {
  const gear = { allies: 1, dying: [{ id: "s2", name: "Bram" }], sleepers: [{ id: "s3", name: "Tovi" }] };
  const cards = dealt(sheet(), { gear });
  for (const id of ["basic:help", "basic:stabilize", "basic:wake"]) {
    assert.equal(why(cards, id), null, id);
  }
  for (const id of ["basic:dodge", "basic:dash", "basic:disengage", "basic:hide", "basic:ready", "basic:end-turn", "basic:search", "basic:use-object"]) {
    assert.equal(why(cards, id), "turn", id);
  }
  // Grapple and Shove are aimed at an enemy before they are a turn's.
  assert.equal(why(cards, "basic:grapple"), "enemy");
});

test("a potion and a thing handed over are dealt; drawing and dropping are a fight's", () => {
  const who = sheet({ equipment: [{ name: "Potion of Healing", qty: 2 }, { name: "Longsword", qty: 1 }] });
  const cards = dealt(who, { gear: { allies: 1, dying: [] } });
  const gear = cards.filter((card) => card.intent.card === "gear");
  assert.ok(gear.length, "the fight Hand deals gear cards");
  const kept = outOfFightCards(gear);
  assert.ok(kept.length, "a potion or a hand-over is kept");
  for (const card of kept) {
    assert.ok(card.intent.action === "use" || card.intent.action === "hand", card.id);
  }
  for (const card of gear.filter((entry) => !kept.includes(entry))) {
    assert.ok(["equip", "unequip", "drop", "pick_up"].includes(card.intent.action), card.id);
  }
});

test("Rage and Second Wind are dealt: they land on their holder with nobody to pick", () => {
  const barbarian = sheet({ class: "barbarian", resources: { rage: { max: 3, used: 0 } } });
  assert.equal(why(dealt(barbarian), "feature:rage"), null);
  const fighter = sheet({ resources: { second_wind: { max: 1, used: 0 } } });
  assert.equal(why(dealt(fighter), "feature:second_wind"), null);
});

test("Lay on Hands asks for a number, capped at what is left of the pool", () => {
  const paladin = sheet({ class: "paladin", resources: { lay_on_hands: { max: 25, used: 10 } } });
  const card = byId(dealt(paladin), "feature:lay_on_hands");
  assert.ok(card, "the fight Hand deals Lay on Hands");
  assert.equal(leftOut(card), null);
  assert.equal(asksNumber(card), true);
  assert.equal(numberLeft(card, paladin), 15);
  // With the number and the ally on it, the card is one the engine takes whole.
  const intent = { ...intentBody(card, { id: "s2", name: "Bram", kind: "ally" }), amount: 7, attached: "I use Lay on Hands on Bram for 7 hit points." };
  assert.ok(messageIntentSchema.safeParse(intent).success);
  const calls = directCardCalls(intent, "s1", { inFight: false });
  assert.equal(calls?.length, 1);
  assert.equal(calls[0].name, "use_resource");
  assert.equal(calls[0].args.amount, 7);
  assert.equal(calls[0].args.targetCharacterId, "s2");
});

test("a card that needs a sentence no number finishes stays out", () => {
  const cards = dealt(sheet({ features: [{ name: "Fast Hands", source: "class" }], class: "rogue", subclass: "thief", level: 3 }));
  const useObject = byId(cards, "basic:use-object");
  assert.equal(asksNumber(useObject), false);
  assert.equal(leftOut(useObject), "turn");
});

test("every card the folded hand deals is one the engine resolves with no fight on, once aimed", () => {
  const who = cleric({ resources: { second_wind: { max: 1, used: 0 } }, equipment: [{ name: "Potion of Healing", qty: 1 }] });
  const gear = { allies: 1, dying: [{ id: "s2", name: "Bram" }], sleepers: [] };
  const ally = { id: "s2", name: "Bram", kind: "ally" };
  const self = { id: "s1", name: "Mira", kind: "self" };
  for (const card of outOfFightCards(dealt(who, { gear }))) {
    assert.notEqual(card.target, "enemy", card.id);
    assert.equal(card.area, undefined, card.id);
    const aim = card.target === "ally" ? ally : card.target === "self" ? self : null;
    assert.ok(handReady(card, aim) || card.asks || card.summon, `${card.id} is ready with a party member named`);
  }
});

test("a hand with nothing to play shows no button", () => {
  const commoner = sheet();
  const cards = dealt(commoner, { gear: { allies: 0, dying: [], sleepers: [] } });
  const kept = outOfFightCards(cards);
  assert.equal(hasOutOfFightHand(cards), kept.some((card) => !card.disabled));
  assert.equal(hasOutOfFightHand([]), false);
});

// ---- the card picked to ride with the message ----

test("an ally card offers the living party, the holder named as themselves; a card on its holder asks nobody", () => {
  const who = cleric();
  const cards = dealt(who);
  const party = [{ id: "s1", name: "Mira" }, { id: "s2", name: "Bram" }, { id: "s3", name: "Oda", dead: true }];
  const cure = byId(cards, "spell:cure wounds");
  assert.deepEqual(attachAims(cure, "s1", party), [{ id: "s1", name: "Mira", kind: "self" }, { id: "s2", name: "Bram", kind: "ally" }]);
  // A spell that returns the dead is offered the dead, and nobody else.
  const revivify = byId(cards, "spell:revivify");
  assert.deepEqual(attachAims(revivify, "s1", party).map((aim) => aim.id), ["s3"]);
  const fighter = sheet({ resources: { second_wind: { max: 1, used: 0 } } });
  assert.deepEqual(attachAims(byId(dealt(fighter), "feature:second_wind"), "s1", party), []);
});

test("the card waits for who it is for and for its number, and says which", () => {
  const paladin = sheet({ class: "paladin", resources: { lay_on_hands: { max: 25, used: 21 } } });
  const card = byId(dealt(paladin), "feature:lay_on_hands");
  const bram = { id: "s2", name: "Bram", kind: "ally" };
  assert.equal(attachWait({ card, aim: null, choices: {}, amount: null }, 4), "aim");
  assert.equal(attachWait({ card, aim: bram, choices: {}, amount: null }, 4), "number");
  assert.equal(attachWait({ card, aim: bram, choices: {}, amount: 2.5 }, 4), "number");
  assert.equal(attachWait({ card, aim: bram, choices: {}, amount: 9 }, 4), "over");
  assert.equal(attachWait({ card, aim: bram, choices: {}, amount: 4 }, 4), null);
  assert.equal(attachWait({ card: { ...card, disabled: true }, aim: bram, choices: {}, amount: 4 }, 4), "shut");
});

test("words typed beside the card are the message and the card's sentence rides in the intent; with none the card goes alone, as it always has", () => {
  const paladin = sheet({ class: "paladin", resources: { lay_on_hands: { max: 25, used: 10 } } });
  const card = byId(dealt(paladin), "feature:lay_on_hands");
  const picked = { card, aim: { id: "s2", name: "Bram", kind: "ally" }, choices: {}, amount: 7 };
  const sentence = attachedSentence(picked);
  assert.match(sentence, /Lay on Hands/);
  assert.match(sentence, /\b7\b/, sentence);
  assert.doesNotMatch(sentence, /for  /, "the number fills the gap the card leaves");

  const beside = attachedPost(picked, "  I kneel by Bram and look at the wound.  ");
  assert.equal(beside.content, "I kneel by Bram and look at the wound.");
  assert.equal(beside.intent.attached, sentence);
  assert.equal(beside.intent.amount, 7);
  assert.ok(messageIntentSchema.safeParse(beside.intent).success);
  assert.equal(attachedCardProblem(beside.intent, { kind: "do", inFight: false }), null, "the route lets it ride");

  const alone = attachedPost(picked, "   ");
  assert.equal(alone.content, sentence);
  assert.equal(alone.intent.attached, undefined);
  assert.equal(alone.intent.amount, 7);

  const guidanceCard = byId(dealt(cleric()), "spell:guidance");
  const cast = attachedPost({ card: guidanceCard, aim: { id: "s1", name: "Mira", kind: "self" }, choices: {}, amount: null }, "I search the desk.");
  assert.equal(cast.intent.amount, undefined, "a card with no number sends none");
  assert.deepEqual({ card: cast.intent.card, spell: cast.intent.spell, targetId: cast.intent.targetId, attached: cast.intent.attached }, { card: "spell", spell: "Guidance", targetId: "s1", attached: attachedSentence({ card: guidanceCard, aim: { id: "s1", name: "Mira", kind: "self" }, choices: {}, amount: null }) });
});

console.log(`test-hand-out-of-fight: ${passed} passed`);
