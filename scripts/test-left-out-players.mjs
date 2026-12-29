// What a player's character says aloud is answered. At a live table of
// 2026-12-12 three players each wrote a line (a question to the innkeeper, a
// look round the kitchen, a question to the guests by the fire); the
// storyteller rolled the look round the kitchen and told it alone, and the
// two questions were never answered. Seen at two tables in a row on a 20B
// local narrator.
//   - a telling that answers one who acted and passes over what another said
//     aloud stands, and the storyteller is asked once to add the reply;
//   - asked once only; a telling that answers everyone, or nobody's line at
//     all, a single player's turn, a deed done beside the others, table talk
//     and a fight's turn are left alone.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-left-out-players");
const { leftOut, leftOutPrompt, passedOverNote } = await import("../src/lib/dm/left-out-logic.ts");
const { listActiveFacts } = await import("../src/lib/db/facts.ts");
const { insertCampaignMessage, listRecentMessages } = await import("../src/lib/db/messages.ts");
const { allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { startDmTurn } = await import("../src/lib/dm/turn.ts");

const BRAKK = { name: "Brakk", content: "\"Mara, what is this relic, and who saw the lights?\"", spoken: true };
const VEX = { name: "Vex", content: "I slip into the kitchen after Mara and look around for anything odd.", spoken: false };
const SERA = { name: "Sera of the Dawn", content: "\"You by the fire: what did you see up at the tower?\"", spoken: true };
const KITCHEN = "The kitchen is a modest space. Vex moves past the barrels of grain and notices a smear of soot on a wall panel. Several mugs clatter.";
const { stopWordsFor } = await import("../src/lib/language/language.ts");
const STOP = stopWordsFor("english");

await test("A telling that answers one who acted and passes over what another said aloud: answered by name as a whole word, or by a word of the line itself", () => {
  assert.deepEqual(leftOut(KITCHEN, [BRAKK, VEX, SERA], STOP), [BRAKK, SERA], "\"Several\" is not Sera");
  assert.deepEqual(leftOut(`${KITCHEN} Mara turns to Brakk. Sera's question hangs by the fire.`, [BRAKK, VEX, SERA], STOP), []);
  // The second live turn: told to "you", naming nobody, about the panel alone.
  const panel = "You press on the sooty panel, feeling the slight give of the wood. The panel swings inward a few inches.";
  const pressed = { name: "Vex", content: "I press on the sooty wall panel in the kitchen and see whether it moves.", spoken: false };
  assert.deepEqual(leftOut(panel, [BRAKK, SERA, pressed], STOP), [BRAKK, SERA], "the one whose words the telling takes up is answered, the others are not");
  assert.deepEqual(leftOut("You push the door open, and the three of you step inside.", [BRAKK, VEX, SERA], STOP), [], "a telling that takes up nobody's line is left alone");
  // A deed done beside the others asks for no line of its own.
  const gate = { name: "Kara", content: "I step through the gate.", spoken: false };
  assert.deepEqual(leftOut("The abbey gate stands open.", [gate, { name: "Bram", content: "I follow Kara in.", spoken: false }], STOP), []);
  assert.deepEqual(leftOut("The abbey gate stands open.", [gate, { name: "Bram", content: "\"Is anyone there?\"", spoken: true }], STOP).map((line) => line.name), ["Bram"]);
  assert.deepEqual(leftOut(KITCHEN, [BRAKK], STOP), [], "one player's turn");
  assert.deepEqual(leftOut(KITCHEN, [VEX, { ...BRAKK, content: "\"First.\"" }, BRAKK], STOP), [BRAKK], "one line a character, their newest");
  const prompt = leftOutPrompt([BRAKK, SERA]);
  assert.match(prompt, /^\[System\] Your narration stands, and it passes over what Brakk and Sera of the Dawn said this turn:\nBrakk: "Mara, what is this relic/);
  assert.match(prompt, /Write only what comes next in the same scene, without repeating what you told: what the one each of them spoke to says or does in reply, naming each of them\./);
  assert.match(prompt, /never write a player character's words or choices\.$/);
  assert.match(leftOutPrompt([BRAKK]), /what the one Brakk spoke to says or does in reply, naming Brakk\./);
});

const world = await openWorld({ gameSettings: { ttsEnabled: false, dmMode: "ai" } });
const brakk = world.addHero({ name: "Brakk", class: "barbarian", level: 3 });
const vex = world.addHero({ name: "Vex", class: "rogue", level: 3 });
const model = await fakeModel();
model.pointAt(world);
const correction = (index) => model.requests[index]?.messages.map((message) => String(message.content ?? "")).findLast((content) => content.startsWith("[System]")) ?? "";
const say = (sheet, content) =>
  insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: "player", userId: sheet.userId, characterId: sheet.id, content });
const told = () => listRecentMessages(world.campaignId, 10).findLast((entry) => entry.authorType === "dm")?.content ?? "";

// Arc run 2026-12-26, turn c5bf3f: the telling followed Pip down the stair on
// his Stealth roll, and two other heroes' moves got no word and no roll.
await test("A deed told at some length and passed over is owed its outcome; a hero a call was made for is answered by it; a deed in a few words is told with the scene.", () => {
  const stair = "Pip does not make a sound on the stairs, but the Wardenless is not watching the stair-head. As his foot finds the black water at the bottom, the automaton turns its head toward the sound of the bell.";
  const pip = { name: "Pip Tansy", content: "Pip creeps down the scriptorium stair to time the Wardenless's patrol. (Stealth)", spoken: false };
  const tobin = { name: "Tobin Brackenhelm", content: 'Tobin hangs the hammer on his belt, lays his freed hand on Pip\'s curls and casts Guidance on him. "Go softly, little brother."', spoken: false };
  const ilvane = { name: "Ilvane Merrow", content: "Ilvane sends Mage Hand along the far wall under the waterline to feel for the cut's edges and how wide it is.", spoken: false };
  const grusha = { name: "Grusha Ashtusk", content: "Grusha waits at the stair-head.", spoken: false };
  assert.deepEqual(leftOut(stair, [pip, tobin, ilvane, grusha], STOP), [tobin, ilvane]);
  assert.deepEqual(leftOut(stair, [pip, tobin, ilvane, grusha], STOP, ["Tobin Brackenhelm"]), [ilvane], "the cast the turn made for Tobin is his answer");
  // Put back from the draft the turn took away (draft-keep-logic.ts), Ilvane's find answers her.
  assert.deepEqual(leftOut(`Ilvane's Mage Hand traces the far wall and finds the cut.\n${stair}`, [pip, tobin, ilvane, grusha], STOP, ["Tobin Brackenhelm"]), []);
  const asked = leftOutPrompt([tobin, ilvane]);
  assert.match(asked, /^\[System\] Your narration stands, and it passes over what Tobin Brackenhelm and Ilvane Merrow did or said this turn:/);
  assert.match(asked, /what comes of it for each of them, naming each of them\./);
  // Said aloud only: the words the live table of 2026-12-12 was tuned on.
  assert.match(leftOutPrompt([BRAKK]), /passes over what Brakk said this turn:/);
  const note = passedOverNote([tobin, ilvane], 300);
  assert.ok(note.startsWith('Last turn\'s narration passed over Tobin Brackenhelm ("Tobin hangs the hammer') && note.includes("Ilvane Merrow") && note.length <= 300, note);
  assert.equal(passedOverNote([], 300), null);
});

await test("Two players act, the telling answers one: it stands, the storyteller is asked once for what the other is owed, and the table reads both", async () => {
  const first = "Vex moves past the barrels of grain and notices a smear of soot on a wall panel.";
  const second = "In the lobby Mara tells Brakk the relic is her grandmother's silver bell.";
  model.script([reply({ text: first }), reply({ text: second })]);
  model.claims([]);
  say(brakk, BRAKK.content);
  say(vex, VEX.content);
  await startDmTurn(world.campaignId);
  assert.equal(correction(1), leftOutPrompt([BRAKK]), `the model was not sent back for Brakk: ${correction(1)}`);
  assert.equal(model.served(), 2);
  assert.ok(told().includes("silver bell"), `what Brakk was owed did not reach the table: ${told()}`);
  assert.ok(told().includes("barrels of grain"), `the first telling, with Vex's find, was lost: ${told()}`);
  assert.ok(told().indexOf("barrels of grain") < told().indexOf("silver bell"), "the addition comes after the telling it adds to");
});

await test("The reply needs no tool, so it is asked for even when only the turn's last call is left", async () => {
  const second = "\"The key hangs behind the bar,\" Mara tells Brakk.";
  model.script([
    reply({ calls: [call("request_roll", { kind: "skill_check", characterId: vex.id, skill: "investigation", difficulty: "easy", reason: "the hatch" })] }),
    reply({ calls: [call("request_roll", { kind: "skill_check", characterId: vex.id, skill: "perception", difficulty: "easy", reason: "the hatch again" })] }),
    reply({ text: "Vex runs his fingers round the hatch and finds its hinges rusted through." }),
    reply({ text: second }),
  ]);
  model.claims([]);
  say(brakk, "\"Mara, where do you keep the spare?\"");
  say(vex, "I look the hatch over.");
  await startDmTurn(world.campaignId);
  assert.equal(model.served(), 4, "the fourth and last call was not spent on the reply Brakk was owed");
  assert.ok(told().includes("behind the bar"), told());
  assert.ok(told().includes("rusted through"), told());
});

await test("Asked once only: an addition that still passes a player over stands", async () => {
  model.script([reply({ text: "Vex tries the cellar hatch. It is locked." }), reply({ text: "Vex rattles the cellar hatch again." })]);
  model.claims([]);
  say(brakk, "\"Mara, who else took a room this week?\"");
  say(vex, "I try the cellar hatch.");
  await startDmTurn(world.campaignId);
  assert.equal(model.served(), 2, "the model was sent back twice");
  assert.ok(told().includes("rattles"), told());
  // Still passed over, and this turn can no longer be asked: the GM is told
  // next turn whose post got no answer, and the note is gone the turn after.
  const noted = () => listActiveFacts(world.campaignId).filter((fact) => fact.fact.startsWith("Last turn's narration passed over"));
  assert.equal(noted().length, 1, "nobody is told that Brakk's question got no answer");
  assert.ok(noted()[0].fact.includes("Brakk") && noted()[0].fact.includes("who else took a room"), noted()[0].fact);
  model.script([reply({ text: "\"Only the tinker,\" Mara tells Brakk, \"and he left at dawn.\"" })]);
  model.claims([]);
  say(vex, "I leave the hatch be.");
  await startDmTurn(world.campaignId);
  assert.match(JSON.stringify(model.requests[0].messages), /Last turn's narration passed over Brakk/, "the next turn's prompt does not say whose post was passed over");
  assert.equal(noted().length, 0, "the note outlived the turn it was written for");
});

await test("Left alone: a telling that names both, a deed the telling passes over, and table talk beside a move", async () => {
  model.script([reply({ text: "Brakk shoulders the hatch while Vex works the lock; it gives." })]);
  model.claims([]);
  say(brakk, "I put my shoulder to the hatch.");
  say(vex, "I work the lock.");
  await startDmTurn(world.campaignId);
  assert.equal(model.served(), 1, "a telling that answered both was sent back");

  model.script([reply({ text: "Vex pries at the hatch's hinges." })]);
  model.claims([]);
  say(brakk, "I keep watch at the kitchen door.");
  say(vex, "I pry at the hinges of the hatch.");
  await startDmTurn(world.campaignId);
  assert.equal(model.served(), 1, "a deed done beside the others was held to an answer of its own");

  model.script([reply({ text: "Vex drops into the cellar. It smells of apples." })]);
  model.claims([]);
  say(brakk, "(ooc) back in five minutes");
  say(vex, "I climb down into the cellar.");
  await startDmTurn(world.campaignId);
  assert.equal(model.served(), 1, "table talk was read as a move owed an answer");
});

model.close();
world.close();
finish();
