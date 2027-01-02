// The one-shots a seat has still to play (src/lib/ambience/sting-queue-logic.ts):
// two in one instant are both heard, one is never heard twice, and a moment
// that has passed is not replayed after a reconnect.
import assert from "node:assert/strict";
import { test } from "vitest";

const { dueStings, withSting } = await import("../src/lib/ambience/sting-queue-logic.ts");

const T = 1_000_000;
const START = { n: 0, at: 0 };
const queue = (...stings) => stings.reduce((kept, sting) => withSting(kept, sting), []);
const cues = (due) => due.play.map((entry) => entry.cue);

test("a drink and the healing it does are both heard, one after the other", () => {
  const due = dueStings(queue({ cue: "drink", at: T }, { cue: "heal", at: T + 4 }), START);
  assert.deepEqual(cues(due), ["drink", "heal"]);
  assert.equal(due.play[0].wait, 0);
  assert.ok(due.play[1].wait >= 200);
});

test("drawn again, nothing sounds twice; the next one does", () => {
  const first = queue({ cue: "bell", at: T });
  const due = dueStings(first, START);
  assert.deepEqual(dueStings(first, due.heard).play, []);
  assert.deepEqual(cues(dueStings(withSting(first, { cue: "bell", at: T + 9000 }), due.heard)), ["bell"]);
});

test("the same sound twice in an instant is one, and a crowd of them is three", () => {
  assert.deepEqual(cues(dueStings(queue({ cue: "coin", at: T }, { cue: "coin", at: T + 1 }), START)), ["coin"]);
  assert.equal(dueStings(queue(...["a", "b", "c", "d", "e"].map((cue) => ({ cue, at: T }))), START).play.length, 3);
});

test("what a reconnect sends again is not heard", () => {
  const due = dueStings(queue({ cue: "gong", at: T }), START);
  assert.deepEqual(dueStings(withSting(queue({ cue: "gong", at: T }), { cue: "bell", at: T - 60_000 }), due.heard).play, []);
});

// The chime is by this device's clock and the rest by the server's: a device
// an hour fast would have heard nothing more after its first chime.
test("a chime by a wrong clock silences nothing, and is not silenced", () => {
  const fast = queue({ cue: "turn", at: T + 3_600_000, own: true });
  const after = dueStings(fast, START);
  assert.deepEqual(cues(after), ["turn"]);
  assert.deepEqual(cues(dueStings(withSting(fast, { cue: "bell", at: T }), after.heard)), ["bell"]);
  const heard = dueStings(queue({ cue: "bell", at: T }), START).heard;
  assert.deepEqual(cues(dueStings(withSting(queue({ cue: "bell", at: T }), { cue: "turn", at: T - 3_600_000, own: true }), heard)), ["turn"]);
});

// The scream is a pop scare's: it starts with the picture or it scares nobody.
test("a scare's scream starts on its moment, whatever else lands with it", () => {
  const crowd = ["drink", "heal", "coin", "thud"].map((cue) => ({ cue, at: T }));
  for (const order of [[...crowd, { cue: "scream_close", at: T, own: true }], [{ cue: "scream_close", at: T, own: true }, ...crowd]]) {
    const due = dueStings(queue(...order), START);
    assert.deepEqual(cues(due), ["scream_close", "coin", "thud"]);
    assert.equal(due.play[0].wait, 0);
  }
});

test("the queue stays short however long the table plays", () => {
  let kept = [];
  for (let n = 0; n < 100; n += 1) kept = withSting(kept, { cue: "bell", at: T + n });
  assert.ok(kept.length <= 8);
  assert.equal(kept.at(-1).n, 100);
});
