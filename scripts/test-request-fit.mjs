// The whole-request fit (docs/agent-context-efficiency-audit-2026-10-17.md
// F01, F04): every request is sized with its tools and framing against the
// window the model really has, history gives way oldest first, the newest
// line is clipped rather than dropped, a turn's own calls are never dropped,
// results before the latest call shrink without losing their numbers, and a
// request that cannot fit is refused with the numbers that say why. Also the
// token calibration that scales the estimate by what backends report, and
// the utility model's circuit breaker.
import assert from "node:assert/strict";
import {
  fitRequest,
  messageTokens,
  requestTokens,
  shrinkToolResult,
  toolDefinitionTokens,
  REQUEST_FRAMING_TOKENS,
} from "../src/lib/dm/request-fit.ts";
import { calibrationFor, noteRefusedInput, noteReportedInput, planningCalibration, resetCalibration, MAX_CALIBRATION } from "../src/lib/dm/token-calibration.ts";
import { afterFailure, afterSuccess, breakerOpen, CLOSED, FIRST_PAUSE_MS, MAX_PAUSE_MS } from "../src/lib/dm/utility-breaker-logic.ts";

let passed = 0;
const check = (name, fn) => {
  try {
    fn();
  } catch (error) {
    console.error(`FAILED: ${name}`);
    throw error;
  }
  passed += 1;
};

const words = (tokens) => "word ".repeat(Math.ceil((tokens * 4) / 5)).trim();
const tool = (name, size) => ({ type: "function", function: { name, description: words(size), parameters: { type: "object", properties: {} } } });

check("a request counts its messages, its tools and the template's framing", () => {
  const messages = [
    { role: "system", content: words(100) },
    { role: "user", content: words(50) },
  ];
  const tools = [tool("a", 200)];
  assert.equal(requestTokens(messages, tools), messageTokens(messages[0]) + messageTokens(messages[1]) + toolDefinitionTokens(tools) + REQUEST_FRAMING_TOKENS);
  assert.ok(toolDefinitionTokens(tools) >= 200);
  // An assistant's tool calls are counted too.
  const withCalls = { role: "assistant", content: "", tool_calls: [{ id: "1", type: "function", function: { name: "x", arguments: JSON.stringify({ long: words(80) }) } }] };
  assert.ok(messageTokens(withCalls) > 80);
});

check("a request that fits goes whole, with the reply capped to what the window leaves", () => {
  const messages = [
    { role: "system", content: words(1_000) },
    { role: "user", content: words(100) },
  ];
  const fit = fitRequest(messages, { windowTokens: 4_000, minOutputTokens: 512, maxOutputTokens: 16_384 });
  assert.equal(fit.ok, true);
  assert.equal(fit.dropped, 0);
  assert.equal(fit.clipped, 0);
  assert.equal(fit.outputTokens, 4_000 - fit.promptTokens, "the cap is the room left, not the backend's default");
  const small = fitRequest(messages, { windowTokens: 4_000, minOutputTokens: 512, maxOutputTokens: 600 });
  assert.equal(small.outputTokens, 600, "a smaller task cap wins");
});

