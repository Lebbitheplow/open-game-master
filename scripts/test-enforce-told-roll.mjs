// A roll the turn already made is never asked again from the words that tell
// it (issue 1193). A player tried to read an NPC's motive at a German table:
// the narrator asked one Insight check, and the turn showed that check, a
// Wisdom save nobody asked for and a second Insight check. The claims reader
// read the reply that told the Insight result as asking for a roll, and the
// turn loop rolled what it read (src/lib/dm/rolls.ts rollAsksFromClaims);
// gpt-oss-20b did so at temperature 0, in German and in English, with the
// outcome check on or off.
//   - an ask for the same roll of the same character as one the turn made,
//     or whose words hold that roll's total, rolls nothing, and the telling
//     of the result stays in the story;
//   - a roll the narration asks for in words that the turn has not made
//     still rolls, after another one;
//   - what the turn made is read from its calls: a request_roll, a roll
//     that waited on its player and landed, each character a group_check
//     rolled, and never a refused call;
//   - and from the rolls the turn recorded, so a roll made inside any other
//     tool counts (audit 2026-12-06, E1): social_check's Persuasion and the
//     save set_condition rolls were each told, read as an ask, and rolled a
//     second time, the character left poisoned beside a card of a save made.
//   - a result the prompt lists among the recent rolls, told again by the
//     next turn's reply, is no ask either (E2): last turn's Insight 5, told
//     as "With a 5 on her Insight check", rolled Insight again. Only the told
//     total counts for those: a fresh attempt asked in words still rolls.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { TRAINED } from "./lib/enforce-combat.mjs";

const { test: inSuite, finish } = suite("test-enforce-told-roll");
// Each case is a question of its own: the same one asked again is answered
// with the first roll (test-question-asked-again.mjs).
const { setCheckMemory } = await import("../src/lib/db/check-memory.ts");
const test = (name, run) =>
  inSuite(name, () => {
    setCheckMemory(world.campaignId, []);
    return run();
  });
const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: true } });
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { madeRollsLine, rollAsksFromClaims, rollsMade, rollsRecorded } = await import("../src/lib/dm/rolls.ts");

// Wisdom 10 and no skill: the Insight total is the die's face.
const kaia = world.addHero({ name: "Kaia", class: "fighter", level: 1, abilities: { wis: 10 }, proficiencies: TRAINED });
const brom = world.addHero({ name: "Brom", class: "fighter", level: 1 });

const model = await fakeModel();
model.pointAt(world);

const rolled = () => listRecentRolls(world.campaignId, 500).length;
const insight = () => call("request_roll", { kind: "skill_check", skill: "insight", characterId: kaia.id, dc: 12, reason: "reading the captain's motive" });
const ask = (fields) => ({ kind: "roll_ask", character: kaia.id, ...fields });

// ---- the turn loop ----

await test("The reply that tells the Insight result is read as a Wisdom save and an Insight check: neither is rolled, and the result it tells reaches the table.", async () => {
  const told = "Her Wisdom (Insight) check comes up 5: his face gives nothing away.";
  model.script([
    reply({ calls: [insight()] }),
    reply({ text: `Kaia studies the captain as he speaks. ${told}` }),
    reply({ text: "The captain turns away to pour himself more wine." }),
  ]);
  model.claims([[ask({ check: "save", ability: "wis", quote: told }), ask({ check: "skill", skill: "insight", quote: "Her Wisdom (Insight) check" })]]);
  const before = rolled();
  world.dice(5);
  const dm = await model.turn(world, "I try to read his motive.", kaia.id, kaia.userId);
  world.clearDice();
  const [answer] = model.results(model.requests[1]);
  assert.equal(answer.result.total, 5, "the Insight check was not the die's face");
  assert.equal(rolled() - before, 1, "a roll the turn already made was rolled again");
  assert.equal(model.served(), 2, "the turn asked the model again after the telling");
  assert.ok(dm?.content.includes("comes up 5"), `the telling of the result was dropped: ${dm?.content}`);
});

