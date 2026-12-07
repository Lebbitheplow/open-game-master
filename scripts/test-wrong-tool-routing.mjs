// A call that is right in spirit and sent to the wrong tool, or named in the
// table's own language (audit of 2026-12-06, findings B6 to B8, B11, B12, C1,
// C4 and A7). A small GM model reads the refusal and sends the next call from
// it, so each case holds two things: nothing was spent or changed by the
// wrong call, and the answer names the tool and the argument that carry it.
// Every call here is made the way an AI turn makes it (aiEngine); a person at
// the console keeps the free hand the cases say they keep.
//   CONTENT_DB_PATH=... node scripts/test-wrong-tool-routing.mjs
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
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
  sentTo(await asks(sefa, "I cast Guiding Bolt at the bandit.", "use_spell_slot", { characterId: sefa.id, spell: "Guiding Bolt" }), "pc_attack", /spell="Guiding Bolt"/);
  sentTo(await asks(sefa, "I cast Hold Person on the bandit.", "use_spell_slot", { characterId: sefa.id, spell: "Hold Person" }), "cast_at_enemy");
  assert.equal(used(), 1);

  // A cast the character cannot make keeps the guard's own no, which says why.
  const cannot = await asks(brom, "I cast Cure Wounds on myself.", "use_spell_slot", { characterId: brom.id, spell: "Cure Wounds" });
  assert.equal(kindOf(cannot), "rules", JSON.stringify(answer(cannot)));
  // A utility spell is use_spell_slot's own, as before.
  const detect = await asks(sefa, "I cast Detect Magic.", "use_spell_slot", { characterId: sefa.id, spell: "Detect Magic" });
  assert.equal(kindOf(detect), "ok", JSON.stringify(answer(detect)));
  assert.equal(used(), 2);
  // A person at the console keeps the free hand: the slot alone is theirs to spend.
  const byHand = await world.invoke("use_spell_slot", { characterId: sefa.id, spell: "Cure Wounds" });
  assert.equal(byHand.ok, true, JSON.stringify(byHand));
  assert.equal(used(), 3);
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

finish();
