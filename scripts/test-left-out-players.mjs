// Every player who acts in a beat is answered. At a live table of
// 2026-12-12 three players each wrote a line (a question to the innkeeper, a
// look round the kitchen, a question to the guests by the fire); the
// storyteller rolled the look round the kitchen and told it alone, and the
// other two lines were never answered. Seen at two tables in a row on a 20B
// local narrator.
//   - a telling that names one character who acted and not another is held
//     back and sent once to answer them all;
//   - sent once only; a telling that names everyone, or nobody ("you"), a
//     single player's turn, table talk and a fight's turn are left alone.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-left-out-players");
const { leftOut, leftOutPrompt } = await import("../src/lib/dm/left-out-logic.ts");
const { insertCampaignMessage, listRecentMessages } = await import("../src/lib/db/messages.ts");
const { allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { startDmTurn } = await import("../src/lib/dm/turn.ts");

const BRAKK = { name: "Brakk", content: "\"Mara, what is this relic, and who saw the lights?\"" };
const VEX = { name: "Vex", content: "I slip into the kitchen after Mara and look around for anything odd." };
const SERA = { name: "Sera of the Dawn", content: "\"You by the fire: what did you see up at the tower?\"" };
const KITCHEN = "The kitchen is a modest space. Vex moves past the barrels of grain and notices a smear of soot on a wall panel. Several mugs clatter.";

const { stopWordsFor } = await import("../src/lib/language/language.ts");
const STOP = stopWordsFor("english");

await test("A telling that answers one who acted and not the others leaves those others out: by name as a whole word, or by a word of the line itself", () => {
  assert.deepEqual(leftOut(KITCHEN, [BRAKK, VEX, SERA], STOP), [BRAKK, SERA], "\"Several\" is not Sera");
  assert.deepEqual(leftOut(`${KITCHEN} Mara turns to Brakk. Sera's question hangs by the fire.`, [BRAKK, VEX, SERA], STOP), []);
  // The second live turn: told to "you", naming nobody, about the panel alone.
  const panel = "You press on the sooty panel, feeling the slight give of the wood. The panel swings inward a few inches.";
  const pressed = { name: "Vex", content: "I press on the sooty wall panel in the kitchen and see whether it moves." };
  assert.deepEqual(leftOut(panel, [BRAKK, SERA, pressed], STOP), [BRAKK, SERA], "the one whose words the telling takes up is answered, the others are not");
  assert.deepEqual(leftOut("You push the door open, and the three of you step inside.", [BRAKK, VEX, SERA], STOP), [], "a telling that takes up nobody's line is left alone");
  const tower = (name) => ({ name, content: "We climb to the watchtower together." });
  assert.deepEqual(leftOut("The climb to the watchtower is steep, and the wind bites.", [tower("Brakk"), tower("Vex")], STOP), [], "one deed done together is answered for all");
  assert.deepEqual(leftOut(KITCHEN, [VEX], STOP), [], "one player's turn");
  assert.deepEqual(leftOut(KITCHEN, [VEX, { ...BRAKK, content: "first" }, BRAKK], STOP), [BRAKK], "one line a character, their newest");
  const prompt = leftOutPrompt([BRAKK, SERA]);
  assert.match(prompt, /^\[System\] Your narration passes over Brakk and Sera of the Dawn, who also acted this turn:\nBrakk: "Mara, what is this relic/);
  assert.match(prompt, /add what the world answers each of them .*, naming each\./);
  assert.match(prompt, /never write a player character's words or choices\.$/);
  assert.match(leftOutPrompt([BRAKK]), /add what the world answers Brakk .*, naming them\./);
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

await test("Two players act, the telling answers one: it is held back and sent once to answer both, and the table reads the second telling", async () => {
  const first = "Vex moves past the barrels of grain and notices a smear of soot on a wall panel.";
  const second = "Vex finds a smear of soot on a wall panel. In the lobby Mara tells Brakk the relic is her grandmother's silver bell.";
  model.script([reply({ text: first }), reply({ text: second })]);
  model.claims([]);
  say(brakk, BRAKK.content);
  say(vex, VEX.content);
  await startDmTurn(world.campaignId);
  assert.equal(correction(1), leftOutPrompt([BRAKK]), `the model was not sent back for Brakk: ${correction(1)}`);
  assert.equal(model.served(), 2);
  assert.ok(told().includes("silver bell"), `the second telling did not reach the table: ${told()}`);
  assert.ok(!told().includes("barrels of grain"), `the telling that passed Brakk over reached the table: ${told()}`);
});

await test("Sent back once only: a second telling that still passes a player over stands", async () => {
  model.script([reply({ text: "Vex tries the cellar hatch. It is locked." }), reply({ text: "Vex rattles the cellar hatch again." })]);
  model.claims([]);
  say(brakk, "\"Mara, who else took a room this week?\"");
  say(vex, "I try the cellar hatch.");
  await startDmTurn(world.campaignId);
  assert.equal(model.served(), 2, "the model was sent back twice");
  assert.ok(told().includes("rattles"), told());
});

await test("Left alone: a telling that names both, table talk beside a move, and a single player's turn", async () => {
  model.script([reply({ text: "Brakk shoulders the hatch while Vex works the lock; it gives." })]);
  model.claims([]);
  say(brakk, "I put my shoulder to the hatch.");
  say(vex, "I work the lock.");
  await startDmTurn(world.campaignId);
  assert.equal(model.served(), 1, "a telling that answered both was sent back");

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