await test("A roll the narration asks for in words that the turn has not made still rolls after another one: a Wisdom save asked with its own DC after the Insight check.", async () => {
  const asked = "Kaia, make a Wisdom saving throw, DC 13.";
  model.script([
    reply({ calls: [insight()] }),
    reply({ text: `The captain's eyes flash, and a word of command hangs in the air. ${asked}` }),
    reply({ text: "The word slides off her like rain." }),
  ]);
  model.claims([[ask({ check: "save", ability: "wis", dc: 13, quote: asked })]]);
  const before = rolled();
  world.dice(5, 13);
  await model.turn(world, "I try to read his motive.", kaia.id, kaia.userId);
  world.clearDice();
  assert.equal(rolled() - before, 2, "the save the narration asked for was not rolled");
  assert.equal(model.served(), 3);
});

await test("A roll marker written beside the telling of a roll the turn made sends the model back with that roll named, so it is not thrown again.", async () => {
  const { WRITTEN_ROLL_CORRECTION } = await import("../src/lib/dm/turn.ts");
  model.script([
    reply({ calls: [insight()] }),
    reply({ text: "Kaia watches the captain closely [roll:insight]. His face is a mask." }),
    reply({ text: "Kaia watches the captain closely. His face is a mask; she cannot tell whether he lies." }),
  ]);
  model.claims([]);
  world.dice(5);
  await model.turn(world, "I try to read his motive.", kaia.id, kaia.userId);
  world.clearDice();
  const sent = model.requests[2]?.messages.at(-1)?.content ?? "";
  assert.ok(sent.startsWith(WRITTEN_ROLL_CORRECTION), `the model was not told its written roll rolled nothing: ${sent}`);
  assert.ok(sent.endsWith("The rolls this turn already made stand and are never rolled again: Kaia's Insight check (5)."), `the roll the turn made was not named: ${sent}`);
});

await test("A Persuasion check rolled inside social_check, then told: the telling is read as a Persuasion ask and rolls nothing more.", async () => {
  const told = "Kaia's Charisma (Persuasion) check comes up 7: the captain shakes his head.";
  model.script([
    reply({ calls: [call("set_npc", { name: "Captain Vane", attitude: "indifferent" })] }),
    reply({ calls: [call("social_check", { characterId: kaia.id, npc: "Captain Vane", approach: "persuade", reason: "letting them through the gate" })] }),
    reply({ text: `Kaia makes her case at the gate. ${told}` }),
    reply({ text: "The captain waves the next cart forward." }),
  ]);
  model.claims([[ask({ check: "skill", skill: "persuasion", quote: told })]]);
  const before = rolled();
  world.dice(7, 15);
  const dm = await model.turn(world, "I try to talk the captain into letting us through.", kaia.id, kaia.userId);
  world.clearDice();
  assert.equal(rolled() - before, 1, "the Persuasion check social_check rolled was rolled again from its telling");
  assert.equal(model.served(), 3, "the turn asked the model again after the telling");
  assert.ok(dm?.content.includes("comes up 7"), `the telling of the result was dropped: ${dm?.content}`);
});

await test("A save rolled inside set_condition, then told: the telling is read as a Constitution save ask and rolls nothing more, so the card and the sheet agree.", async () => {
  const told = "Kaia's Constitution saving throw comes up 6, and the venom takes hold.";
  model.script([
    reply({ calls: [call("set_condition", { characterId: kaia.id, condition: "poisoned", saveAbility: "con", saveDc: 12, reason: "the needle trap's venom" })] }),
    reply({ text: `The needle bites her thumb. ${told}` }),
    reply({ text: "Her hand goes numb." }),
  ]);
  model.claims([[ask({ check: "save", ability: "con", quote: told })]]);
  const before = rolled();
  world.dice(6, 16);
  const dm = await model.turn(world, "I open the little chest.", kaia.id, kaia.userId);
  world.clearDice();
  assert.equal(rolled() - before, 1, "the save set_condition rolled was rolled again from its telling");
  assert.equal(model.served(), 2);
  assert.ok(world.sheet(kaia.id).conditions.some((entry) => /poisoned/i.test(typeof entry === "string" ? entry : entry.name)), "the failed save left no condition");
  assert.ok(dm?.content.includes("comes up 6"), `the telling of the result was dropped: ${dm?.content}`);
  world.patch(kaia.id, { conditions: [] });
});

