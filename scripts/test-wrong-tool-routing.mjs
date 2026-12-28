// A call that is right in spirit and sent to the wrong tool, or named in the
// table's own language (audit of 2026-12-06, findings B6 to B8, B11, B12, C1,
// C4 and A7). A small GM model reads the refusal and sends the next call from
// it, so each case holds two things: nothing was spent or changed by the
// wrong call, and the answer names the tool and the argument that carry it.
// Every call here is made the way an AI turn makes it (aiEngine); a person at
// the console keeps the free hand the cases say they keep.
//   CONTENT_DB_PATH=... node scripts/test-wrong-tool-routing.mjs
import assert from "node:assert/strict";
import { hasPack, openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-wrong-tool-routing");

const CLERIC = {
  class: "cleric", level: 3, maxHp: 24, abilities: { wis: 16 }, equipment: [{ name: "Mace", qty: 1 }],
  spellcasting: { ability: "wis", slots: { 1: { max: 4, used: 0 }, 2: { max: 2, used: 0 } }, known: [], prepared: ["Cure Wounds", "Bless", "Shield of Faith", "Guiding Bolt", "Hold Person", "Detect Magic"], cantrips: ["Sacred Flame", "Guidance"] },
};

// What the model reads back: the result of a call that ran, or the refusal.
const answer = (out) => (out.ok === false ? out : out.result ?? out);
const kindOf = (out) => {
  const got = answer(out);
  return got.retry === true ? "retry" : typeof got.refused === "string" ? got.refused : typeof got.error === "string" ? "error" : "ok";
};
function sentTo(out, tool, words) {
  const got = answer(out);
  assert.equal(kindOf(out), "retry", `expected a retry naming ${tool}: ${JSON.stringify(got).slice(0, 300)}`);
  assert.match(String(got.error), new RegExp(`\\b${tool}\\b`), `the refusal names ${tool}: ${got.error}`);
  if (words) {
    assert.match(String(got.error), words, String(got.error));
  }
  assert.ok(String(got.error).length < 330, `one or two plain sentences: ${got.error}`);
}

// A table with an AI turn open and the acting character's player having
// spoken: the AI acts for a character only on their word (player-word.ts).
async function table(options = {}) {
  const world = await openWorld({ campaign: { maxPlayers: 20 }, gameSettings: { ttsEnabled: false }, ...options });
  const ai = await aiEngine(world);
  const asks = async (who, line, name, args) => {
    world.say("dm", "The scene holds its breath.");
    world.say("player", line, who);
    ai.fresh();
    const out = await ai.invoke(name, args);
    world.clearDice();
    return out;
  };
  return { world, ai, asks };
}

// ---- B8: use_spell_slot spends a slot and resolves nothing ----

await test("out of a fight a spell another tool rolls or applies is sent there from use_spell_slot, with nothing spent", async () => {
  const { world, asks } = await table();
  const sefa = world.addHero({ name: "Sefa", ...CLERIC });
  const brom = world.addHero({ name: "Brom", class: "rogue", level: 3, maxHp: 30 });
  world.patch(brom.id, { currentHp: 8 });
  const used = () => world.sheet(sefa.id).spellcasting.slots[1].used + world.sheet(sefa.id).spellcasting.slots[2].used;

  sentTo(await asks(sefa, "I cast Cure Wounds on Brom.", "use_spell_slot", { characterId: sefa.id, spell: "Cure Wounds" }), "heal", /spell="Cure Wounds"/);
  assert.equal(used(), 0, "the slot is not spent by the call that heals nobody");
  world.dice(5);
  const healed = await asks(sefa, "I cast Cure Wounds on Brom.", "heal", { characterId: brom.id, casterId: sefa.id, spell: "Cure Wounds" });
  assert.equal(kindOf(healed), "ok", JSON.stringify(answer(healed)));
  assert.equal(used(), 1, "one Cure Wounds asked for, one slot spent");
  assert.ok(world.sheet(brom.id).currentHp > 8, "and Brom is healed");

  sentTo(await asks(sefa, "I cast Shield of Faith on Brom.", "use_spell_slot", { characterId: sefa.id, spell: "Shield of Faith" }), "cast_buff");
  assert.equal(used(), 1);
  assert.equal(world.sheet(sefa.id).concentratingOn ?? null, null, "no concentration on a buff that landed on nobody");
  // An attack or a save spell out of a fight is still the slot's to spend:
  // its own tools need a fight, and a charm on an innkeeper starts none.
  const bolt = await asks(sefa, "I cast Guiding Bolt at the rope.", "use_spell_slot", { characterId: sefa.id, spell: "Guiding Bolt" });
  assert.equal(kindOf(bolt), "ok", JSON.stringify(answer(bolt)));
  const hold = await asks(sefa, "I cast Hold Person on the innkeeper.", "use_spell_slot", { characterId: sefa.id, spell: "Hold Person" });
  assert.equal(kindOf(hold), "ok", JSON.stringify(answer(hold)));
  assert.equal(used(), 3);

  // A cast the character cannot make keeps the guard's own no, which says why.
  const cannot = await asks(brom, "I cast Cure Wounds on myself.", "use_spell_slot", { characterId: brom.id, spell: "Cure Wounds" });
  assert.equal(kindOf(cannot), "rules", JSON.stringify(answer(cannot)));
  // A utility spell is use_spell_slot's own, as before.
  const detect = await asks(sefa, "I cast Detect Magic.", "use_spell_slot", { characterId: sefa.id, spell: "Detect Magic" });
  assert.equal(kindOf(detect), "ok", JSON.stringify(answer(detect)));
  assert.equal(used(), 4);
  // A person at the console keeps the free hand: the slot alone is theirs to spend.
  const byHand = await world.invoke("use_spell_slot", { characterId: sefa.id, spell: "Cure Wounds" });
  assert.equal(byHand.ok, true, JSON.stringify(byHand));
  assert.equal(used(), 5);
  world.close();
});

await test("in a fight the slot spent with use_spell_slot still opens the casting the spell's tool finishes", async () => {
  const { world, asks } = await table();
  const sefa = world.addHero({ name: "Sefa", ...CLERIC });
  world.patch(sefa.id, { currentHp: 8 });
  await world.beginFight([{ monster: "goblin", count: 1 }], { heroFaces: { [sefa.id]: 20 } });
  const used = () => world.sheet(sefa.id).spellcasting.slots[1].used;
  const slot = await asks(sefa, "I cast Cure Wounds on myself.", "use_spell_slot", { characterId: sefa.id, spell: "Cure Wounds" });
  assert.equal(kindOf(slot), "ok", JSON.stringify(answer(slot)));
  assert.equal(typeof answer(slot).sharesLeft, "number", "the casting is left open on the turn");
  world.dice(5);
  const healed = await asks(sefa, "I cast Cure Wounds on myself.", "heal", { characterId: sefa.id, casterId: sefa.id, spell: "Cure Wounds" });
  assert.equal(kindOf(healed), "ok", JSON.stringify(answer(healed)));
  assert.equal(used(), 1, "the heal continues the casting: no second slot");
  assert.ok(world.sheet(sefa.id).currentHp > 8);
  world.close();
});

// ---- B6: healing that is an item's, a feature's or a spell's, sent as heal's dice ----

// A party that holds each kind of healing: a cleric's spell, a fighter's
// Second Wind and potions, a paladin's Lay on Hands, a wizard's scroll.
async function healers() {
  const made = await table();
  const { world } = made;
  const sefa = world.addHero({ name: "Sefa", ...CLERIC });
  const kara = world.addHero({
    name: "Kara", class: "wizard", level: 3, maxHp: 18, abilities: { int: 16 },
    equipment: [{ name: "Dagger", qty: 1 }, { name: "Spell Scroll (Identify)", qty: 1, tags: ["scroll"], spell: "Identify" }],
    spellcasting: { ability: "int", slots: { 1: { max: 4, used: 0 }, 2: { max: 2, used: 0 } }, known: [], prepared: ["Magic Missile", "Mage Armor"], spellbook: ["Magic Missile", "Mage Armor"], cantrips: ["Fire Bolt"] },
  });
  const brom = world.addHero({ name: "Brom", class: "fighter", level: 3, maxHp: 30, abilities: { str: 16, con: 14 }, equipment: [{ name: "Longsword", qty: 1 }, { name: "Potion of Healing", qty: 2 }] });
  const pel = world.addHero({
    name: "Pel", class: "paladin", level: 3, maxHp: 28, abilities: { str: 16, cha: 14 }, equipment: [{ name: "Longsword", qty: 1 }],
    spellcasting: { ability: "cha", slots: { 1: { max: 3, used: 0 } }, known: [], prepared: ["Bless", "Cure Wounds"], cantrips: [] },
  });
  world.patch(brom.id, { currentHp: 8 });
  world.patch(kara.id, { currentHp: 6 });
  const state = () => ({
    brom: world.sheet(brom.id).currentHp,
    kara: world.sheet(kara.id).currentHp,
    potions: world.sheet(brom.id).equipment.find((item) => item.name === "Potion of Healing")?.qty ?? 0,
    secondWind: world.sheet(brom.id).resources.second_wind?.used,
    layOnHands: world.sheet(pel.id).resources.lay_on_hands?.used,
    slots: world.sheet(sefa.id).spellcasting.slots[1].used + world.sheet(pel.id).spellcasting.slots[1].used,
  });
  return { ...made, sefa, kara, brom, pel, state };
}

await test("heal with dice for a carried potion is sent to use_item, and the potion is what heals", async () => {
  const { world, asks, brom, kara, state } = await healers();
  const before = state();
  sentTo(await asks(brom, "I drink a healing potion.", "heal", { characterId: brom.id, dice: "2d4+2", reason: "Potion of Healing" }), "use_item", /item "Potion of Healing"/);
  sentTo(await asks(brom, "I drink a healing potion.", "heal", { characterId: brom.id, spell: "Potion of Healing" }), "use_item", /item "Potion of Healing"/);
  // Poured into someone else: the one who carries it uses it, on them.
  sentTo(await asks(brom, "I pour my potion into Kara's mouth.", "heal", { characterId: kara.id, dice: "2d4+2", reason: "Brom's Potion of Healing" }), "use_item", new RegExp(`characterId "${brom.id}".*targetCharacterId "${kara.id}"`));
  assert.deepEqual(state(), before, "nobody is healed and no potion is gone");
  world.dice(3, 4);
  const drunk = await asks(brom, "I drink a healing potion.", "use_item", { characterId: brom.id, item: "Potion of Healing" });
  assert.equal(kindOf(drunk), "ok", JSON.stringify(answer(drunk)));
  assert.equal(state().potions, 1);
  assert.ok(state().brom > before.brom);
  world.close();
});

await test("heal with dice for a feature's healing is sent to use_resource with the feature's id", async () => {
  const { world, asks, brom, kara, pel, state } = await healers();
  const before = state();
  sentTo(await asks(brom, "I use Second Wind.", "heal", { characterId: brom.id, dice: "1d10+3", reason: "Second Wind" }), "use_resource", /resource "second_wind"/);
  sentTo(await asks(brom, "I use Second Wind.", "heal", { characterId: brom.id, casterId: brom.id, spell: "Second Wind" }), "use_resource", /resource "second_wind"/);
  sentTo(await asks(pel, "I lay hands on Kara for 5.", "heal", { characterId: kara.id, healerId: pel.id, amount: 5, reason: "Lay on Hands" }), "use_resource", new RegExp(`characterId "${pel.id}", resource "lay_on_hands", targetCharacterId "${kara.id}", amount 5`));
  sentTo(await asks(pel, "I lay hands on Kara for 5.", "heal", { characterId: kara.id, casterId: pel.id, spell: "Lay on Hands" }), "use_resource", /resource "lay_on_hands"/);
  assert.deepEqual(state(), before, "nobody is healed and no use is spent");
  world.close();
});

await test("heal with dice for a spell a party caster holds is sent back to heal with spell and casterId", async () => {
  const { world, asks, sefa, brom, state } = await healers();
  const before = state();
  sentTo(await asks(sefa, "I cast Cure Wounds on Brom.", "heal", { characterId: brom.id, dice: "1d8+3", reason: "Cure Wounds from Sefa" }), "heal", new RegExp(`spell "Cure Wounds" and casterId "${sefa.id}"`));
  assert.deepEqual(state(), before, "no free Cure Wounds");
  world.close();
});

await test("dice with a reason that names nothing on a sheet are still the GM's own ruling, and a bare amount is asked for dice that are no potion's", async () => {
  const { world, asks, brom, state } = await healers();
  const before = state();
  world.dice(4);
  const spring = await asks(brom, "I drink from the spring.", "heal", { characterId: brom.id, dice: "1d6", reason: "the healing spring" });
  assert.equal(kindOf(spring), "ok", JSON.stringify(answer(spring)));
  assert.equal(state().brom, before.brom + 4);
  const bare = await asks(brom, "I drink from the spring.", "heal", { characterId: brom.id, amount: 5, reason: "the healing spring" });
  assert.equal(kindOf(bare), "retry");
  assert.match(String(answer(bare).error), /send dice/);
  assert.doesNotMatch(String(answer(bare).error), /2d4\+2/, "the example is not a Potion of Healing's own dice");
  world.close();
});

await test("a feature or a carried scroll sent to a cast tool is named with the tool that takes it", async () => {
  const { world, asks, sefa, kara, brom, pel, state } = await healers();
  const before = state();
  for (const tool of ["cast_buff", "use_spell_slot"]) {
    sentTo(await asks(pel, "I lay hands on Kara.", tool, { characterId: pel.id, spell: "Lay on Hands" }), "use_resource", /resource "lay_on_hands"/);
    sentTo(await asks(brom, "I use Second Wind.", tool, { characterId: brom.id, spell: "Second Wind" }), "use_resource", /resource "second_wind"/);
    sentTo(await asks(sefa, "I use Channel Divinity.", tool, { characterId: sefa.id, spell: "Channel Divinity" }), "use_resource", /resource "channel_divinity"/);
    sentTo(await asks(sefa, "I use Channel Divinity: Turn Undead.", tool, { characterId: sefa.id, spell: "Turn Undead" }), "use_resource", /resource "channel_divinity" and variant "Turn Undead"/);
    sentTo(await asks(kara, "I read my scroll of Identify on the ring.", tool, { characterId: kara.id, spell: "Identify" }), "use_item", /item "Spell Scroll \(Identify\)"/);
  }
  assert.deepEqual(state(), before);
  // A spell the rules know that is on no sheet line keeps the rules' own no.
  const lacks = await asks(kara, "I cast Lightning Bolt.", "use_spell_slot", { characterId: kara.id, spell: "Lightning Bolt" });
  assert.equal(kindOf(lacks), "rules", JSON.stringify(answer(lacks)));
  const noSpell = await asks(brom, "I cast Bless.", "cast_buff", { characterId: brom.id, spell: "Bless" });
  assert.equal(kindOf(noSpell), "rules", JSON.stringify(answer(noSpell)));
  assert.match(String(answer(noSpell).error), /cannot cast spells/);
  world.close();
});

// ---- C1: a healing spell sent by the name the table's language gives it ----

await test("a healing spell sent by its official French name is cast, and one by a name no catalog holds is refused with the caster's list, dice or no dice", async () => {
  const { world, asks } = await table();
  const sefa = world.addHero({ name: "Sefa", ...CLERIC });
  const brom = world.addHero({ name: "Brom", class: "rogue", level: 3, maxHp: 30 });
  world.patch(brom.id, { currentHp: 8 });
  const used = () => world.sheet(sefa.id).spellcasting.slots[1].used;
  const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
  const rolls = () => listRecentRolls(world.campaignId, 500).length;

  for (const spell of ["Curar heridas", "Wunden heilen"]) {
    const before = rolls();
    for (const extra of [{}, { amount: 9 }, { dice: "1d8+4" }]) {
      const out = await asks(sefa, "I heal Brom.", "heal", { characterId: brom.id, casterId: sefa.id, spell, level: 1, ...extra });
      assert.equal(kindOf(out), "retry", JSON.stringify(answer(out)));
      assert.match(String(answer(out).error), new RegExp(`No spell called "${spell}" is known\\. Sefa knows or has prepared .*Cure Wounds`), String(answer(out).error));
    }
    assert.equal(world.sheet(brom.id).currentHp, 8, "no healing without the spell");
    assert.equal(used(), 0);
    assert.equal(rolls(), before, "and no dice thrown for it");
  }

  world.dice(5);
  const soins = await asks(sefa, "Je lance Soins sur Brom.", "heal", { characterId: brom.id, casterId: sefa.id, spell: "Soins", level: 1 });
  if (hasPack) {
    assert.equal(kindOf(soins), "ok", JSON.stringify(answer(soins)));
    assert.equal(used(), 1, "Soins is Cure Wounds: its slot is spent");
    assert.ok(world.sheet(brom.id).currentHp > 8);
  } else {
    // The French names are the content pack's: without it the name is one
    // nobody holds, and is refused with the caster's list, nothing spent.
    assert.equal(kindOf(soins), "retry", JSON.stringify(answer(soins)));
    assert.match(answer(soins).error, /No spell called "Soins" is known\. Sefa knows or has prepared/);
    assert.equal(used(), 0);
  }
  world.close();
});

// ---- C4: an SRD condition sent by the word on the player's own sheet ----

await test("an SRD condition named in French, German or Spanish is the condition, held to its save, and no story condition", async () => {
  const { world, asks } = await table();
  const brom = world.addHero({ name: "Brom", class: "fighter", level: 3, maxHp: 30 });
  const { canonicalCondition } = await import("../src/lib/dm/set-condition.ts");
  for (const [word, id] of [["vergiftet", "poisoned"], ["empoisonné", "poisoned"], ["envenenado", "poisoned"], ["Betäubt", "stunned"], ["à terre", "prone"], ["Asustado (dragón)", "frightened"]]) {
    assert.equal(canonicalCondition(word), id, word);
  }
  assert.equal(canonicalCondition("poisoned"), "poisoned");
  assert.equal(canonicalCondition("mud-caked"), "mud-caked", "a story condition stays as written");
  // German's word for blinded only begins the English name, and a clipped English name is a story condition to send again whole.
  assert.equal(canonicalCondition("blind"), "blind");
  for (const word of ["poisoned", "vergiftet", "empoisonné", "envenenado"]) {
    const bare = await asks(brom, "The dart hits me.", "set_condition", { characterId: brom.id, condition: word, rounds: 3, reason: "the dart" });
    assert.equal(kindOf(bare), "retry", `${word}: ${JSON.stringify(answer(bare))}`);
    assert.match(String(answer(bare).error), /saveAbility and saveDc/, word);
    assert.deepEqual(world.sheet(brom.id).conditions, [], `${word} is not laid without its save`);
  }
  world.dice(2);
  const failed = await asks(brom, "The dart hits me.", "set_condition", { characterId: brom.id, condition: "vergiftet", saveAbility: "con", saveDc: 15, rounds: 3, reason: "the dart" });
  assert.equal(kindOf(failed), "ok", JSON.stringify(answer(failed)));
  assert.deepEqual(world.sheet(brom.id).conditions, ["poisoned"], "the failed save lays the SRD condition, with its rules");
  world.close();
});

// ---- B7: initiative rolled into no fight ----

await test("the GM's initiative roll with no fight running is sent to start_encounter, which rolls it once", async () => {
  const { world, asks } = await table();
  const brom = world.addHero({ name: "Brom", class: "rogue", level: 3, maxHp: 30, abilities: { dex: 16 } });
  const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
  const rolls = () => listRecentRolls(world.campaignId, 500).length;
  const before = rolls();
  sentTo(await asks(brom, "I draw my shortsword and go for him!", "request_roll", { characterId: brom.id, kind: "initiative", reason: "initiative" }), "start_encounter", /Nothing was rolled/);
  assert.equal(rolls(), before, "no initiative thrown into nothing");
  // A person at the console rolls what they rule, as they do an attack.
  world.dice(12);
  const byHand = await world.invoke("request_roll", { characterId: brom.id, kind: "initiative", reason: "initiative" });
  assert.equal(byHand.ok, true, JSON.stringify(byHand));
  world.clearDice();
  // Once the fight is open the model's initiative roll is the fight's own business again.
  await world.beginFight([{ monster: "bandit", count: 1 }], { heroFaces: { [brom.id]: 15 } });
  const again = await asks(brom, "I go for him!", "request_roll", { characterId: brom.id, kind: "initiative", reason: "initiative" });
  assert.equal(kindOf(again), "rules", JSON.stringify(answer(again)));
  assert.match(String(answer(again).error), /already has initiative/);
  world.close();
});

// ---- B11: Hide and Grapple sent as a bare check in a fight ----

await test("in a fight the GM's Stealth check on the character's own turn is sent to take_action hide, and an Athletics contest against an enemy to grapple or shove; every other check still rolls", async () => {
  const { world, asks } = await table();
  const brom = world.addHero({ name: "Brom", class: "fighter", level: 3, maxHp: 30, abilities: { str: 16, dex: 14 } });
  const sefa = world.addHero({ name: "Sefa", ...CLERIC });
  const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
  const rolls = () => listRecentRolls(world.campaignId, 500).length;
  const rolled = async (who, line, args, label) => {
    const before = rolls();
    world.dice(15, 15);
    const out = await asks(who, line, "request_roll", { characterId: who.id, kind: "skill_check", ...args });
    assert.equal(kindOf(out), "ok", `${label}: ${JSON.stringify(answer(out))}`);
    assert.ok(rolls() > before, `${label}: nothing was rolled`);
  };
  // A sneak before the fight is a check like any other.
  await rolled(brom, "I creep toward the camp.", { skill: "stealth", dc: 12, reason: "creeping toward the camp" }, "a sneak before the fight");

  await world.beginFight([{ monster: "goblin", count: 1 }], { heroFaces: { [brom.id]: 20, [sefa.id]: 10 } });
  const [goblin] = world.enemies();
  const before = rolls();
  sentTo(await asks(brom, "I duck behind the cart and hide.", "request_roll", { characterId: brom.id, kind: "skill_check", skill: "stealth", dc: 12, reason: "hiding behind the cart" }), "take_action", /action "hide"/);
  sentTo(await asks(brom, "I grab the goblin and hold it.", "request_roll", { characterId: brom.id, kind: "skill_check", skill: "athletics", againstEnemyId: goblin.id, reason: "grapple the goblin" }), "take_action", /action "grapple" or "shove".*targetEnemyId/);
  assert.equal(rolls(), before, "neither bare check was rolled");
  // Hidden from the creep before the fight, which beat the goblin's passive
  // Perception and carries in (encounter-open.ts carryHides); the two bare
  // checks sent on added nothing.
  assert.deepEqual(world.sheet(brom.id).conditions, ["hidden"]);

  // What is not one of those actions still rolls: a climb during the fight,
  // a Stealth contest against one enemy, a check off the character's turn,
  // and anything a person rolls at the console.
  await rolled(brom, "I climb the palisade.", { skill: "athletics", dc: 12, reason: "climbing the palisade" }, "a climb during the fight");
  await rolled(brom, "I slip past the goblin.", { skill: "stealth", againstEnemyId: goblin.id, reason: "slipping past" }, "a Stealth contest against one enemy");
  await rolled(sefa, "I keep low behind the wall.", { skill: "stealth", dc: 12, reason: "keeping low" }, "a Stealth check off the character's turn");
  world.dice(15);
  const byHand = await world.invoke("request_roll", { characterId: brom.id, kind: "skill_check", skill: "stealth", dc: 12, reason: "hiding behind the cart" });
  assert.equal(byHand.ok, true, JSON.stringify(byHand));
  world.close();
});

// ---- A check rolled in a fight is free: the answer says so ----

await test("a skill check the GM rolls for a character on their own turn, with the action unspent, says it spent no action and names take_action improvise for a deed that takes one", async () => {
  const { world, asks } = await table();
  const brom = world.addHero({ name: "Brom", class: "fighter", level: 3, maxHp: 30, abilities: { str: 16, dex: 14 }, equipment: [{ name: "Longsword", qty: 1 }] });
  const sefa = world.addHero({ name: "Sefa", ...CLERIC });
  const check = async (who, line, args = {}) => {
    world.dice(15, 15);
    const out = await asks(who, line, "request_roll", { characterId: who.id, kind: "skill_check", skill: "arcana", dc: 12, reason: "speaking the rite over the altar", ...args });
    assert.equal(kindOf(out), "ok", JSON.stringify(answer(out)));
    return answer(out);
  };
  // Out of a fight there is no action to speak of.
  assert.equal((await check(brom, "I speak the rite over the altar.")).action, undefined, "out of a fight");

  await world.beginFight([{ monster: "goblin", count: 1 }], { heroFaces: { [brom.id]: 20, [sefa.id]: 10 } });
  const own = await check(brom, "I speak the rite over the altar.", { reason: "the rite, spoken a second time" });
  assert.match(String(own.action), /spent no action/);
  assert.match(String(own.action), /take_action with action "improvise"/);
  assert.match(String(own.action), /Brom still has theirs/);
  assert.equal(typeof own.total, "number", "and the check was rolled all the same");
  // Not on another character's turn: nothing of theirs is at stake.
  assert.equal((await check(sefa, "I watch the goblin's hands.", { skill: "insight", reason: "reading the goblin" })).action, undefined, "off the character's turn");
  // Nor once the action is spent: the turn's deed is already done.
  const dodge = await asks(brom, "I keep my guard up and dodge.", "take_action", { characterId: brom.id, action: "dodge" });
  assert.equal(kindOf(dodge), "ok", JSON.stringify(answer(dodge)));
  assert.equal((await check(brom, "What do I know of this rite?", { reason: "recalling the old rite's words" })).action, undefined, "with the action spent");
  // A person at the console rules what a check costs.
  world.dice(15);
  const byHand = await world.invoke("request_roll", { characterId: sefa.id, kind: "skill_check", skill: "arcana", dc: 12, reason: "the rite" });
  assert.equal(byHand.ok, true, JSON.stringify(byHand));
  assert.equal(byHand.action, undefined, "at the console");
  world.close();
});

// ---- B12: a skill check sent under kind saving_throw ----

await test("the GM's saving_throw that names a skill is rolled as that skill's check, and a save that names none is a save", async () => {
  const { world, asks } = await table();
  const kara = world.addHero({ name: "Kara", class: "wizard", level: 3, maxHp: 18, abilities: { int: 16, dex: 14 } });
  const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
  const { rollAbility, rollSkill } = await import("../src/lib/roll-parts.ts");
  const last = () => listRecentRolls(world.campaignId, 500).at(-1);
  const roll = async (door, args) => {
    world.dice(12);
    const out = door === "ai" ? await asks(kara, "I try to recall what I know about the sigil.", "request_roll", { characterId: kara.id, ...args }) : await world.invoke("request_roll", { characterId: kara.id, ...args });
    world.clearDice();
    assert.equal(door === "ai" ? kindOf(out) : out.ok ? "ok" : "refused", "ok", JSON.stringify(out));
    return last();
  };
  const check = await roll("ai", { kind: "saving_throw", skill: "arcana", ability: "int", dc: 13, reason: "Arcana check on the sigil" });
  assert.equal(check.kind, "skill_check", "the skill named is the check rolled");
  assert.ok(rollSkill(check, ["arcana"]), JSON.stringify(check));
  const bracketed = await roll("ai", { kind: "saving_throw", skill: "Intelligence (Arcana)", dc: 13, reason: "the sigil" });
  assert.ok(bracketed.kind === "skill_check" && rollSkill(bracketed, ["arcana"]), JSON.stringify(bracketed));
  // A save that names no skill is the save it says, whatever its reason's words.
  const save = await roll("ai", { kind: "saving_throw", ability: "dex", dc: 13, reason: "an Acrobatics-style dodge of the dart trap" });
  assert.ok(save.kind === "saving_throw" && rollAbility(save, ["dex"]), JSON.stringify(save));
  // A person at the console chose the kind on the form: it stands, whatever the skill box still holds.
  const byHand = await roll("console", { kind: "saving_throw", skill: "arcana", ability: "int", dc: 13, reason: "a ward" });
  assert.equal(byHand.kind, "saving_throw");
  world.close();
});

finish();
