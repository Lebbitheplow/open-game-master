// A roll is never answered with a bare number when the server can say what it
// means, nor sent back for something the server can read itself (arc run
// 2026-12-28, #17 and #76).
//   - a difficulty sent with a search, a pet's check or a hero's is judged,
//     and one sent with none is read against the ladder;
//   - a check with no sense named is made by the light the roller stands in;
//   - a contest against someone nobody knows is rolled against a difficulty;
//   - a group check with no difficulty is moderate; a missing roller the
//     reason names is that hero; "Multiattack" is the creature's action.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-verdicts");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const { pendingRollAnswer } = await import("../src/lib/dm/turn-roll-answers.ts");

const { ADVANTAGE_FIELD } = await import("../src/lib/dm/roll-args.ts");

const ode = world.addHero({ name: "Ode Marrash", class: "warlock", level: 5, abilities: { wis: 10, int: 10, cha: 16 }, proficiencies: TRAINED });
const wren = world.addHero({ name: "Wren Halloway", class: "druid", level: 5, abilities: { wis: 16, dex: 14 } });

const model = await fakeModel();
model.pointAt(world);
let turnNo = 0;
async function answersTo(calls, who = ode) {
  turnNo += 1;
  model.script([reply({ calls: calls.map(([name, args]) => call(name, args)) }), reply({ text: `Take ${turnNo}. The dust hangs in the lamplight and the old lamp burns on.` })]);
  model.claims([]);
  await model.turn(world, `I search the yard, sneak past the sentry and talk him round. (${turnNo})`, who.id, who.userId);
  return model.results(model.requests[1]).map((entry) => entry.result);
}

await test("a search with a difficulty says whether it was met and what a miss means", async () => {
  world.dice(9);
  const [missed] = await answersTo([["take_action", { characterId: ode.id, action: "search", skill: "perception", difficulty: "hard", reason: "the false panel in the wall" }]]);
  world.clearDice();
  assert.equal(missed.dc, 20);
  assert.equal(missed.success, false);
  assert.match(missed.means, /they find nothing, which is not the same as nothing being there/);
  assert.match(missed.note, /against DC 20, not met/);
  world.dice(20);
  const [met] = await answersTo([["take_action", { characterId: ode.id, action: "search", skill: "perception", difficulty: "easy", reason: "tracks by the gate" }]]);
  world.clearDice();
  assert.equal(met.success, true);
  assert.match(met.means, /^A success: they find something\. State outright what it is and where/);
});

await test("a search with no difficulty is judged at moderate, set before the dice", async () => {
  world.dice(12);
  const [out] = await answersTo([["take_action", { characterId: ode.id, action: "search", skill: "investigation", reason: "the desk" }]]);
  world.clearDice();
  assert.equal(out.dc, 15);
  assert.equal(typeof out.success, "boolean");
  assert.match(out.difficultyNote, /judged at moderate \(DC 15\)/);
});

await test("a card dealt with no DC before every check had one is read against the ladder; one with a difficulty is not", () => {
  const roll = { total: 13, breakdown: { terms: [] } };
  const pending = { campaignId: world.campaignId, characterId: ode.id, kind: "skill_check", dc: null, reason: "the desk", parts: null, detail: "", turnId: "t", status: "submitted" };
  assert.match(pendingRollAnswer(pending, roll).ladder, /13 meets easy \(DC 10\) and falls short of moderate \(DC 15\)/);
  assert.equal(pendingRollAnswer({ ...pending, dc: 12 }, roll).ladder, undefined);
  assert.equal(pendingRollAnswer({ ...pending, kind: "saving_throw" }, roll).ladder, undefined);
});

