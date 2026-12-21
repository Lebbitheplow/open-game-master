// A server nobody is using does no work. On a phone running its own world,
// and on a small desktop, a process that wakes for nothing is battery and a
// core's sleep spent on nothing:
//
// - the event loop's delay histogram (a 20 ms timer, fifty wake-ups a second)
//   runs only while an admin is reading the metrics, not from boot;
// - a table's open rolls are found by an index, where every load of a table
//   walked every roll ever asked for in every campaign.
//
// (The player webhook runner's idle tick is held in test-player-webhooks.mjs.)
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`ok: ${name}`);
}

const world = await openWorld({ campaign: { title: "Idle server" } });
const { getDatabase } = await import("../src/lib/db/core.ts");
const { processMetrics } = await import("../src/lib/metrics.ts");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

await test("the loop watch does not run until an admin reads the metrics", async () => {
  assert.equal(globalThis.__odmLoopDelay, undefined, "nothing is sampling the event loop at boot");
  const first = processMetrics();
  assert.equal(first.eventLoopDelayMs, null, "the first read has no window yet: it starts the watch");
  assert.ok(globalThis.__odmLoopDelay, "and the watch is running");
  assert.ok(first.memoryMb.rss > 0 && first.uptimeSeconds >= 0, "the rest of the reading is there from the first read");
  await sleep(150);
  const second = processMetrics();
  assert.ok(second.eventLoopDelayMs, "the next read reports the window since the first");
  assert.ok(second.eventLoopDelayMs.p50 >= 0 && second.eventLoopDelayMs.max >= second.eventLoopDelayMs.p50);
});

await test("the watch rests after a quiet spell and a later read starts it again", async () => {
  const watch = globalThis.__odmLoopDelay;
  assert.ok(watch.rest, "a rest is set for when the reads stop");
  assert.equal(watch.rest.hasRef(), false, "which never holds the process open");
  // The rest timer's own callback, run now instead of in a quarter of an hour.
  watch.rest._onTimeout();
  assert.equal(globalThis.__odmLoopDelay, undefined, "the histogram is switched off and let go");
  assert.equal(processMetrics().eventLoopDelayMs, null, "a read after the rest starts a new watch");
  assert.ok(globalThis.__odmLoopDelay && globalThis.__odmLoopDelay !== watch);
  clearTimeout(globalThis.__odmLoopDelay.rest);
  globalThis.__odmLoopDelay.histogram.disable();
  globalThis.__odmLoopDelay = undefined;
});

await test("a table's open rolls are read through an index", () => {
  const plan = getDatabase()
    .prepare(`EXPLAIN QUERY PLAN SELECT * FROM pending_rolls WHERE campaign_id = ? AND status = 'pending' ORDER BY created_at ASC`)
    .all(world.campaignId)
    .map((row) => row.detail)
    .join(" | ");
  assert.ok(/USING INDEX idx_pending_rolls_campaign/.test(plan), `the plan searches the campaign's index (${plan})`);
  assert.ok(!/SCAN pending_rolls/.test(plan), "and never walks the whole table");
});

console.log(`\n${passed} passed`);