check("history gives way oldest first and the newest line is clipped, both ends kept", () => {
  const history = Array.from({ length: 10 }, (_, index) => ({ role: index % 2 ? "assistant" : "user", content: `Line ${index}. ${words(400)}` }));
  const newest = { role: "user", content: `I ask the guard: ${words(3_000)} and who holds the key?` };
  const messages = [{ role: "system", content: words(1_000) }, ...history, newest, { role: "user", content: "[Director] steer" }];
  const end = 1 + history.length + 1;
  const fit = fitRequest(messages, {
    windowTokens: 3_000,
    minOutputTokens: 512,
    maxOutputTokens: 4_096,
    history: { start: 1, end },
    protectFrom: messages.length,
  });
  assert.equal(fit.ok, true, fit.reason);
  assert.equal(fit.dropped, history.length, "every older line went");
  assert.equal(fit.clipped, 1, "the newest was cut");
  assert.equal(fit.messages.length, 3, "system, the clipped newest, the director's line");
  assert.equal(fit.messages[0].content, messages[0].content, "the system prompt is never cut");
  assert.match(fit.messages[1].content, /^I ask the guard/);
  assert.match(fit.messages[1].content, /who holds the key\?$/);
  assert.match(fit.messages[1].content, /left out to fit the model's window/);
  assert.equal(fit.messages[2].content, "[Director] steer", "what follows the transcript is never dropped");
  assert.ok(fit.promptTokens + 512 <= 3_000);
});

check("a turn's own calls are never dropped; older results shrink, the latest stays whole", () => {
  const longResult = JSON.stringify({ ok: true, total: 17, hit: true, damage: 9, note: words(900), log: Array.from({ length: 40 }, (_, i) => `entry ${i}`) });
  const latest = JSON.stringify({ ok: true, total: 4, note: words(300) });
  const messages = [
    { role: "system", content: words(800) },
    { role: "user", content: words(200) },
    { role: "assistant", content: "", tool_calls: [{ id: "a", type: "function", function: { name: "pc_attack", arguments: "{}" } }] },
    { role: "tool", tool_call_id: "a", content: longResult },
    { role: "assistant", content: "", tool_calls: [{ id: "b", type: "function", function: { name: "request_roll", arguments: "{}" } }] },
    { role: "tool", tool_call_id: "b", content: latest },
  ];
  const fit = fitRequest(messages, {
    windowTokens: requestTokens(messages) - 400 + 512,
    minOutputTokens: 512,
    maxOutputTokens: 2_048,
    history: { start: 1, end: 2 },
    protectFrom: 2,
  });
  assert.equal(fit.ok, true, fit.reason);
  assert.equal(fit.messages.length, messages.length, "no call or result was dropped");
  const shrunk = JSON.parse(fit.messages[3].content);
  assert.equal(shrunk.total, 17, "the numbers survive");
  assert.equal(shrunk.hit, true);
  assert.equal(shrunk.damage, 9);
  assert.ok(shrunk.note.length < 500, "the prose was cut");
  assert.ok(shrunk.log.length <= 13, "the list was cut");
  assert.equal(fit.messages[5].content, latest, "the latest result is whole");
  for (const [index, message] of fit.messages.entries()) {
    if (message.role === "tool") {
      assert.equal(fit.messages[index - 1].role, "assistant", "every result still follows its call");
    }
  }
});

check("a request that cannot fit is refused with the numbers", () => {
  const messages = [{ role: "system", content: words(6_000) }, { role: "user", content: "hello" }];
  const tools = [tool("big", 4_000)];
  const fit = fitRequest(messages, { windowTokens: 8_192, tools, minOutputTokens: 1_024, maxOutputTokens: 4_096, history: { start: 1, end: 2 }, protectFrom: 2 });
  assert.equal(fit.ok, false);
  assert.ok(fit.needTokens > 8_192);
  assert.match(fit.reason, /needs about [\d,]+ tokens/);
  assert.match(fit.reason, /of tool definitions/);
  assert.match(fit.reason, /window is 8,192/);
  assert.equal(fit.messages[0].content, messages[0].content, "the system prompt was not cut to make it fit");
});

check("utility work with one big input is clipped at its middle", () => {
  const messages = [
    { role: "system", content: "Summarize." },
    { role: "user", content: `BEGIN ${words(10_000)} END` },
  ];
  const fit = fitRequest(messages, { windowTokens: 4_096, minOutputTokens: 512, maxOutputTokens: 1_024 });
  assert.equal(fit.ok, true, fit.reason);
  assert.equal(fit.clipped >= 1, true);
  assert.match(fit.messages[1].content, /^BEGIN /);
  assert.match(fit.messages[1].content, / END$/);
  assert.ok(fit.promptTokens + 512 <= 4_096);
});

// It gave up after four clips, one message a clip: an Ask with eight long
// passages was refused though every one of them still had text to give
// (audit 2026-12-06, D12: 265 of 500 such requests).
check("utility work is clipped message after message until it fits, however many it takes", () => {
  const messages = [
    { role: "system", content: words(150) },
    ...Array.from({ length: 8 }, (_, index) => ({ role: index % 2 ? "assistant" : "user", content: `M${index} ${words(1_500)} END${index}` })),
  ];
  // What the request costs with every long message at its 400-character floor.
  const floor = requestTokens(messages.map((message) => (message.role === "system" ? message : { ...message, content: "x".repeat(400) })));
  const fit = fitRequest(messages, { windowTokens: floor + 1_200, minOutputTokens: 512, maxOutputTokens: 4_096 });
  assert.equal(fit.ok, true, fit.reason);
  assert.ok(fit.clipped >= 8, `every message gave some of its middle (${fit.clipped} clips)`);
  fit.messages.slice(1).forEach((message, index) => {
    assert.ok(message.content.startsWith(`M${index} `) && message.content.endsWith(` END${index}`), "both ends of each are kept");
    assert.ok(message.content.length >= 400, "none is cut under its floor");
  });
  assert.equal(fit.messages[0], messages[0], "the system prompt is untouched");
  const tight = fitRequest(messages, { windowTokens: floor + 100, minOutputTokens: 512, maxOutputTokens: 4_096 });
  assert.equal(tight.ok, false, "a request that cannot fit with every message at its floor is still refused");
});

check("calibration scales the estimate up when a backend counts more", () => {
  const messages = [{ role: "system", content: words(2_000) }, { role: "user", content: "x" }];
  const plain = fitRequest(messages, { windowTokens: 3_000, minOutputTokens: 512, maxOutputTokens: 1_024 });
  assert.equal(plain.ok, true);
  const scaled = fitRequest(messages, { windowTokens: 3_000, minOutputTokens: 512, maxOutputTokens: 1_024, calibration: 1.4 });
  assert.equal(scaled.ok, false, "the same request no longer fits once the estimate is known to run low");
});

check("the learned ratio rises with reports, is capped, ignores cached reports, and never lowers below 1", () => {
  resetCalibration();
  assert.equal(calibrationFor("k"), 1);
  noteReportedInput("k", 1_000, 1_000);
  assert.equal(calibrationFor("k"), 1);
  for (let i = 0; i < 20; i += 1) noteReportedInput("k", 1_000, 1_500);
  assert.ok(calibrationFor("k") > 1.4 && calibrationFor("k") <= 1.5);
  for (let i = 0; i < 20; i += 1) noteReportedInput("k", 1_000, 5_000);
  assert.equal(calibrationFor("k"), MAX_CALIBRATION, "capped");
  noteReportedInput("k", 1_000, 100);
  assert.equal(calibrationFor("k"), MAX_CALIBRATION, "a cached report says nothing of the tokenizer");
  resetCalibration();
  for (let i = 0; i < 10; i += 1) noteReportedInput("o", 1_000, 1_300);
  const before = calibrationFor("o");
  noteReportedInput("o", 1_000, 900, { partialReport: true });
  assert.equal(calibrationFor("o"), before, "a backend that counts only part of the prompt never lowers it");
  for (let i = 0; i < 40; i += 1) noteReportedInput("p", 1_000, 800);
  assert.equal(calibrationFor("p"), 1, "a tokenizer that does better than four characters leaves the estimate alone");
  resetCalibration();
});

check("the ratio learns both ways: it follows the latest big report down, and small calls teach it nothing", () => {
  resetCalibration();
  // The turn of 2026-12-23: a ratio pushed to the cap stuck while the real
  // prompt was about what was estimated, and a 50K prompt was refused as 65K.
  for (let i = 0; i < 20; i += 1) noteReportedInput("route", 18_000, 40_000);
  assert.equal(calibrationFor("route"), MAX_CALIBRATION);
  noteReportedInput("route", 18_000, 18_800);
  assert.ok(Math.abs(calibrationFor("route") - 18_800 / 18_000) < 1e-9, `it dropped to the latest real usage (${calibrationFor("route")})`);
  // Small utility calls whose fixed template overhead doubles them say nothing of a big prompt.
  resetCalibration();
  for (let i = 0; i < 30; i += 1) noteReportedInput("route", 300, 700);
  assert.equal(calibrationFor("route"), 1, "small requests are not sampled");
  // A refusal's step is corrected by the next big answered call.
  noteRefusedInput("route", 18_000, null);
  assert.ok(calibrationFor("route") > 1);
  noteReportedInput("route", 18_000, 17_000);
  assert.equal(calibrationFor("route"), 1);
  // A guessed ratio nobody has confirmed for a long while is forgotten; one
  // the server counted stands over a break, and any size may teach it anew.
  noteRefusedInput("route", 18_000, null);
  noteReportedInput("german", 18_000, 22_500);
  for (let i = 0; i < 20; i += 1) noteReportedInput("german", 18_000, 22_500);
  const counted = calibrationFor("german");
  assert.ok(counted > 1.2);
  const realNow = Date.now;
  Date.now = () => realNow() + 31 * 60_000;
  try {
    assert.equal(calibrationFor("route"), 1, "a stale guess is forgotten");
    assert.equal(calibrationFor("german"), counted, "a counted ratio stands over a break");
    noteReportedInput("german", 3_000, 3_150);
    assert.ok(Math.abs(calibrationFor("german") - 1.05) < 1e-9, "after it, a smaller table may teach the route again");
  } finally {
    Date.now = realNow;
  }
  resetCalibration();
});

check("the claims reader's small English request does not undo what a big transcript taught", () => {
  resetCalibration();
  for (let i = 0; i < 20; i += 1) noteReportedInput("route", 45_000, 56_250);
  const learned = calibrationFor("route");
  assert.ok(learned > 1.24);
  noteReportedInput("route", 2_500, 2_550);
  assert.equal(calibrationFor("route"), learned);
  noteReportedInput("route", 40_000, 44_000);
  assert.ok(Math.abs(calibrationFor("route") - 1.1) < 1e-9, "a request of the same kind does");
  resetCalibration();
});

check("the ratio the prompt is packed by holds still while the learned one moves a little", () => {
  resetCalibration();
  assert.equal(planningCalibration("route"), 1);
  noteRefusedInput("route", 40_000, 48_400);
  const planned = planningCalibration("route");
  assert.ok(planned >= 1.21 && planned <= 1.26, `rounded up (${planned})`);
  for (const counted of [47_600, 48_300, 47_000, 48_800]) {
    noteReportedInput("route", 40_000, counted);
    assert.equal(planningCalibration("route"), planned, `${counted} moved it`);
    assert.ok(planned >= calibrationFor("route"));
  }
  noteReportedInput("route", 40_000, 40_400);
  assert.ok(planningCalibration("route") <= 1.06, "it comes down once the ratio has fallen well below");
  noteRefusedInput("route", 40_000, 52_000);
  assert.ok(planningCalibration("route") >= 1.3, "and rises at once");
  resetCalibration();
});

check("an exact calibration may be under 1; a learned one never is", () => {
  const messages = [{ role: "system", content: words(2_000) }, { role: "user", content: "x" }];
  const options = { windowTokens: 2_300, minOutputTokens: 256, maxOutputTokens: 512 };
  assert.equal(fitRequest(messages, { ...options, calibration: 0.8 }).ok, false, "a learned ratio under 1 is raised to 1");
  assert.equal(fitRequest(messages, { ...options, calibration: 0.8, calibrationIsExact: true }).ok, true, "the server's own count is taken as it is");
});

check("a refusal for size teaches the ratio at once from the server's count, or a step at a time without one", () => {
  resetCalibration();
  assert.equal(noteRefusedInput("r", 10_000, 12_500), 1.25, "the server's own count of the request is the ratio");
  assert.equal(noteRefusedInput("r", 10_000, 11_000), 1.25, "a refusal never lowers it");
  assert.equal(noteRefusedInput("r", 10_000, 50_000), MAX_CALIBRATION, "capped as the reports are");
  resetCalibration();
  const once = noteRefusedInput("s", 10_000, null);
  assert.ok(once > 1.1 && once < 1.2, `a refusal with no count raises it a step (${once})`);
  const twice = noteRefusedInput("s", 10_000, null);
  assert.ok(twice > once, "and the next one another");
  for (let i = 0; i < 10; i += 1) noteRefusedInput("s", 10_000, null);
  assert.equal(calibrationFor("s"), MAX_CALIBRATION);
  resetCalibration();
});

check("shrinking keeps JSON readable and numbers exact", () => {
  const result = shrinkToolResult(JSON.stringify({ a: 1, b: "x".repeat(5_000), c: [1, 2, 3] }));
  const parsed = JSON.parse(result);
  assert.equal(parsed.a, 1);
  assert.deepEqual(parsed.c, [1, 2, 3]);
  assert.ok(parsed.b.length <= 400);
  assert.ok(shrinkToolResult("not json " + "y".repeat(5_000)).length < 2_000);
});

check("a failing utility model is skipped for a while, longer each time, and a success closes it", () => {
  const t0 = 1_000_000;
  let state = CLOSED;
  state = afterFailure(state, t0);
  assert.equal(breakerOpen(state, t0), false, "one failure does not open it");
  state = afterFailure(state, t0);
  assert.equal(breakerOpen(state, t0 + 1), true, "two in a row open it");
  assert.equal(breakerOpen(state, t0 + FIRST_PAUSE_MS + 1), false, "the pause ends: the next call is the probe");
  state = afterFailure(state, t0 + FIRST_PAUSE_MS + 1);
  assert.equal(state.pauseMs, FIRST_PAUSE_MS * 2, "a failed probe doubles the pause");
  for (let i = 0; i < 10; i += 1) state = afterFailure(state, t0);
  assert.equal(state.pauseMs, MAX_PAUSE_MS, "up to the ceiling");
  assert.deepEqual(afterSuccess(), CLOSED);
});


for (const windowTokens of [8_192, 16_384, 32_768, 65_536]) {
  check(`${windowTokens}: repeated fits drop history and shrink only old tool results`, () => {
    const oldResult = JSON.stringify({ total: 17, note: words(2_000) });
    const latestResult = JSON.stringify({ total: 9, note: words(300) });
    const messages = [
      { role: "system", content: words(windowTokens - 3_000) },
      ...Array.from({ length: 5 }, (_, i) => ({ role: "user", content: `history ${i} ${words(450)}` })),
      { role: "user", content: "protected instruction" },
      { role: "assistant", content: "", tool_calls: [{ id: "old" }] },
      { role: "tool", tool_call_id: "old", content: oldResult },
      { role: "assistant", content: "", tool_calls: [{ id: "latest" }] },
      { role: "tool", tool_call_id: "latest", content: latestResult },
    ];
    const options = { windowTokens, minOutputTokens: 1_024, maxOutputTokens: 2_048, history: { start: 1, end: 6 }, protectFrom: 7 };
    for (let pass = 0; pass < 2; pass += 1) {
      const fit = fitRequest(messages, options);
      assert.equal(fit.ok, true, fit.reason);
      assert.ok(fit.dropped > 0);
      assert.ok(fit.clipped > 0);
      assert.equal(fit.messages.find((m) => m.content === "protected instruction")?.content, "protected instruction");
      assert.equal(JSON.parse(fit.messages.find((m) => m.tool_call_id === "old").content).total, 17);
      assert.ok(fit.messages.find((m) => m.tool_call_id === "old").content.length < oldResult.length);
      assert.equal(fit.messages.find((m) => m.tool_call_id === "latest").content, latestResult);
      assert.ok(fit.promptTokens + 1_024 <= windowTokens);
      assert.equal(messages[8].content, oldResult, "fitting never changes the stored turn");
      messages.push({ role: "assistant", content: "continued" });
    }
  });
}

check("history boundaries never split a tool exchange or remove protected messages", () => {
  const messages = [
    { role: "system", content: words(1_000) },
    { role: "user", content: words(1_000) },
    { role: "assistant", content: "", tool_calls: [{ id: "a" }] },
    { role: "tool", tool_call_id: "a", content: words(2_000) },
    { role: "user", content: "protected" },
  ];
  const fit = fitRequest(messages, { windowTokens: 2_000, minOutputTokens: 512, maxOutputTokens: 1_024, history: { start: 1, end: 4 }, protectFrom: 3 });
  assert.ok(fit.messages.some((m) => m.tool_calls), "a call whose result is protected stays");
  assert.ok(fit.messages.some((m) => m.tool_call_id === "a"));
  assert.ok(fit.messages.some((m) => m.content === "protected"));
});

check("whole historical tool exchanges leave together", () => {
  const messages = [
    { role: "system", content: words(500) },
    { role: "user", content: words(900) },
    { role: "assistant", content: "", tool_calls: [{ id: "a" }, { id: "b" }] },
    { role: "tool", tool_call_id: "a", content: words(900) },
    { role: "tool", tool_call_id: "b", content: words(900) },
    { role: "user", content: "latest history" },
    { role: "user", content: "protected instruction" },
  ];
  const fit = fitRequest(messages, { windowTokens: 2_000, minOutputTokens: 512, maxOutputTokens: 1_024, history: { start: 1, end: 6 }, protectFrom: 6 });
  assert.equal(fit.ok, true, fit.reason);
  assert.equal(fit.dropped, 4);
  assert.deepEqual(fit.messages.map((m) => m.content), [messages[0].content, "latest history", "protected instruction"]);
});

check("an image-bearing utility message is never converted to text to make it fit", () => {
  const content = [{ type: "text", text: words(5_000) }, { type: "image_url", image_url: { url: "data:image/png;base64,test" } }];
  const fit = fitRequest([{ role: "system", content: "Describe." }, { role: "user", content }], { windowTokens: 2_000, minOutputTokens: 512, maxOutputTokens: 1_024 });
  assert.equal(fit.ok, true, fit.reason);
  assert.deepEqual(fit.messages[1].content[1], content[1]);
  assert.ok(fit.messages[1].content[0].text.length < content[0].text.length);
  assert.ok(fit.promptTokens + 512 <= 2_000);
});

check("the newest result stays whole even when its call precedes the protected boundary", () => {
  const result = JSON.stringify({ note: words(2_000) });
  const messages = [
    { role: "system", content: words(500) },
    { role: "assistant", content: "", tool_calls: [{ id: "latest" }] },
    { role: "tool", tool_call_id: "latest", content: result },
  ];
  const fit = fitRequest(messages, { windowTokens: 2_000, minOutputTokens: 512, maxOutputTokens: 1_024, protectFrom: 2 });
  assert.equal(fit.ok, false);
  assert.equal(fit.messages[2].content, result);
});

check("utility fitting skips an image message that cannot shrink and clips another message", () => {
  const image = { type: "image_url", image_url: { url: "data:image/png;base64,test" } };
  const illustrated = { role: "user", content: [
    { type: "text", text: "a".repeat(320) },
    image,
    { type: "text", text: "b".repeat(320) },
  ] };
  const plain = { role: "user", content: "wxyz ".repeat(280) };
  const messages = [{ role: "system", content: "Short instructions." }, illustrated, plain];
  assert.ok(messageTokens(illustrated) > messageTokens(plain));
  const minOutputTokens = 50;
  const windowTokens = requestTokens(messages) + minOutputTokens - 130;
  const fit = fitRequest(messages, { windowTokens, minOutputTokens, maxOutputTokens: 200 });
  assert.equal(fit.ok, true, fit.reason);
  assert.equal(fit.clipped, 1);
  assert.deepEqual(fit.messages[1], illustrated);
  assert.ok(fit.messages[2].content.length < plain.content.length);
  assert.ok(fit.promptTokens + minOutputTokens <= windowTokens);
});

check("utility fitting still clips a long tool result, as an Ask's archive search hands back", () => {
  const archive = `READ-ONLY DATA START\n${words(9_000)}\nREAD-ONLY DATA END`;
  const messages = [
    { role: "system", content: words(600) },
    { role: "user", content: `READ-ONLY DATA START\n${words(300)}\nREAD-ONLY DATA END\n\nQUESTION: who is Mara?` },
    { role: "assistant", content: "", tool_calls: [{ id: "s", type: "function", function: { name: "search_campaign_records", arguments: "{}" } }] },
    { role: "tool", tool_call_id: "s", content: archive },
  ];
  const fit = fitRequest(messages, { windowTokens: 8_192, minOutputTokens: 1_024, maxOutputTokens: 4_096 });
  assert.equal(fit.ok, true, fit.reason);
  assert.equal(fit.messages[3].tool_call_id, "s");
  assert.ok(fit.messages[3].content.length < archive.length);
  assert.ok(fit.messages[3].content.endsWith("READ-ONLY DATA END"));
});

// One turn near its window (audit 2026-12-06, D7). Each call is fitted again
// from the whole conversation, which has grown by the turn's own calls and
// results; dropping only what each call needed moved the transcript's first
// kept line on every call, and the server read everything after it again.
const turnNearWindow = () => {
  const line = (index) => ({ role: index % 2 ? "assistant" : "user", content: `LINE${index} ${words(340)}` });
  const conversation = [{ role: "system", content: words(30_000) }, { role: "user", content: words(13_000) }, ...Array.from({ length: 52 }, (_, index) => line(index))];
  const shape = { history: { start: 2, end: conversation.length }, protectFrom: conversation.length };
  const grow = (call) => {
    conversation.push({ role: "assistant", content: "", tool_calls: [{ id: `t${call}`, type: "function", function: { name: "pc_attack", arguments: JSON.stringify({ characterId: "pc", targetEnemyId: "e1" }) } }] });
    conversation.push({ role: "tool", tool_call_id: `t${call}`, content: JSON.stringify({ ok: true, total: 17, text: words(600) }) });
  };
  return { conversation, shape, grow, firstKept: (fit) => String(fit.messages[2].content).split(" ")[0] };
};
const WINDOW = { windowTokens: 65_536, minOutputTokens: 4_096, maxOutputTokens: Number.MAX_SAFE_INTEGER };

check("a turn's calls keep the transcript's first line once one of them has dropped history", () => {
  const { conversation, shape, grow, firstKept } = turnNearWindow();
  const fits = [];
  let dropped = 0;
  for (let call = 0; call < 4; call += 1) {
    const fit = fitRequest(conversation, { ...WINDOW, ...shape, alreadyDropped: dropped, dropHeadroomTokens: 4_000 });
    assert.equal(fit.ok, true, fit.reason);
    dropped = Math.max(dropped, fit.dropped);
    fits.push(fit);
    grow(call);
  }
  assert.equal(fits[0].dropped, 0, "the turn opens whole");
  assert.ok(fits[1].dropped > 0, "its second call has to drop");
  assert.deepEqual(fits.slice(2).map((fit) => fit.dropped), [fits[1].dropped, fits[1].dropped], "and the later calls drop no more");
  assert.deepEqual(fits.slice(1).map(firstKept), Array(3).fill(firstKept(fits[1])), "so the transcript starts on the same line for the rest of the turn");
  const room = WINDOW.windowTokens - WINDOW.minOutputTokens;
  assert.ok(fits[1].promptTokens <= room - 4_000, "the first drop went down to the lower mark");
  assert.ok(fits[1].promptTokens > room - 4_000 - 500, "and no further than a line past it");
  // Without the carried cut and the mark, every call cut somewhere else.
  const before = turnNearWindow();
  const cuts = [];
  for (let call = 0; call < 4; call += 1) {
    cuts.push(before.firstKept(fitRequest(before.conversation, { ...WINDOW, ...before.shape })));
    before.grow(call);
  }
  assert.equal(new Set(cuts).size, 4, "the case this guards: four calls, four first lines");
});

check("lines an earlier call left out stay out even when the request would now fit with them", () => {
  const { conversation, shape, firstKept } = turnNearWindow();
  const whole = fitRequest(conversation, { ...WINDOW, ...shape });
  assert.equal(whole.dropped, 0);
  const carried = fitRequest(conversation, { ...WINDOW, ...shape, alreadyDropped: 6, dropHeadroomTokens: 4_000 });
  assert.equal(carried.ok, true);
  assert.equal(carried.dropped, 6, "the estimate fell between two calls; the cut does not move back");
  assert.equal(firstKept(carried), "LINE6");
  assert.equal(carried.messages.length, conversation.length - 6);
});

check("a later call that cannot fit behind the carried cut drops more, down to the mark again", () => {
  const { conversation, shape, grow } = turnNearWindow();
  for (let call = 0; call < 12; call += 1) grow(call);
  const fit = fitRequest(conversation, { ...WINDOW, ...shape, alreadyDropped: 3, dropHeadroomTokens: 4_000 });
  assert.equal(fit.ok, true, fit.reason);
  assert.ok(fit.dropped > 3);
  assert.ok(fit.promptTokens <= WINDOW.windowTokens - WINDOW.minOutputTokens - 4_000);
  assert.equal(fit.messages.at(-1).tool_call_id, "t11", "the turn's own work is all there");
});

check("the lower mark is room to spare, never a reason to refuse or to drop the newest line", () => {
  const messages = [
    { role: "system", content: words(2_000) },
    { role: "user", content: `OLD ${words(400)}` },
    { role: "assistant", content: `MID ${words(400)}` },
    { role: "user", content: `NEW ${words(400)}` },
  ];
  // Fits only with the oldest line out; the mark would have every line out.
  const fit = fitRequest(messages, { windowTokens: 3_600, minOutputTokens: 512, maxOutputTokens: 4_096, history: { start: 1, end: 4 }, protectFrom: 4, dropHeadroomTokens: 4_000 });
  assert.equal(fit.ok, true, fit.reason);
  assert.equal(fit.dropped, 2, "down to the newest line and no further");
  assert.match(fit.messages.at(-1).content, /^NEW /, "which is whole");
  assert.equal(fit.clipped, 0);
  // A carried cut larger than the transcript still leaves its newest line.
  const over = fitRequest(messages, { windowTokens: 8_000, minOutputTokens: 512, maxOutputTokens: 4_096, history: { start: 1, end: 4 }, protectFrom: 4, alreadyDropped: 9 });
  assert.equal(over.dropped, 2);
  assert.match(over.messages.at(-1).content, /^NEW /);
});

check("tools the backend itself counted are charged at that count, unscaled, and the estimate otherwise", () => {
  const messages = [
    { role: "system", content: words(100) },
    { role: "user", content: words(50) },
  ];
  const tools = [tool("a", 400)];
  const estimate = toolDefinitionTokens(tools);
  const text = requestTokens(messages);
  assert.equal(requestTokens(messages, tools), text + estimate);
  assert.equal(requestTokens(messages, tools, 120), text + 120, "the count stands in for the estimate");
  // Counted lower: the request costs less, and the reply gets the difference.
  const byEstimate = fitRequest(messages, { windowTokens: 4_000, tools, minOutputTokens: 256, maxOutputTokens: 8_000 });
  const byCount = fitRequest(messages, { windowTokens: 4_000, tools, minOutputTokens: 256, maxOutputTokens: 8_000, toolTokens: 120 });
  assert.equal(byEstimate.promptTokens, text + estimate);
  assert.equal(byCount.promptTokens, text + 120);
  assert.equal(byCount.outputTokens - byEstimate.outputTokens, estimate - 120);
  // The calibration scales what is estimated, the messages, and never the count.
  const scaled = fitRequest(messages, { windowTokens: 4_000, tools, minOutputTokens: 256, maxOutputTokens: 8_000, toolTokens: 120, calibration: 1.5 });
  assert.equal(scaled.promptTokens, Math.ceil(text * 1.5) + 120);
  assert.equal(fitRequest(messages, { windowTokens: 4_000, tools, minOutputTokens: 256, maxOutputTokens: 8_000, calibration: 1.5 }).promptTokens, Math.ceil((text + estimate) * 1.5), "uncounted, the whole estimate is scaled as before");
  // Counted higher than the estimate, a request the estimate let through is refused, with the count in the reason.
  const tight = { windowTokens: text + estimate + 300, tools, minOutputTokens: 256, maxOutputTokens: 8_000 };
  assert.equal(fitRequest(messages, tight).ok, true);
  const refused = fitRequest(messages, { ...tight, toolTokens: estimate + 400 });
  assert.equal(refused.ok, false);
  assert.match(refused.reason, new RegExp(`${(estimate + 400).toLocaleString("en-US")} of tool definitions`));
  // A count with no tools to charge it for is nothing.
  assert.equal(fitRequest(messages, { windowTokens: 4_000, minOutputTokens: 256, maxOutputTokens: 8_000, toolTokens: 500 }).promptTokens, text);
});

console.log(`request-fit: ${passed} tests passed`);