await test("in the dark a check that names no sense is made by ear, and in dim light by sight at disadvantage", async () => {
  await world.invoke("move_party", { name: "The Cut Passage", scene: "dungeon", visionClear: false, layoutDescription: "A flooded cut running into the dark." });
  world.dice(14, 14);
  const [dark] = await answersTo([["request_roll", { kind: "skill_check", skill: "perception", characterId: ode.id, difficulty: "easy", reason: "listening and peering down the cut" }]]);
  world.clearDice();
  assert.equal(dark.error, undefined, dark.error);
  assert.equal(dark.success, true);
  assert.match(dark.senseNote, /Ode Marrash stands in darkness .* rolled by hearing and touch/);
  const [group] = await answersTo([["group_check", { skill: "perception", difficulty: "easy", reason: "all of them watch the water" }]]);
  assert.equal(group.error, undefined, group.error);
  assert.equal(group.senseNotes.length, 2);
  assert.ok(group.results.every((entry) => entry.total > 0), "in the dark the group's check failed with no roll");
  const [said] = await answersTo([["request_roll", { kind: "skill_check", skill: "perception", characterId: ode.id, difficulty: "easy", by: "hearing", reason: "listening down the cut" }]]);
  assert.equal(said.senseNote, undefined);
});

await test("a contest against someone nobody knows is judged by the difficulty sent, or at moderate, and says so", async () => {
  const [plain] = await answersTo([["request_roll", { kind: "skill_check", skill: "deception", characterId: ode.id, againstMonster: "garrison sentry", about: "lies", reason: "Ode talks the gate pair into looking the wrong way" }]]);
  assert.equal(plain.error, undefined, plain.error);
  assert.equal(plain.dc, 15);
  assert.match(plain.againstNote, /Nobody known is called "garrison sentry".*moderate, DC 15/);
  const [sent] = await answersTo([["request_roll", { kind: "skill_check", skill: "stealth", characterId: ode.id, againstMonster: "the watchers on the dune line", difficulty: "hard", reason: "Ode goes flat along the dune line" }]]);
  assert.equal(sent.dc, 20);
  const asked = await world.invoke("request_roll", { kind: "skill_check", skill: "deception", characterId: ode.id, againstMonster: "garrison sentry" });
  assert.match(asked.error, /neither a creature the bestiary knows/, "a person at the console is still asked who they meant");
});

await test("a group check with no difficulty is moderate and says so", async () => {
  const [out] = await answersTo([["group_check", { skill: "stealth", reason: "following the boot prints down the tunnel" }]]);
  assert.equal(out.error, undefined, out.error);
  assert.equal(out.dc, 15);
  assert.match(out.difficultyNote, /No difficulty was sent/);
});

await test("a missing roller the reason names is that hero; two names are not guessed between", async () => {
  const [one] = await answersTo([["request_roll", { kind: "skill_check", skill: "insight", difficulty: "easy", reason: "Wren asks whether opening the jars would end the keepers" }]]);
  assert.equal(one.error, undefined, one.error);
  assert.match(one.rollerNote, /rolled for Wren Halloway/);
  const [two] = await answersTo([["request_roll", { kind: "skill_check", skill: "insight", difficulty: "easy", reason: "Wren and Ode weigh the answer" }]]);
  assert.match(two.error, /characterId is missing/);
});

await test('"Multiattack" is the creature\'s whole action, and a source written as the advantage claims nothing', async () => {
  const kit = await combatKit(world);
  await kit.fight(1, { heroFaces: { [ode.id]: 2, [wren.id]: 1 }, enemyFace: 19 });
  const [foe] = world.enemies();
  kit.place(ode.id, 5, 5);
  kit.place(foe.id, 5, 6);
  const out = await world.invoke("enemy_attack", { enemyId: foe.id, targetCharacterId: ode.id, attack: "Multiattack" });
  assert.equal(out.error, undefined, out.error);
  assert.equal(ADVANTAGE_FIELD.parse("other"), "none");
  assert.equal(ADVANTAGE_FIELD.parse("disadvantage"), "disadvantage");
  assert.equal(ADVANTAGE_FIELD.safeParse("sideways").success, false);
  const wrong = await world.invoke("enemy_attack", { enemyId: foe.id, targetCharacterId: ode.id, attack: "Tail Lash" });
  assert.match(wrong.error ?? "", /has no attack called|already|turn/);
});

model.close();
world.close();
finish();
