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

const { test: inSuite, finish } = suite("test-enforce-tracked-opponent");
// Each case is a question of its own: the same one asked again is answered
// with the first roll (test-question-asked-again.mjs).
const { setCheckMemory } = await import("../src/lib/db/check-memory.ts");
const test = (name, run) =>
  inSuite(name, () => {
    setCheckMemory(world.campaignId, []);
    return run();
  });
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
  assert.match(rolled.result.contest, /^Marla Ashcombe rolled Deception \d+; the character must beat it: on a tie they cannot tell\.$/);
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

// ---- #25: what a tie tells, and who there is to see through ----

const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { normalizeStoryArc } = await import("../src/lib/dm/arc-logic.ts");
const { setStoryArc } = await import("../src/lib/db/campaigns.ts");
const relationships = await import("../src/lib/db/relationships.ts");
const { getNpcByName } = await import("../src/lib/db/npcs.ts");
const passives = await import("../src/lib/dm/check-tools.ts");

// The storyteller's own call, through the turn loop's dispatch.
async function ai(name, args) {
  world.say("player", "I watch their face while they answer.", pip);
  const turn = createDmTurn(world.campaignId, []);
  const sheets = world.sheets();
  return dispatchAdjudication(name, JSON.stringify(args), { campaign: world.campaign(), turn, sheets, sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])), realDiceUserIds: new Set(), aiCall: true });
}
const read = (who, more = {}) => ai("request_roll", { kind: "skill_check", skill: "insight", characterId: pip.id, againstMonster: who, reason: "whether they mean what they say", ...more });
// The d20 that makes Pip's Insight this total, and a person's Deception that one.
const insight = (total) => total - 1;
const deception = (who, total) => total - trackedOpponent(world.campaign(), who).stats.skills.deception;

await world.invoke("set_npc", { name: "Muriella Vance", attitude: "friendly", gender: "Female", trait: "keeps the lamp at the Candlewick" });
setStoryArc(world.campaignId, normalizeStoryArc({
  version: 3,
  premise: "The ledger is a list of the drowned.",
  beats: [{ text: "Find the ledger", status: "pending", act: 1 }, { text: "Read it", status: "pending", act: 1 }],
  acts: 1, finale: "", saga: null, events: [], subArcs: [], worldArcs: [], updatedAt: "2026-10-23T00:00:00.000Z",
  cast: [{ id: "np1", name: "Muriella Vance", role: "the lamp keeper", agenda: "sell the party's road to the customs men", stance: "ally", status: "active" }],
}));
assert.equal(world.campaign().storyArc?.cast?.[0]?.name, "Muriella Vance", "the plan holds her");

await test("#25: Insight that ties a liar's Deception tells the hero nothing; one more sees through it.", async () => {
  world.dice(deception("Muriella Vance", 10), insight(10));
  const tied = await read("Muriella Vance");
  world.clearDice();
  assert.match(tied.contest, /^Muriella Vance rolled Deception 10; the character must beat it: on a tie they cannot tell\.$/);
  assert.equal(tied.total, 10, JSON.stringify(tied));
  assert.equal(tied.dc, 11);
  assert.equal(tied.success, false);
  assert.match(tied.means, /cannot read this person/);
  setCheckMemory(world.campaignId, []);
  world.dice(deception("Muriella Vance", 10), insight(11));
  const beaten = await read("Muriella Vance");
  world.clearDice();
  assert.equal(beaten.success, true, JSON.stringify(beaten));
});

await test("#25: someone with nothing on record to hide is read against a plain DC, which a total that meets it makes; the answer says how to call them a liar.", async () => {
  world.dice(insight(15));
  const plain = await read("Sergeant Holt");
  world.clearDice();
  assert.equal(plain.contest, undefined, "nobody rolled Deception");
  assert.deepEqual([plain.dc, plain.total, plain.success], [15, 15, true], "a total that meets a fixed DC succeeds");
  assert.match(plain.againstNote, /^Nothing on record says Sergeant Holt hides anything, so this was read against DC 15, with no Deception rolled\. If they are lying now, send contestSkill "deception"\.$/);
  const easy = await read("Sergeant Holt", { difficulty: "easy" });
  assert.equal(easy.dc <= 10, true, "the difficulty sent is the one used");
});

await test("#25: the same person lies once the storyteller says so, or while an act of theirs is running.", async () => {
  assert.match((await read("Sergeant Holt", { contestSkill: "deception" })).contest, /^Sergeant Holt rolled Deception/);
  const pair = relationships.ensureRelationship({ campaignId: world.campaignId, characterId: pip.id, characterName: pip.name, subjectKind: "npc", subjectId: getNpcByName(world.campaignId, "Sergeant Holt").id, subjectName: "Sergeant Holt" });
  relationships.patchRelationship(pair.id, { pretense: { motive: "paid to watch them", shown: 20, started: "2026-10-23T00:00:00.000Z", exposedTo: [], revealed: false } });
  setCheckMemory(world.campaignId, []);
  assert.match((await read("Sergeant Holt")).contest, /^Sergeant Holt rolled Deception/);
});

await test("#25: a lie whose Deception meets a passive Insight holds, and one under it is noticed.", async () => {
  const passive = passives.passiveScore(world.campaign(), world.sheet(pip.id), "insight");
  const notice = async (total) => {
    world.dice(deception("Muriella Vance", total));
    const out = await ai("check_notice", { sense: "insight", againstMonster: "Muriella Vance", characterIds: [pip.id], reason: "she says she told nobody" });
    world.clearDice();
    return out;
  };
  const met = await notice(passive);
  assert.equal(met.anyNoticed, false, JSON.stringify(met));
  assert.match(met.contest, /a tie tells them nothing, so the DC is/);
  assert.equal((await notice(passive - 1)).anyNoticed, true);
});

await finish();
