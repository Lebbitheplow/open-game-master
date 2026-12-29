// Issue #120: the DM prompt was packed against the model's whole window, with
// the tool definitions (~27K tokens on every call) and a thinking model's
// reasoning unaccounted for, so a 64K local model got ~1K to answer in and
// stopped at its output cap. The budget now takes the tool definitions and a
// window-scaled reply reserve off the window before any block is packed.
//
// Two turns through a fake OpenAI-compatible backend that records what it was
// sent:
// 1. a long transcript on a 48K window: the request's messages plus tools, by
//    the budget's own estimate, fit the window less the reply reserve, and the
//    trace names the tool definitions;
// 2. an empty reply with finish_reason "length": the turn logs the cause;
// 3. an agent program, handed the whole catalogue at once, is charged for
//    all of it, and a chat table still for the larger of its two sets;
// 4. the trimmed set keeps room to spare on a 48K window and the full set on
//    a 64K one, so a longer tool description fails here, naming the biggest
//    tools, before it tips those tables into a smaller profile.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-prompt-window-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
const WINDOW = 48_000;
process.env.OPENAI_COMPAT_CONTEXT = String(WINDOW);

register("./lib/register-alias.mjs", import.meta.url);

const { estimateTokens, responseReserveTokens, computeBudgets, promptWindowTokens, HISTORY_MAX_TOKENS } = await import("../src/lib/dm/context-budget.ts");
const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, getCampaignById, setCampaignStatus, updateStorySettings, allocateSeq } =
  await import("../src/lib/db/campaigns.ts");
const { createSheet } = await import("../src/lib/db/sheets.ts");
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { getDmTurn, getLatestDmTurnId } = await import("../src/lib/db/dm-turns.ts");
const { startDmTurn } = await import("../src/lib/dm/turn.ts");
const { dmTurnToolTokens, dmTurnTools, dmTurnToolCatalogue, dmTurnTuning } = await import("../src/lib/dm/turn-tools.ts");
const { toMcpTools } = await import("../src/lib/harness/render.ts");

let mode = "narrate";
const requests = [];
function sse(res, deltas, finish = "stop") {
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  for (const delta of deltas) {
    res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`);
  }
  res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: finish }] })}\n\n`);
  res.end("data: [DONE]\n\n");
}
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    if (!req.url.endsWith("/chat/completions")) {
      res.writeHead(404).end();
      return;
    }
    requests.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    if (mode === "length") {
      // A thinking model that ran out of room: no text, no tool call.
      sse(res, [], "length");
      return;
    }
    sse(res, [{ content: "The bandit circles warily, blade low, waiting for an opening." }]);
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;

const lead = createUser(`lead${randomBytes(3).toString("hex")}`, "x", { isAdmin: true });
function table(title, lines) {
  const campaign = createCampaign(lead.id, {
    title,
    description: "A test of the prompt window.",
    theme: "river ford",
    maxPlayers: 2,
    startingLevel: 1,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false },
  });
  updateStorySettings(campaign.id, {
    textProvider: "custom",
    customBaseUrl: baseUrl,
    customModel: "fake",
    imageGenerationEnabled: false,
    autoImages: false,
  });
  setCampaignStatus(campaign.id, "active");
  const sheet = createSheet(
    campaign.id,
    lead.id,
    1,
    createSheetSchema.parse({
      name: "Bram",
      race: "human",
      class: "fighter",
      abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
      maxHp: 12,
      ac: 16,
      hitDice: { die: "d10", total: 1, spent: 0 },
      proficiencies: { saves: ["str", "con"], skills: ["athletics"], languages: ["common"], tools: [], armor: [], weapons: [] },
    }),
  );
  for (let index = 0; index < lines; index += 1) {
    insertCampaignMessage({
      campaignId: campaign.id,
      seq: allocateSeq(campaign.id),
      authorType: index % 2 ? "dm" : "player",
      userId: index % 2 ? null : lead.id,
      characterId: index % 2 ? null : sheet.id,
      content: `Line ${index}. ${"The ford runs cold and the reeds whisper of bandits on the far bank. ".repeat(12)}`,
    });
  }
  return getCampaignById(campaign.id);
}

