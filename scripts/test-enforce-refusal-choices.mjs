// A refusal a small model can act on (audit 2026-12-06, A4). Issue 1226's
// Stealth check was sent with no characterId, answered "needs a valid
// characterId", and sent back unchanged until the turn ran out; PR #1230
// listed the party in that one refusal. These are the others the audit found
// that named no choice though the list is short and the server holds it: a
// character or an enemy left out or named inexactly on the commonest calls of
// a fight. Each call goes through the turn loop's own door, as a model's
// does, and its refusal must name who there is, by name and id.
//   - a call whose tool requires characterId, sent without one: the party,
//     and in a fight whose turn it is (pc_attack, end_turn, social_check);
//   - an enemy left out or named by a word of its name: the enemies standing
//     (pc_attack, take_action shove, grapple and help, cast_at_enemy,
//     set_effect);
//   - a character named inexactly: the party (send_whisper, set_effect,
//     help's ally);
//   - a skill written as the SRD writes it, "Wisdom (Perception)", is read as
//     that skill and rolled, by request_roll and by group_check.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { cleric } from "./lib/enforce-spells.mjs";

const { test, finish } = suite("test-enforce-refusal-choices");
const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: true } });
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { normalizeSkill } = await import("../src/lib/dm/arg-coerce.ts");
const { unknownRef } = await import("../src/lib/dm/tool-errors.ts");

const bram = world.addHero({
  name: "Bram",
  class: "fighter",
  level: 3,
  abilities: { str: 16, dex: 12, wis: 10 },
  proficiencies: TRAINED,
  equipment: [{ name: "Longsword", qty: 1 }],
});
const mira = world.addHero({ name: "Mira", ...cleric(3) });

const model = await fakeModel();
model.pointAt(world);

// One turn whose first reply makes these calls: the answer each one got.
let turnNo = 0;
async function answersTo(calls, who = bram) {
  turnNo += 1;
  model.script([reply({ calls: calls.map(([name, args]) => call(name, args)) }), reply({ text: `Nothing comes of it, take ${turnNo}. The dust hangs in the lamplight and nobody speaks.` })]);
  model.claims([]);
  await model.turn(world, `I look around. (${turnNo})`, who.id, who.userId);
  return model.results(model.requests[1]).map((entry) => entry.result);
}

const lists = (records) => (error) => records.every((record) => error.includes(`${record.name} (${record.id})`));
const party = lists([bram, mira]);
const enemies = () => lists(world.enemies().map((enemy) => ({ id: enemy.id, name: enemy.displayName })));
// One or two sentences and the list: a refusal a 20B model reads to the end.
const SHORT = 420;
function refusedWith(result, listed, label) {
  assert.equal(typeof result?.error, "string", `${label} was not refused: ${JSON.stringify(result).slice(0, 200)}`);
  assert.equal(result.retry, true, `${label} is a mistake in the call, to send again: ${result.error}`);
  assert.ok(listed(result.error), `${label} names no choice: ${result.error}`);
  assert.ok(result.error.length <= SHORT, `${label} runs to ${result.error.length} characters: ${result.error}`);
}

// ---- the logic ----

await test("A reference left out is said to be missing, with who there is; one that names nobody is quoted.", () => {
  const records = [{ id: "e1", name: "Goblin 1" }];
  assert.equal(unknownRef("targetEnemyId", undefined, records).error, "targetEnemyId is missing. Use one of: Goblin 1 (e1).");
  assert.equal(unknownRef("targetEnemyId", "  ", records).error, "targetEnemyId is missing. Use one of: Goblin 1 (e1).");
  assert.equal(unknownRef("targetEnemyId", "goblin", records).error, 'Unknown targetEnemyId "goblin". Use one of: Goblin 1 (e1).');
});

await test("A skill written with its ability, as the SRD writes a check, is the skill in the brackets; anything else is left as sent.", () => {
  assert.equal(normalizeSkill("Wisdom (Perception)"), "Perception");
  assert.equal(normalizeSkill("dexterity (sleight of hand)"), "sleight of hand");
  assert.equal(normalizeSkill("DEX (Stealth)"), "Stealth");
  assert.equal(normalizeSkill("stealth"), "stealth");
  assert.equal(normalizeSkill("Sleight of Hand"), "Sleight of Hand");
  assert.equal(normalizeSkill("Lore (Dwarven)"), "Lore (Dwarven)");
  assert.equal(normalizeSkill(undefined), undefined);
});

// ---- out of a fight ----

await test("Out of a fight: social_check and set_effect with no character, and send_whisper to a name nobody has, are answered with the party.", async () => {
  const [social, effect, whisper] = await answersTo([
    ["social_check", { npc: "Old Tam", approach: "persuade" }],
    ["set_effect", { name: "Blessed", modifiers: [{ field: "attack", mode: "add", value: 1 }] }],
    ["send_whisper", { characterIds: ["Brom"], message: "You notice a draft." }],
  ]);
  refusedWith(social, party, "social_check with no characterId");
  refusedWith(effect, party, "set_effect with no id");
  refusedWith(whisper, party, "send_whisper to Brom");
});

await test("request_roll with skill \"Wisdom (Perception)\" rolls Perception.", async () => {
  const known = new Set(listRecentRolls(world.campaignId, 500).map((roll) => roll.id));
  world.dice(11);
  const [rolled] = await answersTo([["request_roll", { kind: "skill_check", skill: "Wisdom (Perception)", characterId: bram.id, difficulty: "moderate", reason: "the alley" }]]);
  world.clearDice();
  assert.equal(rolled.error, undefined, `the check was refused: ${rolled.error}`);
  const made = listRecentRolls(world.campaignId, 500).filter((roll) => !known.has(roll.id));
  assert.equal(made.length, 1);
  assert.match(JSON.stringify(made[0]), /perception/i);
});

