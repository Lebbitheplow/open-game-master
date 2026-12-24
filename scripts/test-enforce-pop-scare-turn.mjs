// A Game Master model's pop scare, through a whole turn (issue 1343). The
// model is never told about scares: the picture tool is the same at every
// table, and the server makes the scare from a picture and a startling sting
// sent in the same reply (src/lib/dm/scare.ts takeStartleSting):
//
//   the tools a table with scares on is offered are the very ones a table
//   without them is, to the byte (a one-line flag alone took the 48K
//   trimmed set under the 1,500 tokens its guard keeps spare);
//   at a table with scares off the scream plays as a sting and the picture
//   is an ordinary one;
//   with scares on, a picture and a scream in one reply, in either order,
//   make the picture a scare that carries the scream, which does not play
//   on its own as well;
//   a sting that does not startle (thunder) leaves the picture ordinary;
//   a model that pairs nothing (gpt-oss-20b never played a sting at the
//   table) has its turn read once it is told (src/lib/dm/scare-judge.ts):
//   the reader finding the moment makes the turn's picture the scare, or
//   paints the moment itself when the model asked for no picture, and a
//   read that finds none leaves the picture ordinary. No read is made at a
//   table with scares off, or of a turn that made its own scare.
// The spacing between scares is held in scripts/test-pop-scare.mjs.
import assert from "node:assert/strict";
import { call as modelCall, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-enforce-pop-scare-turn");
const { startDmTurn } = await import("../src/lib/dm/turn.ts");
const { dmTurnTools } = await import("../src/lib/dm/turn-tools.ts");
const { updateStorySettings } = await import("../src/lib/db/campaigns.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { subscribe } = await import("../src/lib/events.ts");

const model = await fakeModel();
const seen = [];
const stops = [];
// A table of its own for each turn: the spacing between scares is the
// table's (scare-logic.ts), and one turn is what each case needs.
async function table(scares) {
  const world = await openWorld({ gameSettings: { ttsEnabled: false, ambienceEnabled: true } });
  model.pointAt(world);
  world.addHero({ name: "Rowan" });
  updateStorySettings(world.campaignId, { imageGenerationEnabled: true, autoImages: true, popScares: scares });
  stops.push(subscribe(world.campaignId, (chunk) => {
    const type = /event: (\S+)/.exec(chunk)?.[1];
    if (type) seen.push({ type, data: JSON.parse(/data: (.*)/.exec(chunk)?.[1] ?? "{}") });
  }));
  return world;
}
const stings = () => seen.filter((event) => event.type === "ambience_sting").map((event) => event.data.cue);

async function turn(world, calls) {
  seen.length = 0;
  const reads = model.scareRequests.length;
  model.script([reply({ text: "Something is at the window.", calls }), reply({ text: "It is gone as soon as you look." })]);
  await startDmTurn(world.campaignId);
  await settleQueue(world.campaignId);
  // A turn read for a pop scare hands its picture over once the read answers.
  for (let wait = 0; wait < 40 && model.scareRequests.length === reads; wait += 1) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  await new Promise((resolve) => setTimeout(resolve, 50));
  await settleQueue(world.campaignId);
  return listRecentMessages(world.campaignId, 30).filter((message) => message.authorType === "dm").at(-1);
}

await test("A table with scares on is offered the same tools as one without, to the byte.", async () => {
  const world = await table(false);
  const offered = () => JSON.stringify([false, true].map((fight) => [false, true].map((lean) => dmTurnTools(world.campaign(), fight, true, lean))));
  const off = offered();
  updateStorySettings(world.campaignId, { popScares: true });
  const on = offered();
  assert.equal(on, off);
  assert.doesNotMatch(on, /scare/i);
});

await test("Scares off: the scream plays as a sting and the picture is an ordinary one.", async () => {
  const world = await table(false);
  model.scares([]);
  const passage = await turn(world, [modelCall("generate_image", { prompt: "a face at the window" }), modelCall("play_sting", { cue: "scream" })]);
  assert.equal(passage.imageRequest?.prompt, "a face at the window");
  assert.equal(passage.imageRequest.scare, undefined);
  assert.deepEqual(stings(), ["scream"]);
  assert.equal(model.scareRequests.length, 0, "a table with scares off is not read for one");
});

for (const [order, calls] of [
  ["the picture first", [modelCall("generate_image", { prompt: "a face at the window" }), modelCall("play_sting", { cue: "scream" })]],
  ["the scream first", [modelCall("play_sting", { cue: "scream" }), modelCall("generate_image", { prompt: "a face at the window" })]],
]) {
  await test(`Scares on, ${order}: the picture is a scare that carries the scream, and the scream does not play alone.`, async () => {
    const world = await table(true);
    model.scares([]);
    const passage = await turn(world, calls);
    assert.deepEqual(passage.imageRequest?.scare, { sting: "scream" });
    assert.deepEqual(stings(), [], "it lands with the picture, not before");
    assert.equal(model.scareRequests.length, 0, "a turn that made its own scare is not read again");
  });
}

await test("Scares on: a thunderclap with a picture is weather, not a scare.", async () => {
  const world = await table(true);
  const passage = await turn(world, [modelCall("generate_image", { prompt: "the storm over the house" }), modelCall("play_sting", { cue: "thunder" })]);
  assert.equal(passage.imageRequest?.scare, undefined);
  assert.deepEqual(stings(), ["thunder"]);
});

await test("Scares on, a picture and no sting: the read finds the moment, and the picture is the scare with the read's sound.", async () => {
  const world = await table(true);
  model.scares([{ scare: true, sound: "scream_close", picture: "not this one" }]);
  const passage = await turn(world, [modelCall("generate_image", { prompt: "a face at the window" })]);
  assert.equal(passage.imageRequest?.prompt, "a face at the window", "the narrator's own picture");
  assert.deepEqual(passage.imageRequest.scare, { sting: "scream_close" });
  const read = JSON.stringify(model.scareRequests[0].messages);
  assert.match(read, /Something is at the window\./, "the reader is given the passage");
  assert.match(read, /a face at the window/, "and the picture asked for with it");
});

await test("Scares on, no picture: the read's own picture of the moment is the scare.", async () => {
  const world = await table(true);
  model.scares([{ scare: true, sound: "roar", picture: "A grey face presses against the window glass, close." }]);
  const passage = await turn(world, []);
  // Painted from the reader's words, with what covers any body in it.
  assert.equal(passage.imageRequest?.prompt, "A grey face presses against the window glass, close. Any body in it is wrapped in a sodden, tattered shroud.");
  assert.deepEqual(passage.imageRequest.scare, { sting: "roar" });
});

await test("Scares on, the read finds no scare: the picture is an ordinary one, and no picture is made up.", async () => {
  const world = await table(true);
  model.scares([]);
  const painted = await turn(world, [modelCall("generate_image", { prompt: "the empty corridor" })]);
  assert.equal(painted.imageRequest?.prompt, "the empty corridor");
  assert.equal(painted.imageRequest.scare, undefined);
  const told = await turn(await table(true), []);
  assert.equal(told.imageRequest, undefined);
});

for (const stop of stops) stop();
model.close();
await finish();