// ---- 1. the packed prompt leaves the reserve -----------------------------------
{
  const campaign = table("Long transcript", 81);
  const toolTokens = dmTurnToolTokens(campaign);
  assert.ok(toolTokens > 15_000, `the tool set is a real cost (${toolTokens} tokens)`);
  await startDmTurn(campaign.id);
  const turn = getDmTurn(getLatestDmTurnId(campaign.id));
  assert.equal(turn.status, "done", `the turn finished (${turn.status})`);
  const request = requests[0];
  assert.ok(request.tools?.length > 50, "the full tool set went out");
  const sent =
    estimateTokens(JSON.stringify(request.messages)) + estimateTokens(JSON.stringify(request.tools));
  const reserve = responseReserveTokens(WINDOW);
  assert.equal(reserve, 6_000, "a 48K window reserves one eighth for the reply");
  assert.ok(
    sent <= WINDOW - reserve,
    `messages plus tools (${sent} tokens) fit the window less the reply reserve (${WINDOW - reserve})`,
  );
  // The transcript was cut to the share of the reduced window, not the whole one.
  const kept = request.messages.filter((m) => /^Line \d+\./.test(String(m.content ?? "").replace(/^\[[^\]]*\] /, ""))).length;
  // Its share, plus what the rules and state left of theirs, up to the
  // ceiling (context-budget.ts historyAllowanceTokens).
  const historyBudget = Math.max(computeBudgets(promptWindowTokens(WINDOW, toolTokens)).history, HISTORY_MAX_TOKENS);
  const perLine = estimateTokens(`[Bram | attempt] Line 0. ${"The ford runs cold and the reeds whisper of bandits on the far bank. ".repeat(12)}`);
  assert.ok(kept <= Math.floor(historyBudget / perLine) + 1, `kept ${kept} lines against a ${historyBudget}-token transcript allowance`);
  assert.ok(kept < 81, "older lines were dropped");
  // The trace shows the tools and counts them in both figures.
  const trace = turn.contextTrace;
  const tools = trace.blocks.find((block) => block.kind === "tools");
  assert.ok(tools, "the trace has a tool-definitions row");
  assert.equal(tools.tokens, toolTokens);
  assert.ok(trace.promptTokens > toolTokens, "the prompt figure includes the tools");
  assert.ok(trace.limitTokens <= WINDOW - reserve, `the limit shown (${trace.limitTokens}) is the window less the reserve`);
  assert.ok(trace.promptTokens <= trace.limitTokens, `the trace is within its own limit (${trace.promptTokens} of ${trace.limitTokens})`);
  console.log(`ok: ${sent} tokens of messages and tools sent against a ${WINDOW} window; ${kept} of 81 lines kept; trace ${trace.promptTokens}/${trace.limitTokens}`);
}

// ---- 2. an empty reply at the output cap is named -------------------------------
{
  mode = "length";
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => {
    warnings.push(args.join(" "));
  };
  try {
    const campaign = table("Out of room", 5);
    await startDmTurn(campaign.id);
  } finally {
    console.warn = warn;
  }
  const named = warnings.filter((line) => line.includes("finish_reason=length"));
  assert.ok(named.length >= 1, "the output cap is named in the log");
  assert.match(named[0], /packed at ~\d+ of \d+ tokens/, "with the prompt's size");
  console.log("ok: an empty reply at the output cap is logged with the prompt size");
}

