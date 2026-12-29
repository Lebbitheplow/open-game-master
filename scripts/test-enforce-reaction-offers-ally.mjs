// Every reaction the table is offered for a hit on a friend is one the server
// takes: scripts/lib/reaction-offers.mjs says what is walked and why.
import assert from "node:assert/strict";
import { suite } from "./lib/enforce-harness.mjs";
import { friend, holders, ROOMS, set, STATES, table, takeAll } from "./lib/reaction-offers.mjs";

const { test, finish } = suite("test-enforce-reaction-offers-ally");
const seen = new Map();
const t0 = Date.now();
const lap = (what) => process.env.REACTION_OFFERS_DEBUG && console.log(`${Date.now() - t0} ms, ${what}: ${seen.get(what)} taken`);
for (const [room, apart] of Object.entries(ROOMS)) {
  // Every state beside the hit; the distances with nothing else wrong.
  for (const [state, setup] of Object.entries(STATES).filter(([name]) => apart === 1 || !name)) {
    await test(`Every reaction offered for a friend's hit is one the server takes: ${room}${state}.`, async () => {
      const refused = [];
      let taken = 0;
      for (const faces of [[16, 4], [20, 4, 4]]) {
        await table.strike(set(apart, setup), friend, faces);
        taken += await takeAll(refused, `${room}${state}`, holders);
      }
      seen.set(`${room}${state}`, taken);
      lap(`${room}${state}`);
      assert.deepEqual(refused, []);
    });
  }
}

await test("The walk is not empty: beside the hit the reactions are offered and taken, fewer from across the room, and a sheep has none.", async () => {
  assert.ok(seen.get("beside") >= 15, `only ${seen.get("beside")} reactions were taken for a friend beside their holders`);
  assert.ok(seen.get("80 feet off") < seen.get("beside"));
  assert.equal(seen.get("beside, polymorphed"), 0);
});

finish();
