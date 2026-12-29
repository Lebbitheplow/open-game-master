// What a tool list costs is asked of the model's own server where it can
// count (src/lib/dm/tool-cost.ts). The estimate charges the tools' JSON at
// four characters a token; a server renders them by the model's template,
// and gpt-oss's writes them at about 0.7 of that: on a live table of
// 2026-12-12 the full set was charged 28,116 tokens and cost 20,304, which on
// a 64K window left a fight 2,000 to 3,000 tokens of transcript out of a
// possible 8,192.
//   - a llama-server is asked once per tool list, and the answer is what the
//     prompt is packed against and what each call is sized by;
//   - which tool profile a window gets still goes by the estimate;
//   - a server that cannot count, or whose answer does not hold up (it left
//     the tools out, it priced them at next to nothing), changes nothing.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-tool-cost");
const { trustedToolCost, toolNames, TOOL_COST_MIN_SHARE, TOOL_COST_MAX_SHARE } = await import("../src/lib/dm/tool-cost-logic.ts");
const { forgetToolCosts, measuredToolTokens } = await import("../src/lib/dm/tool-cost.ts");
const { forgetContextWindows } = await import("../src/lib/model-client.ts");
const { toolDefinitionTokens } = await import("../src/lib/dm/request-fit.ts");
const { promptWindowTokens } = await import("../src/lib/dm/context-budget.ts");
const { dmTurnTools, dmTurnToolTokens, dmTurnTuning } = await import("../src/lib/dm/turn-tools.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");

const tool = (name) => ({ type: "function", function: { name, description: "Does a thing at the table.", parameters: { type: "object", properties: {} } } });

await test("The two counts are believed only when the render holds every tool by name and the cost is a size a template could make", () => {
  const tools = [tool("request_roll"), tool("move_party")];
  const names = toolNames(tools);
  assert.deepEqual(names, ["request_roll", "move_party"]);
  const rendered = "Hello.\nnamespace functions { request_roll move_party }";
  const base = { estimate: 1_000, without: 12, rendered, names };
  assert.equal(trustedToolCost({ ...base, withTools: 712 }), 700);
  assert.equal(trustedToolCost({ ...base, withTools: 1_512 }), 1_500, "a template that writes more than the JSON is believed too");
  assert.equal(trustedToolCost({ ...base, withTools: 712, rendered: "Hello.\nrequest_roll" }), null, "a tool the render left out");
  assert.equal(trustedToolCost({ ...base, withTools: 12 }), null, "tools that cost nothing");
  assert.equal(trustedToolCost({ ...base, withTools: 12 + 1_000 * TOOL_COST_MIN_SHARE - 1 }), null, "too small to be this list");
  assert.equal(trustedToolCost({ ...base, withTools: 12 + 1_000 * TOOL_COST_MAX_SHARE + 1 }), null, "too large to be this list");
  assert.equal(trustedToolCost({ ...base, withTools: Number.NaN }), null);
  assert.equal(trustedToolCost({ ...base, withTools: 712, names: [] }), null, "no tools to find in it");
});

// One turn at a fresh table on the given server: the tools as the turn's
// first call was sized, and as its prompt was packed against them (the
// trace's tools row is the figure taken off the window before any block is
// given room, context-budget.ts promptWindowTokens).
async function playedTurn(options) {
  forgetToolCosts();
  forgetContextWindows();
  const world = await openWorld({ gameSettings: { ttsEnabled: false, dmMode: "ai" } });
  const hero = world.addHero({ name: "Kara", class: "fighter", level: 3 });
  const model = await fakeModel(options);
  model.pointAt(world);
  model.script([reply({ text: "The road bends toward the abbey." })]);
  model.claims([]);
  await model.turn(world, "I walk on.", hero.id, hero.userId);
  const row = getDatabase().prepare(`SELECT context_trace_json FROM dm_turns WHERE campaign_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`).get(world.campaignId);
  const trace = JSON.parse(row.context_trace_json);
  const campaign = world.campaign();
  const sets = [dmTurnTools(campaign, false, false, dmTurnTuning(campaign).leanTools), dmTurnTools(campaign, true, false, dmTurnTuning(campaign).leanTools)];
  const result = {
    model,
    campaign,
    sets,
    estimate: Math.max(...sets.map((set) => toolDefinitionTokens(set))),
    charged: dmTurnToolTokens(campaign),
    packedAgainst: trace.blocks.find((block) => block.kind === "tools")?.tokens,
    callTools: trace.calls[0].toolTokens,
    sentTools: model.requests[0].tools,
    profile: dmTurnTuning(campaign).toolProfile,
  };
  model.close();
  world.close();
  return result;
}

