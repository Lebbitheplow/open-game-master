// A check against someone the story tracks is rolled against that person,
// with or without a stat block of their own (arc run 2026-12-26, #41).
//
// "Insight against Marla" was refused four times in one campaign ("No stat
// block ... name a monster"), the GM guessed "commoner" or "spy" to get a
// roll at all, and check_notice took the same name with no trouble: the two
// tools disagreed about one person.
//   - request_roll's againstMonster takes a tracked person's name, in every
//     skill a contest pairs, and so does check_notice for any sense;
//   - a person with no stat block is a commoner, or their role's block where
//     the bestiary has one, with the Deception their nature gives in both
//     tools;
//   - a name that is neither a creature nor a person is refused with who it
//     could be.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-tracked-opponent");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const { trackedOpponent, unknownOpponent } = await import("../src/lib/dm/tracked-opponent.ts");
const { npcDeceiver } = await import("../src/lib/dm/scheme-tools.ts");
const { contestOpponent } = await import("../src/lib/dm/roll-gates.ts");
const { resolveMonster } = await import("../src/lib/bestiary/index.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");

const pip = world.addHero({ name: "Pip Tansy", class: "rogue", level: 3, abilities: { dex: 16, wis: 12 } });
await world.invoke("set_npc", { name: "Marla Ashcombe", attitude: "indifferent", gender: "Female", trait: "an apothecary who counts every coin" });
await world.invoke("set_npc", { name: "Sergeant Holt", attitude: "indifferent", gender: "Male" });
getDatabase().prepare(`UPDATE npcs SET role = 'guard' WHERE campaign_id = ? AND name = 'Sergeant Holt'`).run(world.campaignId);

const commoner = resolveMonster("commoner", world.campaign().gameSettings).stats;
const guard = resolveMonster("guard", world.campaign().gameSettings).stats;

await test("A tracked person with no stat block is an ordinary person: a commoner's numbers, or their role's where the bestiary has that block.", () => {
  const marla = trackedOpponent(world.campaign(), "Marla Ashcombe");
  assert.equal(marla.name, "Marla Ashcombe");
  assert.deepEqual(marla.stats.abilities, commoner.abilities);
  assert.ok(typeof marla.stats.skills.deception === "number");
  const holt = trackedOpponent(world.campaign(), "Sergeant Holt");
  assert.deepEqual(holt.stats.abilities, guard.abilities);
  // A block may list no skills at all (the built-in bestiary's guard, with
  // no content pack installed): then the sergeant has none from it either.
  assert.equal(holt.stats.skills.perception, guard.skills?.perception);
  assert.equal(trackedOpponent(world.campaign(), "Nobody At All"), null);
});

await test("Both tools ask the one resolver, so the same person lies equally well to either.", () => {
  const forNotice = npcDeceiver(world.campaign(), "Marla Ashcombe", world.sheets());
  const forRoll = contestOpponent(world.campaign(), { monster: "Marla Ashcombe" });
  assert.equal(forRoll.stats.skills.deception, forNotice.stats.skills.deception);
  // A bestiary name still means the bestiary's creature.
  assert.equal(contestOpponent(world.campaign(), { monster: "guard" }).name, "Guard");
});

await test("F27: request_roll Insight against a tracked person rolls her Deception, where it used to be refused for want of a stat block.", async () => {
  world.dice([12, 9]);
  const rolled = await world.invoke("request_roll", { kind: "skill_check", skill: "insight", characterId: pip.id, againstMonster: "Marla Ashcombe", reason: "Pip reads Marla's face" });
  world.clearDice();
  assert.equal(rolled.ok, true, JSON.stringify(rolled));
  assert.match(rolled.result.contest, /^Marla Ashcombe rolled Deception \d+; a tie goes to the character\.$/);
  assert.equal(typeof rolled.result.success, "boolean");
});

await test("Every pairing a contest knows works against a tracked person: sneaking past them, and lying to them.", async () => {
  world.dice([12, 9]);
  const sneak = await world.invoke("request_roll", { kind: "skill_check", skill: "stealth", characterId: pip.id, againstMonster: "Sergeant Holt", reason: "Pip slips past the sergeant" });
  world.clearDice();
  assert.match(sneak.result.contest, /^Sergeant Holt rolled Perception \d+/);
  world.dice([12, 9]);
  const lie = await world.invoke("request_roll", { kind: "skill_check", skill: "deception", characterId: pip.id, againstMonster: "Marla Ashcombe", reason: "Pip swears the vial was cracked when he bought it" });
  world.clearDice();
  assert.match(lie.result.contest, /^Marla Ashcombe rolled Insight \d+/);
});

await test("check_notice takes a tracked person for any sense, not for Insight alone.", async () => {
  world.dice([10]);
  const hidden = await world.invoke("check_notice", { sense: "perception", by: "sight", light: "bright", againstMonster: "Sergeant Holt", reason: "the sergeant waits behind the door" });
  world.clearDice();
  assert.equal(hidden.ok, true, JSON.stringify(hidden));
  assert.match(hidden.result.contest, /^Sergeant Holt rolled Stealth \d+/);
  world.dice([10]);
  const lying = await world.invoke("check_notice", { sense: "insight", againstMonster: "Marla Ashcombe", reason: "Marla says she never saw the ring" });
  world.clearDice();
  assert.match(lying.result.contest, /^Marla Ashcombe rolled Deception \d+/);
});

await test("A name that is neither a creature nor a tracked person is refused with who it could be and what to send.", async () => {
  const refused = await world.invoke("request_roll", { kind: "skill_check", skill: "insight", characterId: pip.id, againstMonster: "Marla Ashcomb", reason: "a misspelt name" });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /"Marla Ashcomb" is neither a creature the bestiary knows nor anyone tracked here\./);
  assert.match(refused.error, /Marla Ashcombe/);
  assert.match(refused.error, /a commoner, guard, noble or spy for a person/);
  assert.equal(unknownOpponent(world.campaign(), "The Wardenless").retry, true);
});

await finish();
