import assert from "node:assert/strict";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
const { abilityRequestGuard } = await import("../src/app/characters/builder/ability-request-guard.ts");

const guard = abilityRequestGuard();
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};
let scores = "initial";
async function applyWhenCurrent(id, answer) {
  const value = await answer;
  if (guard.finish(id)) scores = value;
}

// A server answer in flight cannot undo the player's method change.
const first = guard.begin();
assert.notEqual(first, null);
assert.equal(guard.begin(), null, "duplicate requests are suppressed synchronously");
const slow = deferred();
const slowWork = applyWhenCurrent(first, slow.promise);
guard.invalidate();
scores = "point-buy:9";
slow.resolve("old roll");
await slowWork;
assert.equal(scores, "point-buy:9");

// Return to rolling, issue two requests across another method change, and
// receive them out of order. An old answer must not finish the newer one.
const older = guard.begin();
const oldAnswer = deferred();
const oldWork = applyWhenCurrent(older, oldAnswer.promise);
guard.invalidate();
const newer = guard.begin();
const newAnswer = deferred();
const newWork = applyWhenCurrent(newer, newAnswer.promise);
oldAnswer.resolve("old roll");
await oldWork;
assert.equal(scores, "point-buy:9");
assert.equal(guard.begin(), null, "the newer request is still in flight");
newAnswer.resolve("new roll");
await newWork;
assert.equal(scores, "new roll");

// Navigation invalidates pending requests even if the answer eventually
// arrives after the user has left the step or page.
const navigation = guard.begin();
const late = deferred();
const navigationWork = applyWhenCurrent(navigation, late.promise);
guard.invalidate();
late.resolve("after navigation");
await navigationWork;
assert.equal(scores, "new roll");
