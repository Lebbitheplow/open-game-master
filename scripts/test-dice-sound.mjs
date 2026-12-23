// The click of a landing die (src/lib/dice/dice-sound-logic.ts): how hard it
// hit sets how loud, the listener's own sound level scales it, and a muted
// table hears nothing.
import assert from "node:assert/strict";
import { dieClick } from "../src/lib/dice/dice-sound-logic.ts";

const hit = (speed, against = "table", chance = 0.5) => ({ speed, against, chance });
let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

test("a harder landing is louder", () => {
  const soft = dieClick(hit(800), 1, 1000, 0);
  const hard = dieClick(hit(6000), 1, 1000, 0);
  assert.ok(soft && hard);
  assert.ok(hard.gain > soft.gain * 2, `${soft.gain} then ${hard.gain}`);
  assert.ok(dieClick(hit(1e9), 1, 1000, 0).gain <= 0.5, "and never past its ceiling");
});

test("a muted table hears nothing, and a quiet one hears less", () => {
  assert.equal(dieClick(hit(6000), 0, 1000, 0), null);
  assert.equal(dieClick(hit(6000), Number.NaN, 1000, 0), null);
  assert.ok(dieClick(hit(6000), 0.3, 1000, 0).gain < dieClick(hit(6000), 0.9, 1000, 0).gain);
});

test("a die that is only settling makes no sound", () => {
  assert.equal(dieClick(hit(100), 1, 1000, 0), null);
  assert.equal(dieClick(hit(Number.NaN), 1, 1000, 0), null);
});

test("touches in one frame are one click", () => {
  assert.equal(dieClick(hit(6000), 1, 1010, 1000), null);
  assert.ok(dieClick(hit(6000), 1, 1040, 1000));
});

test("a die against a die rings higher than one against the felt", () => {
  assert.ok(dieClick(hit(4000, "die"), 1, 1000, 0).frequency > dieClick(hit(4000, "table"), 1, 1000, 0).frequency);
});

console.log(`dice-sound: ${passed} passed`);
