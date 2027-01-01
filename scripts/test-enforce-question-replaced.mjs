// A question the GM puts to the players (request_player_input), asked twice
// in one turn (arc run 2026-12-26, turn 5a4722). The first, "It is dawn in
// Vesh's Dry Room. The party is rested and ready", named all four heroes and
// came with a telling the rest guard took back; the rest then ran, found the
// party at midnight with something at the door, and the GM asked Pip alone
// what he did. The second call was answered "Floor updated" and changed
// nothing: the table read the dawn question over a midnight scene, and Pip's
// answer waited on three players who had nothing to answer.
//   - the newest question of a turn is the one the table reads;
//   - a question asked beside a telling a correction takes back is taken back
//     with it, and the floor is as it was until the turn asks again;
//   - when that telling turns out to be the turn's story after all, its
//     question is asked after all.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-question-replaced");
const { getFloor, setFloor } = await import("../src/lib/db/campaigns.ts");

const world = await openWorld({ gameSettings: { tableLanguage: "english", ttsEnabled: false, narrationGuard: true, dmMode: "ai" } });
const [grusha, pip] = ["Grusha", "Pip"].map((name) => world.addHero({ name, class: "fighter", level: 3, maxHp: 30 }));
const model = await fakeModel();
model.pointAt(world);

const DAWN = "It is dawn in the dry room. The party is rested and ready. Do you head for the chapel?";
const TAPPING = "Something is tapping at the barred door in the small hours. You are on watch. What do you do?";
const askAll = () => call("request_player_input", { characterIds: [grusha.id, pip.id], prompt: DAWN });
const askPip = () => call("request_player_input", { characterIds: [pip.id], prompt: TAPPING });
const floor = () => getFloor(world.campaignId);
const open = () => setFloor(world.campaignId, { mode: "open" });

await test("The run's turn: the dawn question goes with the telling the rest guard took back, and the table reads the question asked after the rest.", async () => {
  const quote = "sleep a full eight hours and wake at dawn";
  const told = `The evening passes quiet behind the barred door. They ${quote}.`;
  model.script([
    reply({ text: told, calls: [askAll()] }),
    reply({ calls: [call("take_rest", { kind: "long" })] }),
    reply({ calls: [askPip()] }),
    reply({ text: "The night did not pass quiet. Pip is on the door. What does he do?" }),
  ]);
  model.claims([{ for: "barred door", claims: [{ kind: "rested", rest: "long", quote }] }]);
  await model.turn(world, "We bar the door and sleep until dawn.", grusha.id, grusha.userId);
  const now = floor();
  assert.equal(now.mode, "spotlight", JSON.stringify(now));
  assert.equal(now.prompt, TAPPING, `the table reads the question of a telling that was taken back: ${now.prompt}`);
  assert.deepEqual(now.userIds, [pip.userId], "Pip's answer waits on players who were asked nothing");
  // Told that nobody was named, where all four were, a model dropped its
  // question and the turn asked nothing (full epic run 2027-01-01, A7).
  const first = JSON.stringify(model.results(model.requests[1]));
  assert.match(first, /Nobody has read this question: it went back with the passage beside it.*Grusha and Pip were named rightly\. Ask it again beside the corrected passage/);
  assert.doesNotMatch(first, /No player's character was named/);
  // The model was told the truth about the first question's fate: after the
  // correction the floor was nobody's until it asked again.
  const second = model.results(model.requests[3]).at(-1).result;
  assert.equal(second.ok, true, JSON.stringify(second));
});

await test("Two questions in one turn with nothing taken back: the second replaces the first.", async () => {
  open();
  model.script([reply({ calls: [askAll()] }), reply({ text: "The tapping comes again.", calls: [askPip()] })]);
  model.claims([]);
  await model.turn(world, "I listen at the door.", pip.id, pip.userId);
  const now = floor();
  assert.equal(now.prompt, TAPPING, `the first question of the turn stood: ${JSON.stringify(now)}`);
  assert.deepEqual(now.userIds, [pip.userId]);
});

await test("A question taken back with its telling is asked after all when that telling is the story the turn ends on.", async () => {
  open();
  const quote = "rest an hour by the cold hearth";
  const told = `You ${quote}, and the tapping does not come again.`;
  // Sent back for the rest, the model tells nothing more: the held telling stands.
  model.script([reply({ text: told, calls: [askPip()] }), reply({ text: "" }), reply({ text: "" }), reply({ text: "" }), reply({ text: "" })]);
  model.claims([{ for: "cold hearth", claims: [{ kind: "rested", rest: "short", quote }] }]);
  const dm = await model.turn(world, "We wait by the hearth.", grusha.id, grusha.userId);
  assert.ok(dm?.content.includes("the tapping does not come again"), `the held telling did not stand: ${dm?.content}`);
  const now = floor();
  assert.equal(now.mode, "spotlight", `the standing telling's question was lost: ${JSON.stringify(now)}`);
  assert.equal(now.prompt, TAPPING);
});

model.close();
world.close();
finish();
