import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);
const { turnCallFit } = await import("../src/lib/dm/turn-fit.ts");

assert.deepEqual(turnCallFit({ contextTrace: { shape: { historyStart: 2, historyEnd: 5, promptMessages: 7 } } }), {
  history: { start: 2, end: 5 }, protectFrom: 7,
});
assert.deepEqual(turnCallFit({ contextTrace: { shape: { historyStart: 2, historyEnd: 2, promptMessages: 5 } } }), { protectFrom: 5 });
assert.deepEqual(turnCallFit({ contextTrace: null }), { protectFrom: 1 });
console.log("turn-fit-boundary: tests passed");