await test("group_check with skill \"Wisdom (Perception)\" rolls Perception for each of the party, where it failed them all on a total of 0.", async () => {
  world.dice(12, 13);
  const [group] = await answersTo([["group_check", { skill: "Wisdom (Perception)", difficulty: "easy", reason: "the alley" }]]);
  world.clearDice();
  assert.equal(group.error, undefined, `the group check was refused: ${group.error}`);
  assert.deepEqual(group.results.map((entry) => entry.name).sort(), ["Bram", "Mira"]);
  for (const entry of group.results) {
    assert.ok(entry.total >= 10, `${entry.name}'s Perception was not rolled: ${JSON.stringify(entry)}`);
  }
});

// ---- in a fight, on Bram's turn ----

await world.beginFight([{ monster: "goblin", count: 2 }]);
const [goblin] = world.enemies();

await test("In a fight: pc_attack with no target is answered with the enemies standing; with no character, with the party and whose turn it is.", async () => {
  const [noTarget, noCharacter] = await answersTo([
    ["pc_attack", { characterId: bram.id, attacks: [{ weapon: "Longsword" }] }],
    ["pc_attack", { attacks: [{ targetEnemyId: goblin.id, weapon: "Longsword" }] }],
  ]);
  refusedWith(noTarget, enemies(), "pc_attack with no targetEnemyId");
  refusedWith(noCharacter, party, "pc_attack with no characterId");
  assert.match(noCharacter.error, /Bram's turn/);
});

await test("end_turn with no character names whose turn it is, with their id.", async () => {
  const [ended] = await answersTo([["end_turn", {}]]);
  refusedWith(ended, lists([bram]), "end_turn {}");
  assert.match(ended.error, /Bram's turn/);
  assert.equal(world.encounter().order[world.encounter().turnIndex].name, "Bram", "the refused end_turn ended the turn");
});

await test("Shove, grapple and help with an enemy left out or named by a word are answered with the enemies standing, and help with no ally with the others of the party.", async () => {
  const [shove, grapple, helpAlone, helpFoe] = await answersTo([
    ["take_action", { characterId: bram.id, action: "shove" }],
    ["take_action", { characterId: bram.id, action: "grapple", targetEnemyId: "goblin" }],
    ["take_action", { characterId: bram.id, action: "help" }],
    ["take_action", { characterId: bram.id, action: "help", targetCharacterId: mira.id, targetEnemyId: "goblin" }],
  ]);
  refusedWith(shove, enemies(), "shove with no target");
  refusedWith(grapple, enemies(), 'grapple at "goblin"');
  refusedWith(helpAlone, lists([mira]), "help with no ally");
  assert.ok(!helpAlone.error.includes(bram.id), `help offers the helper as their own ally: ${helpAlone.error}`);
  refusedWith(helpFoe, enemies(), 'help against "goblin"');
});

await test("cast_at_enemy with an empty targets list and set_effect on an enemy named by a word are answered with the enemies standing.", async () => {
  const [cast, effect] = await answersTo(
    [
      ["cast_at_enemy", { characterId: mira.id, spell: "Sacred Flame", targets: [] }],
      ["set_effect", { enemyId: "goblin", name: "Marked", modifiers: [{ field: "ac", mode: "add", value: -1 }] }],
    ],
    mira,
  );
  refusedWith(cast, enemies(), "cast_at_enemy with no targets");
  refusedWith(effect, enemies(), 'set_effect on "goblin"');
});

// Play test 2026-12-20 (L#10): Qwen3.6-35B copied Goblin 2's id with one of
// its blocks left out, was refused, and told the attack as never made.
await test("An enemy's id copied with one block left out is that enemy; an id that lost part of a block, or another's id, is still refused.", async () => {
  const [, second] = world.enemies();
  const blocks = second.id.split("-");
  assert.equal(blocks.length, 5, `enemy ids are uuids here: ${second.id}`);
  const dropped = [...blocks.slice(0, 3), blocks[4]].join("-");
  const kit = await combatKit(world);
  kit.giveTurn(bram.id);
  kit.place(bram.id, 5, 5);
  kit.place(second.id, 5, 6);
  kit.setEnemy(second.id, { maxHp: 400 });
  world.dice(15, 4);
  const [hit] = await answersTo([["pc_attack", { characterId: bram.id, attacks: [{ targetEnemyId: dropped, weapon: "Longsword" }] }]]);
  world.clearDice();
  assert.equal(hit.error, undefined, `the attack on ${dropped} was refused: ${hit.error}`);
  kit.giveTurn(bram.id);
  const cut = [...blocks.slice(0, 3), blocks[3].slice(0, 2), blocks[4]].join("-");
  const wrong = [...blocks.slice(0, 3), blocks[4].replace(/.$/, (last) => (last === "0" ? "1" : "0"))].join("-");
  const [refusedCut, refusedWrong] = await answersTo([
    ["pc_attack", { characterId: bram.id, attacks: [{ targetEnemyId: cut, weapon: "Longsword" }] }],
    ["pc_attack", { characterId: bram.id, attacks: [{ targetEnemyId: wrong, weapon: "Longsword" }] }],
  ]);
  refusedWith(refusedCut, enemies(), "pc_attack at an id with part of a block cut");
  refusedWith(refusedWrong, enemies(), "pc_attack at an id with a block dropped and a letter changed");
});

model.close();
world.close();
finish();
