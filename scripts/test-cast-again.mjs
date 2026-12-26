// A buff cast again while it still runs from the same caster (cast-buff.ts,
// cast-again-logic.ts).
//
// Arc run F112: Mage Armor went on Ilvane at 8:40 and again one turn later,
// with nobody asking for it, and cast_buff took a second 1st-level slot
// (2/3 to 1/3) for a spell with close to eight hours left. The cast is now
// refused unspent with the time left; the player asking for it, or the
// console's "Cast it again", casts it anyway.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { cleric, wizard } from "./lib/enforce-spells.mjs";

const { test, finish } = suite("test-cast-again");
const world = await openWorld();
const { castAgainProblem, runningFrom, timeLeftWords } = await import("../src/lib/dm/cast-again-logic.ts");

const ilvane = world.addHero(wizard(9, { name: "Ilvane", spellcasting: { prepared: ["Mage Armor", "Enhance Ability", "False Life"] } }));
const pip = world.addHero({ name: "Pip", class: "rogue", level: 3 });
const tobin = world.addHero(cleric(5, { name: "Tobin" }));

const used = (hero, level) => world.sheet(hero.id).spellcasting.slots[String(level)]?.used ?? world.sheet(hero.id).spellcasting.slots[level].used;
const cast = (hero, args) => world.invoke("cast_buff", { characterId: hero.id, ...args });

await test("the time left reads as a table says it", () => {
  assert.equal(timeLeftWords(4700), "about 7 hours 50 minutes left");
  assert.equal(timeLeftWords(4800), "about 8 hours left");
  assert.equal(timeLeftWords(95), "about 10 minutes left");
  assert.equal(timeLeftWords(7), "7 rounds left");
  assert.equal(timeLeftWords(1), "1 round left");
});

await test("only the same spell from the same caster, still held, counts as running", () => {
  const holder = { name: "Ilvane", conditions: ["mage armor"], conditionMeta: { "mage armor": { spell: "Mage Armor", source: "a", rounds: 4700, slotLevel: 1 } } };
  assert.ok(runningFrom(holder, "mage armor", "Mage Armor", "a"));
  assert.equal(runningFrom(holder, "mage armor", "Mage Armor", "b"), null);
  // A record left behind by a condition that has ended.
  assert.equal(runningFrom({ ...holder, conditions: [] }, "mage armor", "Mage Armor", "a"), null);
  const caster = { id: "a", name: "Ilvane" };
  assert.match(castAgainProblem({ caster, spell: "Mage Armor", condition: "mage armor", slotLevel: 1, targets: [holder] }), /still running on Ilvane \(about 7 hours 50 minutes left\)/);
  // A higher slot is a new casting, and so is one that reaches someone new.
  assert.equal(castAgainProblem({ caster, spell: "Mage Armor", condition: "mage armor", slotLevel: 2, targets: [holder] }), null);
  assert.equal(castAgainProblem({ caster, spell: "Mage Armor", condition: "mage armor", slotLevel: 1, targets: [holder, { name: "Pip", conditions: [] }] }), null);
});

await test("Mage Armor cast twice on the same hero takes one slot, and says how long is left", async () => {
  const first = await cast(ilvane, { spell: "Mage Armor" });
  assert.equal(first.ok, true, first.error);
  assert.equal(used(ilvane, 1), 1);
  const second = await cast(ilvane, { spell: "Mage Armor", reason: "Ilvane wraps herself in the ward again" });
  assert.equal(second.ok, false);
  assert.match(second.error, /Mage Armor from Ilvane is still running on Ilvane \(about 8 hours left\)\. Nothing was cast or spent\./);
  assert.match(second.error, /It is cast again, its time started over, when the caster's player asks for it \(at the console: Cast it again\)\./);
  assert.equal(used(ilvane, 1), 1, "the second casting paid a slot");
});

await test("renew casts it again; another hero is a new casting", async () => {
  const other = await cast(ilvane, { spell: "Mage Armor", targetCharacterIds: [pip.id] });
  assert.equal(other.ok, true, other.error);
  assert.equal(used(ilvane, 1), 2);
  const again = await cast(ilvane, { spell: "Mage Armor", renew: true });
  assert.equal(again.ok, true, again.error);
  assert.equal(used(ilvane, 1), 3);
});

await test("a recast the caster's own player asks for goes through with no renew", async () => {
  world.say("player", "The ward is fraying. I cast Mage Armor on Pip again before we go in.", ilvane);
  const before = used(ilvane, 1);
  const out = await cast(ilvane, { spell: "Mage Armor", targetCharacterIds: [pip.id] });
  assert.equal(out.ok, true, out.error);
  assert.equal(used(ilvane, 1), before + 1);
  // Somebody else's words ask nothing of Ilvane's slots.
  world.say("dm", "The ward settles over Pip.");
  world.say("player", "Pip wants Mage Armor again, please!", pip);
  const refused = await cast(ilvane, { spell: "Mage Armor", targetCharacterIds: [pip.id] });
  assert.equal(refused.ok, false);
  assert.equal(used(ilvane, 1), before + 1);
});

await test("a cantrip is not refused: Guidance again costs nothing", async () => {
  const one = await cast(tobin, { spell: "Guidance", targetCharacterIds: [pip.id] });
  assert.equal(one.ok, true, one.error);
  const two = await cast(tobin, { spell: "Guidance", targetCharacterIds: [pip.id] });
  assert.equal(two.ok, true, two.error);
});

finish();