await test("Last turn's Insight check, told again in this turn's first reply, is not rolled again; the same check asked afresh in words the turn after still rolls.", async () => {
  model.script([reply({ calls: [insight()] }), reply({ text: "Kaia studies the captain as he speaks, and his face gives nothing away." })]);
  model.claims([[]]);
  world.dice(5);
  await model.turn(world, "I try to read his motive.", kaia.id, kaia.userId);
  world.clearDice();
  const told = "With a 5 on her Insight check, Kaia still cannot tell whether he lies.";
  model.script([reply({ text: `${told} The captain turns back to his ledger.` }), reply({ text: "The captain says no more." })]);
  model.claims([[ask({ check: "skill", skill: "insight", quote: told })]]);
  const before = rolled();
  world.dice(14);
  const dm = await model.turn(world, "I wait and watch him a moment longer.", kaia.id, kaia.userId);
  world.clearDice();
  assert.equal(rolled() - before, 0, "last turn's roll, told again, was rolled again");
  assert.equal(model.served(), 1, "the turn asked the model again after the telling");
  assert.ok(dm?.content.includes("With a 5 on her Insight check"), `the telling was dropped: ${dm?.content}`);
  // A fresh attempt, asked in words: the recent roll is no reason to hold it.
  const asked = "Kaia, make another Insight check, DC 12.";
  model.script([reply({ text: `The captain glances up from the ledger. ${asked}` }), reply({ text: "This time she catches the flicker in his eye." })]);
  model.claims([[ask({ check: "skill", skill: "insight", dc: 12, quote: asked })]]);
  const again = rolled();
  world.dice(16);
  await model.turn(world, "I press him about the missing page.", kaia.id, kaia.userId);
  world.clearDice();
  assert.equal(rolled() - again, 1, "a fresh Insight check asked in words was not rolled");
});

// ---- what the turn made ----

const sheets = [kaia, brom];
const turnOf = (calls, results) => [
  { role: "assistant", content: "", tool_calls: calls.map((entry) => ({ id: entry.id, type: "function", function: { name: entry.name, arguments: JSON.stringify(entry.args) } })) },
  ...results.map(([id, result]) => ({ role: "tool", tool_call_id: id, content: JSON.stringify(result) })),
];

await test("What the turn made: a request_roll by id or name, a roll that waited and landed, each character of a group check, and never a refused call.", () => {
  const save = { id: "c1", name: "request_roll", args: { kind: "saving_throw", ability: "Wisdom", characterId: "Kaia" } };
  const parked = { id: "c2", name: "request_roll", args: { kind: "skill_check", skill: "Sleight of Hand", characterId: brom.id } };
  const refused = { id: "c3", name: "request_roll", args: { kind: "skill_check", skill: "perception", characterId: kaia.id } };
  const group = { id: "c4", name: "group_check", args: { skill: "stealth", difficulty: "moderate" } };
  const made = rollsMade(
    turnOf(
      [save, parked, refused, group],
      [
        ["c1", { ok: true, total: 9 }],
        ["c2", { ok: true, parked: true, note: "Waiting on Brom." }],
        ["c3", { error: "Kaia is unconscious.", refused: "rules" }],
        ["c4", { ok: true, passed: true, results: [{ name: "Kaia", total: 14, success: true }, { name: "Brom", total: 8, success: false }] }],
        // The parked roll's dice land, and the resumed turn answers its call.
        ["c2", { total: 17, dice: [] }],
      ],
    ),
    sheets,
  );
  assert.deepEqual(made, [
    { characterId: kaia.id, kind: "saving_throw", skill: null, ability: "wis", total: 9 },
    { characterId: brom.id, kind: "skill_check", skill: "sleight_of_hand", ability: null, total: 17 },
    { characterId: kaia.id, kind: "skill_check", skill: "stealth", ability: null, total: 14 },
    { characterId: brom.id, kind: "skill_check", skill: "stealth", ability: null, total: 8 },
  ]);
});

