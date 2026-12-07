import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);
const { turnCallFit, turnCallOptions, turnDropHeadroomTokens } = await import("../src/lib/dm/turn-fit.ts");

assert.deepEqual(turnCallFit({ contextTrace: { shape: { historyStart: 2, historyEnd: 5, promptMessages: 7 } } }), {
  history: { start: 2, end: 5 }, protectFrom: 7,
});
assert.deepEqual(turnCallFit({ contextTrace: { shape: { historyStart: 2, historyEnd: 2, promptMessages: 5 } } }), { protectFrom: 5 });
assert.deepEqual(turnCallFit({ contextTrace: null }), { protectFrom: 1 });

// The cut is carried on the turn (audit 2026-12-06, D7): what any earlier
// call of the turn left out of the transcript is left out by the next, so
// the transcript starts on the same line for the whole turn.
const shape = { historyStart: 2, historyEnd: 30, promptMessages: 31 };
assert.deepEqual(turnCallFit({ contextTrace: { shape, calls: [{ dropped: 0 }, { dropped: 7 }, { dropped: 5 }] } }), {
  history: { start: 2, end: 30 }, protectFrom: 31, dropped: 7,
});
assert.deepEqual(turnCallFit({ contextTrace: { shape, calls: [{ dropped: 0 }] } }), { history: { start: 2, end: 30 }, protectFrom: 31 }, "a turn that has dropped nothing carries nothing");
// The room a first drop leaves for the rest of the turn follows the window.
assert.equal(turnDropHeadroomTokens(65_536), 4_000);
assert.equal(turnDropHeadroomTokens(32_768), 2_048);
assert.equal(turnDropHeadroomTokens(16_384), 1_024);
process.env.OPENAI_COMPAT_CONTEXT = "65536";
const campaign = { settings: { textProvider: "custom", localTextModel: "", customBaseUrl: "http://127.0.0.1:9/v1", customModel: "m" } };
const options = turnCallOptions(campaign, { id: "t1", callIndex: 2, contextTrace: { shape, calls: [{ dropped: 7 }] } }, "turn");
assert.deepEqual(options.fit, { history: { start: 2, end: 30 }, protectFrom: 31, dropped: 7, headroomTokens: 4_000 });
console.log("turn-fit-boundary: tests passed");
