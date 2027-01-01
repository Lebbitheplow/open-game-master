// Who lights up on a voice call (src/lib/voice/speaking-logic.ts).
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { SPEAKING_HOLD_MS, SPEAKING_LEVEL, loudness, sameTalkers, speaksToTable, talkers } = await import("../src/lib/voice/speaking-logic.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const tone = (amplitude) => Float32Array.from({ length: 4096 }, (_, index) => amplitude * Math.sin(index / 9));

test("speech and a test tone are heard, a quiet room is not", () => {
  assert.ok(loudness(tone(0.05)) > SPEAKING_LEVEL);
  assert.ok(loudness(tone(0.004)) < SPEAKING_LEVEL);
  assert.equal(loudness(new Float32Array(4096)), 0);
  assert.equal(loudness([]), 0);
});

test("one person talking on stays lit, and a breath does not blink them off", () => {
  const heard = new Map();
  for (let now = 0; now < 30_000; now += 120) {
    assert.deepEqual(talkers(heard, [["ana", 0.1]], now), ["ana"]);
  }
  assert.deepEqual(talkers(heard, [["ana", 0]], 30_000), ["ana"]);
  assert.deepEqual(talkers(heard, [["ana", 0]], 30_000 + SPEAKING_HOLD_MS), []);
});

test("everyone who talks at once is lit, in a steady order", () => {
  const heard = new Map();
  assert.deepEqual(talkers(heard, [["bo", 0.2], ["ana", 0.2], ["cy", 0]], 10), ["ana", "bo"]);
  assert.ok(sameTalkers(["ana", "bo"], ["ana", "bo"]));
  assert.ok(!sameTalkers(["ana"], ["ana", "bo"]));
  assert.ok(!sameTalkers(["ana"], ["bo"]));
});

test("a microphone the table does not hear is not lit", () => {
  const peer = { userId: "ana", producing: true, muted: false, forceMuted: false };
  assert.ok(speaksToTable(peer, ["ana"]));
  assert.ok(!speaksToTable(peer, ["bo"]));
  assert.ok(!speaksToTable({ ...peer, forceMuted: true }, ["ana"]));
  assert.ok(!speaksToTable({ ...peer, muted: true }, ["ana"]));
  assert.ok(!speaksToTable({ ...peer, producing: false }, ["ana"]));
});

console.log(`\n${passed} passed`);
