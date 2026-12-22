// A call the reply cap cut inside its arguments is told so, and the turn
// goes on (play-test 2026-12-18, Qwen3.6-35B on llama-server at ~50K of a 64K
// window): the model looped "endTurn":false some hundreds of times inside one
// call. The call failed as any unreadable call does, but the turn echoed it
// as written, and llama-server reads every call of the history back as JSON:
// it answered 500 "Failed to parse tool call arguments as JSON" to the turn's
// next call, and the table read "Backend request failed (500)". Asking the
// same request again met the same answer, as did the Retry, since the stored
// conversation held the same text.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, rawCall, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-unreadable-call");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const model = await fakeModel();
model.pointAt(world);
const { isHaltedTurnNotice } = await import("../src/lib/campaign-types.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");

const kael = world.addHero({ name: "Kael", class: "fighter", level: 3, maxHp: 30 });
const CUT = `{"characterId":"${kael.id}",${'"endTurn":false,'.repeat(40)}"endTu`;

await test("a call cut inside its arguments is answered as unreadable, and the turn's next call is not refused for it", async () => {
  model.claims([]);
  model.script([reply({ calls: [rawCall("request_roll", CUT)] }), reply({ text: "Kael finds nothing among the sacks." })]);
  const said = await model.turn(world, "I search the cart.", kael.id, kael.userId);
  await settleQueue(world.campaignId);
  assert.deepEqual(model.shapeFaults, [], "no request carried a call no backend can read back");
  assert.equal(listRecentMessages(world.campaignId, 20).filter(isHaltedTurnNotice).length, 0, "the turn did not halt");
  assert.equal(said?.content, "Kael finds nothing among the sacks.");
  const echoed = model.requests[1].messages.find((message) => message.role === "assistant" && message.tool_calls?.length);
  assert.equal(echoed.tool_calls[0].function.arguments, "{}", "the cut call goes back with no arguments");
  assert.match(String(model.results(model.requests[1])[0].result.error), /not valid JSON/, "and the model is told its call could not be read");
});

model.close();
finish();