await test("What the turn recorded: each d20 roll a party character made, whatever tool rolled it, by its skill or its ability; never an attack, a damage roll, or a roll that is nobody's of the party.", () => {
  const row = (fields) => ({ characterId: kaia.id, detail: "", parts: null, ...fields });
  const made = rollsRecorded(
    [
      row({ kind: "skill_check", total: 7, parts: { used: { kind: "skill", key: "persuasion", name: "Persuasion" } } }),
      row({ kind: "saving_throw", total: 6, parts: { used: { kind: "ability", key: "con", name: "Constitution" } } }),
      row({ kind: "ability_check", total: 11, characterId: brom.id, parts: { used: { kind: "ability", key: "str", name: "Strength" } } }),
      row({ kind: "initiative", total: 14 }),
      row({ kind: "attack", total: 19 }),
      row({ kind: "damage", total: 8 }),
      // A foe's contest roll is nobody's of the party, and neither is a stranger's.
      row({ kind: "skill_check", total: 15, characterId: null, parts: { used: { kind: "skill", key: "athletics", name: "Athletics" } } }),
      row({ kind: "skill_check", total: 3, characterId: "someone-else", parts: { used: { kind: "skill", key: "stealth", name: "Stealth" } } }),
    ],
    sheets,
  );
  assert.deepEqual(made, [
    { characterId: kaia.id, kind: "skill_check", skill: "persuasion", ability: null, total: 7 },
    { characterId: kaia.id, kind: "saving_throw", skill: null, ability: "con", total: 6 },
    { characterId: brom.id, kind: "ability_check", skill: null, ability: "str", total: 11 },
    { characterId: kaia.id, kind: "initiative", skill: null, ability: null, total: 14 },
  ]);
});

await test("An ask repeats a roll made: the same kind with the same skill or ability, or a bare check of the ability the skill check used; a different roll, or the same for someone else, does not.", () => {
  const made = [{ characterId: kaia.id, kind: "skill_check", skill: "insight", ability: null, total: 5 }];
  const text = "Kaia, roll it. Brom, roll it.";
  const calls = (claims) => rollAsksFromClaims(text, claims, sheets, made).calls.map((entry) => JSON.parse(entry.rawArguments));
  assert.deepEqual(calls([ask({ check: "skill", skill: "insight", quote: "Kaia, roll it." })]), []);
  assert.deepEqual(calls([ask({ check: "ability", ability: "wis", quote: "Kaia, roll it." })]), [], "a Wisdom check is the Wisdom (Insight) check told loosely");
  assert.deepEqual(calls([ask({ check: "save", ability: "wis", quote: "Kaia, roll it." })]), [{ kind: "saving_throw", ability: "wis", characterId: kaia.id }]);
  assert.deepEqual(calls([ask({ check: "skill", skill: "perception", quote: "Kaia, roll it." })]), [{ kind: "skill_check", skill: "perception", characterId: kaia.id }]);
  assert.deepEqual(calls([ask({ character: brom.id, check: "skill", skill: "insight", quote: "Brom, roll it." })]), [{ kind: "skill_check", skill: "insight", characterId: brom.id }]);
  assert.deepEqual(calls([ask({ character: "all", check: "skill", skill: "insight", quote: "Kaia, roll it." })]), [{ kind: "skill_check", skill: "insight", characterId: brom.id }], "an ask of everyone rolls for who has not rolled it");
});

