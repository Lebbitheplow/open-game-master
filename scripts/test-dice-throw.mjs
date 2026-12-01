// Throwing a digital die (src/lib/dice/throw-logic.ts): whether a drag that
// ended was a throw, and where the die flies. The gesture only releases the
// roll; the server draws the number, so nothing here touches dice.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { judgeRelease, throwFlight, THROW_MIN_DISTANCE, THROW_MIN_SPEED, THROW_SLOP, THROW_FLIGHT_MS } = await import("../src/lib/dice/throw-logic.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

// A straight drag: `px` pixels along (ux, uy) over `ms` milliseconds.
function drag(px, ms, ux = 1, uy = 0, steps = 10) {
  return Array.from({ length: steps + 1 }, (_, index) => ({
    x: 100 + (ux * px * index) / steps,
    y: 100 + (uy * px * index) / steps,
    at: 1_000 + (ms * index) / steps,
  }));
}

test("a press that never moved is not a throw", () => {
  assert.equal(judgeRelease([]).thrown, false);
  assert.equal(judgeRelease([{ x: 5, y: 5, at: 0 }]).thrown, false);
  assert.equal(judgeRelease(drag(THROW_SLOP - 2, 40)).thrown, false);
  // A wobble under the slop, however fast, is still a press.
  assert.equal(judgeRelease(drag(THROW_SLOP - 1, 5)).thrown, false);
});

test("a flick is a throw, however short", () => {
  const flick = judgeRelease(drag(40, 60));
  assert.equal(flick.thrown, true);
  assert.ok(flick.speed >= THROW_MIN_SPEED, String(flick.speed));
  assert.ok(Math.abs(flick.vy) < 1e-9 && flick.vx > 0);
});

test("a die carried well clear of its well and let go is a throw, however slowly", () => {
  const carried = judgeRelease(drag(THROW_MIN_DISTANCE + 20, 2_000));
  assert.ok(carried.speed < THROW_MIN_SPEED);
  assert.equal(carried.thrown, true);
});

test("a die picked up and set back down beside its well is not", () => {
  const nudged = judgeRelease(drag(THROW_MIN_DISTANCE - 30, 1_500));
  assert.equal(nudged.thrown, false);
  // Dragged out fast, then brought to rest near the well before letting go:
  // the speed is read from the last moments, not the whole drag.
  const out = drag(60, 80);
  const last = out[out.length - 1];
  const rested = [...out, { x: last.x - 20, y: last.y, at: last.at + 300 }, { x: last.x - 20, y: last.y, at: last.at + 700 }];
  const judged = judgeRelease(rested);
  assert.ok(judged.speed < THROW_MIN_SPEED, String(judged.speed));
  assert.equal(judged.thrown, false);
});

test("the die flies on the way it was thrown, farther for a harder throw", () => {
  const soft = throwFlight(judgeRelease(drag(40, 90)));
  const hard = throwFlight(judgeRelease(drag(200, 90)));
  assert.ok(soft.dx > 0 && Math.abs(soft.dy) < 1e-6);
  assert.ok(hard.dx > soft.dx, `${hard.dx} > ${soft.dx}`);
  assert.equal(soft.ms, THROW_FLIGHT_MS);
  // Bounded both ways: a tap of a throw still leaves the hand, and the
  // hardest stays near the screen.
  assert.ok(soft.dx >= 140);
  assert.ok(throwFlight(judgeRelease(drag(900, 60))).dx <= 520);
  const left = throwFlight(judgeRelease(drag(120, 90, -1, 0)));
  assert.ok(left.dx < 0 && left.turns < 0, "thrown left, it spins the other way");
  const down = throwFlight(judgeRelease(drag(120, 90, 0, 1)));
  assert.ok(down.dy > 0 && Math.abs(down.dx) < 1e-6);
});

test("a die let go at rest is tossed up the screen, toward the table", () => {
  const carried = drag(THROW_MIN_DISTANCE + 40, 600);
  const last = carried[carried.length - 1];
  const judged = judgeRelease([...carried, { x: last.x, y: last.y, at: last.at + 400 }]);
  assert.equal(judged.thrown, true);
  const flight = throwFlight(judged);
  assert.ok(flight.dy < 0 && flight.dx === 0, JSON.stringify(flight));
  assert.ok(Math.abs(flight.turns) >= 1);
});

console.log(`test-dice-throw: ${passed} checks passed`);