const plain = await playedTurn({});

await test("A server that cannot count is asked nothing, and the tools are charged by the estimate as before", () => {
  assert.deepEqual(plain.model.counted, []);
  assert.equal(plain.charged, plain.estimate);
  assert.equal(plain.packedAgainst, plain.estimate);
  assert.equal(plain.callTools, toolDefinitionTokens(plain.sentTools));
});

await test("A llama-server counts the tools: the prompt is packed against that count and each call is sized by it, while the tool profile still goes by the estimate", async () => {
  const counting = await playedTurn({ counts: { share: 0.7 } });
  assert.ok(counting.model.counted.includes("/apply-template") && counting.model.counted.includes("/tokenize"), `the server was not asked: ${counting.model.counted}`);
  // What the fake's template makes of a list: its JSON at 0.7, four characters a token.
  const cost = (set) => Math.round((JSON.stringify(set).length * 0.7) / 4);
  const expected = Math.max(...counting.sets.map(cost));
  assert.ok(Math.abs(counting.charged - expected) <= 2, `charged ${counting.charged}, the server's count is ${expected}`);
  assert.ok(counting.charged < counting.estimate * 0.75, "the estimate was kept");
  assert.ok(Math.abs(counting.callTools - cost(counting.sentTools)) <= 2, `the call was sized with ${counting.callTools} for its tools, the server's count is ${cost(counting.sentTools)}`);
  // The very first turn was packed against the count: it was asked before the prompt was built.
  assert.equal(counting.packedAgainst, counting.charged);
  // And the room the tools gave back is room for the blocks, to the token.
  assert.equal(promptWindowTokens(65_536, counting.charged) - promptWindowTokens(65_536, plain.charged), plain.charged - counting.charged);
  assert.equal(counting.profile, plain.profile, "the profile changed with the count");
  assert.equal(counting.sentTools.length, plain.sentTools.length);
  // Each list was asked once however many calls sent it: the tools-free count
  // once, then a render and a count for each distinct list (the two the
  // prompt is packed against, and the one the call itself carried).
  const renders = counting.model.counted.filter((path) => path === "/apply-template").length;
  const lists = new Set([...counting.sets, counting.sentTools].map((set) => JSON.stringify(set))).size;
  assert.ok(renders <= 1 + lists, `${renders} renders for ${lists} lists`);
  assert.equal(counting.model.counted.filter((path) => path === "/tokenize").length, renders, "a count for each render");
  // Kept: asked again, the answer comes without the server.
  // Within the rounding of a count less the tools-free count, as above.
  const again = measuredToolTokens({ baseUrl: counting.campaign.settings.customBaseUrl, apiKey: "", model: "fake" }, counting.sets[0]);
  assert.ok(again !== null && Math.abs(again - cost(counting.sets[0])) <= 2, `asked again it says ${again}, the server's count is ${cost(counting.sets[0])}`);
});

await test("A count that does not hold up is not used: a server whose template leaves the tools out, and one that prices them at next to nothing", async () => {
  const blind = await playedTurn({ counts: { share: 0.7, ignoreTools: true } });
  assert.ok(blind.model.counted.length > 0, "the server was not asked");
  assert.equal(blind.charged, blind.estimate, "tools the render left out were priced from it");
  assert.equal(blind.packedAgainst, plain.packedAgainst);
  const cheap = await playedTurn({ counts: { share: 0.1 } });
  assert.equal(cheap.charged, cheap.estimate, "a tenth of the JSON was believed");
  assert.equal(cheap.packedAgainst, plain.packedAgainst);
});

await test("A template that writes the tools larger than their JSON is believed too: the prompt gives the room up", async () => {
  const wordy = await playedTurn({ counts: { share: 1.3 } });
  assert.ok(wordy.charged > wordy.estimate * 1.25, `charged ${wordy.charged} against an estimate of ${wordy.estimate}`);
  assert.equal(wordy.packedAgainst, wordy.charged);
});

finish();