await test("Words that hold the character's total tell their roll, whatever the reader made of them; a DC that happens to match is still an ask, and the sentence of an ask that rolls nothing stays.", () => {
  const made = [{ characterId: kaia.id, kind: "skill_check", skill: "insight", ability: null, total: 13 }];
  const told = "Ihr Wurf auf Motiv erkennen (Weisheit) ergibt nur 13.";
  const asked = "Kaia, mach einen Weisheitsrettungswurf, SG 13.";
  const toldResult = rollAsksFromClaims(told, [ask({ check: "save", ability: "wis", quote: told })], sheets, made);
  assert.deepEqual(toldResult, { text: told, calls: [] });
  const askedResult = rollAsksFromClaims(asked, [ask({ check: "save", ability: "wis", dc: 13, quote: asked })], sheets, made);
  assert.equal(askedResult.calls.length, 1);
  assert.equal(askedResult.text, "");
  // Brom's own number is his: Kaia's 13 says nothing of it.
  const bromTold = rollAsksFromClaims("Brom rolls 13.", [ask({ character: brom.id, check: "skill", skill: "insight", quote: "Brom rolls 13." })], sheets, made);
  assert.equal(bromTold.calls.length, 1);
});

await test("A recent roll's total in the words tells that roll, whatever the reader made of them; the same roll asked with no total, or with the total only as its DC, is a fresh ask.", () => {
  const recent = [{ characterId: kaia.id, kind: "skill_check", skill: "insight", ability: null, total: 5 }];
  const told = "With a 5 on her Insight check, Kaia still cannot tell whether he lies.";
  assert.deepEqual(rollAsksFromClaims(told, [ask({ check: "skill", skill: "insight", quote: told })], sheets, [], recent), { text: told, calls: [] });
  assert.deepEqual(rollAsksFromClaims(told, [ask({ check: "save", ability: "wis", quote: told })], sheets, [], recent), { text: told, calls: [] });
  const fresh = "Kaia, make an Insight check.";
  assert.equal(rollAsksFromClaims(fresh, [ask({ check: "skill", skill: "insight", quote: fresh })], sheets, [], recent).calls.length, 1, "the same-roll rule is this turn's only");
  const dc = "Kaia, make a DC 5 Insight check.";
  assert.equal(rollAsksFromClaims(dc, [ask({ check: "skill", skill: "insight", dc: 5, quote: dc })], sheets, [], recent).calls.length, 1);
  // Kaia's recent 5 says nothing of Brom's roll.
  const brom5 = "Brom rolls a 5.";
  assert.equal(rollAsksFromClaims(brom5, [ask({ character: brom.id, check: "skill", skill: "insight", quote: brom5 })], sheets, [], recent).calls.length, 1);
});

await test("The rolls named for the model: the character, the skill, the save's ability or the bare check's, and the total once it is in.", () => {
  assert.equal(madeRollsLine([], sheets), "");
  assert.equal(
    madeRollsLine(
      [
        { characterId: kaia.id, kind: "skill_check", skill: "sleight_of_hand", ability: null, total: 14 },
        { characterId: brom.id, kind: "saving_throw", skill: null, ability: "wis", total: null },
        { characterId: brom.id, kind: "ability_check", skill: null, ability: "str", total: 9 },
      ],
      sheets,
    ),
    "The rolls this turn already made stand and are never rolled again: Kaia's Sleight of Hand check (14), Brom's Wisdom saving throw, Brom's Strength check (9).",
  );
});

await test("One sentence asks one roll of a character: two readings of the same words roll the first.", () => {
  const words = "Kaia, roll Wisdom.";
  const result = rollAsksFromClaims(words, [ask({ check: "save", ability: "wis", quote: words }), ask({ check: "ability", ability: "wis", quote: words })], sheets);
  assert.deepEqual(result.calls.map((entry) => JSON.parse(entry.rawArguments)), [{ kind: "saving_throw", ability: "wis", characterId: kaia.id }]);
});

model.close();
await finish();