// A saved completion must reach the narrator on the same request as stale
// dialogue. A scripted backend checks the request, not the model's judgment.
{
  mode = "narrate";
  const { insertQuest } = await import("../src/lib/db/quests.ts");
  const campaign = table("Quest status", 0);
  insertQuest({ campaignId: campaign.id, title: "Die vermisste Botenrolle", status: "done" });
  insertQuest({ campaignId: campaign.id, title: "Secret completed errand", status: "done", visibility: "dm" });
  insertCampaignMessage({ campaignId: campaign.id, seq: allocateSeq(campaign.id), authorType: "dm", userId: null, characterId: null, content: "Die Wache behauptet: Die vermisste Botenrolle ist noch offen." });
  insertCampaignMessage({ campaignId: campaign.id, seq: allocateSeq(campaign.id), authorType: "player", userId: lead.id, characterId: null, content: "Ist die vermisste Botenrolle erledigt?" });
  const first = requests.length;
  await startDmTurn(campaign.id);
  assert.equal(getDmTurn(getLatestDmTurnId(campaign.id)).status, "done");
  const turnRequest = requests.slice(first).find((request) =>
    request.messages.some((message) => message.role === "assistant" && String(message.content).includes("noch offen")),
  );
  assert.ok(turnRequest, "the narrator saw the earlier contradictory dialogue");
  const context = turnRequest.messages.map(({ content }) => String(content)).join("\n");
  assert.match(context, /Quest book status \(authoritative over earlier narration and NPC dialogue/);
  assert.match(context, /Die vermisste Botenrolle: completed/);
  assert.doesNotMatch(context, /Secret completed errand/);
  console.log("ok: authoritative visible quest status accompanies contradictory dialogue");
}

// ---- a table of several realms pays one short line, a table of one nothing ----
// Issue 1352: the GM reads the realm the party is in and its ways onward
// only when the campaign has more than its home realm. The same table with
// and without an island across the sea differs by that line alone.
{
  mode = "narrate";
  const { upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
  const { createRealm, createCrossing } = await import("../src/lib/db/realms.ts");
  const stateOf = async (several) => {
    const campaign = table("Realm cost", 0);
    const isle = several ? createRealm(campaign.id, { name: "Isle of Vey", kind: "island" }) : null;
    upsertCurrentLocation({ campaignId: campaign.id, name: "Port Vey", ...(isle ? { realmId: isle.id } : {}) });
    if (isle) {
      createCrossing(campaign.id, { kind: "sea", fromRealm: "", toRealm: isle.id, fromPlace: "Gullhaven", toPlace: "Port Vey", miles: 120 });
    }
    insertCampaignMessage({ campaignId: campaign.id, seq: allocateSeq(campaign.id), authorType: "player", userId: lead.id, characterId: null, content: "We look along the quay." });
    const first = requests.length;
    await startDmTurn(campaign.id);
    return requests.slice(first)[0].messages.map(({ content }) => String(content ?? "")).join("\n");
  };
  const one = await stateOf(false);
  const several = await stateOf(true);
  assert.doesNotMatch(one, /Realm:/, "a table of one realm was told of realms");
  const line = /Realm: Isle of Vey \(island\)\. Ways onward: ship to home from Port Vey\./.exec(several)?.[0];
  assert.ok(line, "a table of several realms was not told where the party is");
  const extra = estimateTokens(several) - estimateTokens(one);
  assert.ok(extra > 0 && extra <= 40, `the realm state costs ${extra} tokens on a table of several realms (keep it under 40)`);
  console.log(`ok: the realm state costs ${extra} tokens on a table of several realms and none on a table of one`);
}

server.close();
// ---- 3. an agent program is charged for the catalogue it is handed -------------
{
  const chat = table("Harness charge", 1);
  const harness = { ...chat, settings: { ...chat.settings, textProvider: "harness" } };
  const imageEnabled = chat.settings.imageGenerationEnabled && chat.settings.autoImages;
  const chatTokens = dmTurnToolTokens(chat);
  // The set this window offers: on this test's window the full set would
  // crowd the story, so the trimmed one is offered and charged (issue 383,
  // src/lib/dm/model-tuning-logic.ts).
  const lean = dmTurnTuning(chat).leanTools;
  assert.equal(
    chatTokens,
    Math.max(
      estimateTokens(JSON.stringify(dmTurnTools(chat, false, imageEnabled, lean))),
      estimateTokens(JSON.stringify(dmTurnTools(chat, true, imageEnabled, lean))),
    ),
    "a chat table is still charged the larger of its two sets",
  );
  const harnessTokens = dmTurnToolTokens(harness);
  assert.equal(harnessTokens, estimateTokens(JSON.stringify(toMcpTools(dmTurnToolCatalogue(harness, imageEnabled, false)))));
  assert.ok(harnessTokens > chatTokens, `the whole catalogue (${harnessTokens}) costs more than either set (${chatTokens})`);
  assert.equal(
    promptWindowTokens(131_072, harnessTokens),
    promptWindowTokens(131_072, chatTokens) - (harnessTokens - chatTokens),
    "the harness window is smaller by exactly the difference",
  );
  console.log(`ok: an agent program is charged ${harnessTokens} tool tokens, a chat table ${chatTokens}`);
}

// ---- 4. the tool sets keep room to spare ----------------------------------------
// The trimmed set in a fight once left a 48K window 48 tokens above the
// trimmed profile's floor (src/lib/dm/model-tuning-logic.ts), so each SRD
// rules fix that added a line to a combat tool silently moved those tables to
// the compact set, and the full set left the default model's 64K window little
// more. These floors keep room for the next fix, and say where to trim first.
{
  const { MIN_LEAN_ROOM_TOKENS, MIN_STORY_ROOM_TOKENS } = await import("../src/lib/dm/model-tuning-logic.ts");
  const LEAN_WINDOW = 48_000;
  const FULL_WINDOW = 64_000;
  const LEAN_SPARE = 1_500;
  const FULL_SPARE = 3_000;
  const chat = table("Tool headroom", 1);
  const cost = (tools) => estimateTokens(JSON.stringify(tools));
  const biggest = (tools) =>
    tools
      .map((tool) => ({ name: tool.function.name, tokens: cost(tool) }))
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, 8)
      .map((tool) => `${tool.name} ${tool.tokens}`)
      .join(", ");
  // The larger of each profile's two sets is what the turn charges and judges
  // (turn.ts toolSetTokens); a fight's is the larger today. Measured at the
  // default table and at one with every optional family on (a story arc,
  // world simulation, the sound library, companions, relationships and
  // pictures): only the default was, and that table had 1,223 tokens spare
  // where the guard keeps 1,500 (gap sweep 2026-11-09).
  const everyFamily = {
    ...chat,
    storyArc: chat.storyArc ?? { title: "Arc", beats: [] },
    settings: { ...chat.settings, imageGenerationEnabled: true, autoImages: true },
    gameSettings: { ...chat.gameSettings, worldSimulation: true, ambienceEnabled: true, companions: "full", relationships: "on", romance: "on" },
  };
  for (const [label, campaign] of [["a default table", chat], ["a table with every optional family on", everyFamily]]) {
    const imageEnabled = campaign.settings.imageGenerationEnabled && campaign.settings.autoImages;
    const larger = (lean) => {
      const sets = [dmTurnTools(campaign, true, imageEnabled, lean), dmTurnTools(campaign, false, imageEnabled, lean)];
      return sets.reduce((most, set) => (cost(set) > cost(most) ? set : most));
    };
    const leanSet = larger(true);
    const leanTokens = cost(leanSet);
    const leanSpare = LEAN_WINDOW - leanTokens - MIN_LEAN_ROOM_TOKENS;
    assert.ok(
      leanSpare >= LEAN_SPARE,
      `at ${label} the trimmed tool set is ${leanTokens} tokens, leaving a 48K window only ${leanSpare} above the ${MIN_LEAN_ROOM_TOKENS} the trimmed profile needs (keep ${LEAN_SPARE} spare, or 48K tables fall to the compact set). Trim the descriptions of the biggest tools first: ${biggest(leanSet)}`,
    );
    const fullSet = larger(false);
    const fullTokens = cost(fullSet);
    const fullSpare = FULL_WINDOW - fullTokens - MIN_STORY_ROOM_TOKENS;
    assert.ok(
      fullSpare >= FULL_SPARE,
      `at ${label} the full tool set is ${fullTokens} tokens, leaving a 64K window only ${fullSpare} above the ${MIN_STORY_ROOM_TOKENS} the full profile needs (keep ${FULL_SPARE} spare, or 64K tables fall to the trimmed set). Trim the descriptions of the biggest tools first: ${biggest(fullSet)}`,
    );
  }
  // And the turn picks those profiles on those windows.
  assert.equal(dmTurnTuning(chat).toolProfile, "lean", "a 48K window plays on the trimmed set");
  process.env.OPENAI_COMPAT_CONTEXT = String(FULL_WINDOW);
  try {
    assert.equal(dmTurnTuning(chat).toolProfile, "full", "a 64K window plays on the full set");
    // A list per side there: the one list for both (issue 1401) would push
    // it to the trimmed set.
    assert.equal(dmTurnTuning(chat).steadyTools, false, "a 64K window was given the one list for both sides of a fight");
    // A window that holds it is offered the one list, and charged for it.
    process.env.OPENAI_COMPAT_CONTEXT = "131072";
    for (const campaign of [chat, everyFamily]) {
      const imageEnabled = campaign.settings.imageGenerationEnabled && campaign.settings.autoImages;
      assert.equal(dmTurnTuning(campaign).steadyTools, true, "a 128K window keeps a list per side");
      const steady = dmTurnTools(campaign, false, imageEnabled, false, true);
      assert.deepEqual(dmTurnTools(campaign, true, imageEnabled, false, true), steady, "the one list differs in a fight");
      assert.equal(dmTurnToolTokens(campaign), cost(steady), "the one list is not what the turn is charged");
      const perSide = Math.max(cost(dmTurnTools(campaign, false, imageEnabled, false)), cost(dmTurnTools(campaign, true, imageEnabled, false)));
      assert.ok(cost(steady) > perSide, "the one list holds less than either side");
      assert.ok(131_072 - cost(steady) >= MIN_STORY_ROOM_TOKENS, "the one list leaves a 128K window less than the full profile's room");
    }
  } finally {
    process.env.OPENAI_COMPAT_CONTEXT = String(WINDOW);
  }
  console.log("ok: the trimmed set leaves a 48K window, and the full set a 64K one, room to spare at a default table and with every optional family on");
}

removeTempDir(dir);
console.log("prompt-window: all passed");
