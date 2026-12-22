// Progress clocks, the pure half (src/lib/story/clocks-logic.ts): what a
// clock accepts, how it moves, what the days do to it, and how it reads.
// The rim (the table, the event, the dawn rule) is covered by
// scripts/test-story-engine.mjs.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const {
  CLOCK_HISTORY_MAX,
  CLOCK_MAX_SEGMENTS,
  CLOCK_MIN_SEGMENTS,
  DEFAULT_CLOCK_PACE,
  checkClock,
  clockLine,
  dawnTicks,
  findClock,
  moveClock,
  normalizeClock,
} = await import("../src/lib/story/clocks-logic.ts");

let passed = 0;
function test(name, fn) {
  try {
    fn();
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
  passed += 1;
}

const NOW = "2026-12-20T10:00:00.000Z";
function clock(overrides = {}) {
  return normalizeClock(
    { id: "c1", name: "The cult finishes the ritual", segments: 4, attachKind: "threat", fills: "the dead walk in Millbrook.", ...overrides },
    NOW,
  );
}

test("a clock needs a name and what happens when it fills", () => {
  assert.match(checkClock({ fills: "x" }).error, /name/);
  assert.match(checkClock({ name: "Doom" }).error, /fills/);
  const ok = checkClock({ name: "  Doom  ", fills: "The end.", segments: 6 });
  assert.equal(ok.clock.name, "Doom");
  assert.equal(ok.clock.pace, DEFAULT_CLOCK_PACE);
  assert.equal(ok.clock.attachKind, "threat");
});

test("a faction or quest clock must pick what it belongs to; a threat drops any id", () => {
  assert.match(checkClock({ name: "A", fills: "B", attachKind: "faction" }).error, /faction/);
  assert.match(checkClock({ name: "A", fills: "B", attachKind: "quest" }).error, /quest/);
  assert.equal(checkClock({ name: "A", fills: "B", attachKind: "faction", attachId: "f1" }).clock.attachId, "f1");
  assert.equal(checkClock({ name: "A", fills: "B", attachKind: "threat", attachId: "f1" }).clock.attachId, "");
});

test("segments stay in range, and junk reads as six", () => {
  assert.equal(checkClock({ name: "A", fills: "B", segments: 1 }).clock.segments, CLOCK_MIN_SEGMENTS);
  assert.equal(checkClock({ name: "A", fills: "B", segments: 99 }).clock.segments, CLOCK_MAX_SEGMENTS);
  assert.equal(checkClock({ name: "A", fills: "B", segments: "lots" }).clock.segments, 6);
  assert.equal(checkClock({ name: "A", fills: "B", segments: 10 }).clock.segments, 10);
});

test("moving fills, records who and why, and says when it filled", () => {
  let current = clock();
  const first = moveClock(current, 1, "gm", "they burned the shrine late", NOW);
  assert.equal(first.clock.filled, 1);
  assert.equal(first.filledNow, false);
  assert.deepEqual(first.clock.history.at(-1), { at: NOW, by: "gm", delta: 1, filled: 1, reason: "they burned the shrine late" });
  current = first.clock;
  const big = moveClock(current, 9, "storyteller", "the moon rose", NOW);
  assert.equal(big.clock.filled, 4, "never past the segments");
  assert.equal(big.moved, 3);
  assert.equal(big.filledNow, true);
  assert.equal(big.clock.filledAt, NOW);
});

test("a full clock refuses forward moves as a rule, an empty one refuses back", () => {
  const full = clock({ filled: 4 });
  const refused = moveClock(full, 1, "storyteller", "", NOW);
  assert.equal(refused.refused, "rules");
  assert.match(refused.error, /already full/);
  const empty = moveClock(clock(), -1, "gm", "", NOW);
  assert.equal(empty.refused, "rules");
  assert.equal(moveClock(clock(), 0, "gm", "", NOW).retry, true);
});

test("setting a full clock back empties its filled mark", () => {
  const back = moveClock(clock({ filled: 4, filledAt: NOW }), -2, "gm", "the party stole the book", NOW);
  assert.equal(back.clock.filled, 2);
  assert.equal(back.clock.filledAt, null);
  assert.equal(back.emptiedNow, true);
});

test("history keeps its last moves only", () => {
  let current = clock({ segments: 12 });
  for (let index = 0; index < CLOCK_HISTORY_MAX + 5; index += 1) {
    const step = moveClock(current, index % 2 ? -1 : 1, "gm", `move ${index}`, NOW);
    current = step.clock;
  }
  assert.equal(current.history.length, CLOCK_HISTORY_MAX);
  assert.equal(current.history.at(-1).reason, `move ${CLOCK_HISTORY_MAX + 4}`);
});

test("dawns: a day clock ticks once a dawn, a week clock carries days, a manual one never moves", () => {
  assert.deepEqual(dawnTicks({ pace: "day", carry: 0, filled: 0, segments: 6 }, 2), { ticks: 2, carry: 0 });
  assert.deepEqual(dawnTicks({ pace: "day", carry: 0, filled: 5, segments: 6 }, 3), { ticks: 1, carry: 0 }, "never past full");
  assert.deepEqual(dawnTicks({ pace: "week", carry: 5, filled: 0, segments: 6 }, 3), { ticks: 1, carry: 1 });
  assert.deepEqual(dawnTicks({ pace: "week", carry: 0, filled: 0, segments: 6 }, 6), { ticks: 0, carry: 6 });
  assert.deepEqual(dawnTicks({ pace: "week", carry: 0, filled: 0, segments: 6 }, 15), { ticks: 2, carry: 1 });
  assert.deepEqual(dawnTicks({ pace: "manual", carry: 0, filled: 0, segments: 6 }, 9), { ticks: 0, carry: 0 });
  assert.deepEqual(dawnTicks({ pace: "week", carry: 4, filled: 6, segments: 6 }, 9), { ticks: 0, carry: 0 }, "a full clock drops its carry");
});

test("a clock reads as one line with its state and promise", () => {
  assert.equal(clockLine(clock({ filled: 2 })), "The cult finishes the ritual [2/4]: when it fills, the dead walk in Millbrook.");
  assert.match(clockLine(clock({ filled: 4 })), /\[FULL\]/);
});

test("findClock takes an id or a whole name in any case, and offers the near ones back for a word of one", () => {
  const clocks = [clock(), clock({ id: "c2", name: "The guild calls in its debt" })];
  assert.equal(findClock(clocks, "c2").id, "c2");
  assert.equal(findClock(clocks, "the CULT finishes the ritual").id, "c1");
  // A word of a name is never taken: moving the wrong clock changes the world.
  const partial = findClock(clocks, "guild");
  assert.equal(partial.retry, true);
  assert.match(partial.error, /Did you mean "The guild calls in its debt"/);
  const none = findClock(clocks, "the moon falls");
  assert.match(none.error, /The clocks are/);
  assert.match(findClock([], "x").error, /no clocks/);
});

test("normalizing a bundled clock keeps its count inside the segments", () => {
  const odd = normalizeClock({ name: "A", fills: "B", segments: 4, filled: 99, history: [{ delta: 1, filled: 1, by: "wizard" }, "junk"] }, NOW);
  assert.equal(odd.filled, 4);
  assert.equal(odd.filledAt, NOW);
  assert.equal(odd.history.length, 1);
  assert.equal(odd.history[0].by, "gm");
  assert.equal(normalizeClock({ name: "" }, NOW), null);
});

console.log(`story clocks: ${passed} passed`);
