// The two gpt-oss failures scripts/smoke-local.mjs found (PR #53), and the
// silent endings next to them:
// - a reply that is a call's arguments as bare JSON ('{"characterIds":[...],
//   "prompt":"..."}'), alone or glued to the prose, runs as that call and
//   never reaches the table;
// - a reply with no text and no tool call (or only JSON no offered tool
//   takes) is asked again once, outside the
//   call budget, and a turn whose last reply stays empty gets the
//   tools-closed narration call;
// - a reply of calls that need no follow-up (a tool that does not exist,
//   complete_beat) and no prose is narrated instead of closing on the
//   empty-turn line.
// Pure helpers first, then the real turn machine against a fake
// OpenAI-compatible server on a throwaway database.
//
// Usage: node scripts/test-bare-json-salvage.mjs
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";
import { answerReader, isReaderRequest } from "./lib/claims-reader.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-bare-json-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.OPENAI_COMPAT_CONTEXT = "65536";

register("./lib/register-alias.mjs", import.meta.url);

const { DM_TOOL_NAME_PATTERN, findBareJsonObjects, stripToolText } = await import("../src/lib/dm/tool-text.ts");
const { TOOL_GROUPS } = await import("../src/lib/dm/tool-profiles.ts");
const { salvageJsonToolCalls } = await import("../src/lib/dm/json-salvage.ts");
const { createStreamingArtifactFilter, extractReplyText, extractStoryText } = await import("../src/lib/story-prompt.ts");
const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, getCampaignById, getFloor, setCampaignStatus, updateStorySettings, allocateSeq } =
  await import("../src/lib/db/campaigns.ts");
const { createSheet, getSheetById } = await import("../src/lib/db/sheets.ts");
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");
const { insertCampaignMessage, listRecentMessages } = await import("../src/lib/db/messages.ts");
const { getDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { startDmTurn, MAX_MODEL_CALLS } = await import("../src/lib/dm/turn.ts");
const { dmTurnToolCatalogue } = await import("../src/lib/dm/turn-tools.ts");

const NARRATION = "Bram's shortsword is still too far away; the ragged bandit stands well beyond reach.";
const PASSAGE = "The Archmage's eyes flare, a spark of humor dancing in the blue light. It is a place of many doors. Choose yours wisely, Master Flamefinger. Even a scholar must know when to put down the book and pick up a glass of wine.";
const QUESTION = "What will Bram do? He is 80 ft from the bandit.";
const LAST_TURN =
  "The bandit sneers from the far bank, his blade catching the morning light. Bram's boots sink into the cold mud of the ford as the current tugs at his legs. What will you do?";

// ---- the pure helpers --------------------------------------------------------
{
  const glued = `${NARRATION} What will you do?{"characterIds":["c1"],"prompt":"Move, dash, or something else?"}`;
  const found = findBareJsonObjects(glued);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].value.characterIds, ["c1"]);
  assert.equal(stripToolText(glued), `${NARRATION} What will you do?`);
  // Braces inside strings do not end the object; prose braces are left alone.
  const nested = 'He grins. {"prompt":"a } and a { inside","characterIds":["c1"]} Then silence.';
  assert.equal(stripToolText(nested), "He grins. Then silence.");
  assert.equal(stripToolText("A sign reads {closed} in chalk."), "A sign reads {closed} in chalk.");
  assert.equal(stripToolText('An unclosed {"brace in the text'), 'An unclosed {"brace in the text');
  // Unchanged: the older leak shapes still go.
  assert.equal(stripToolText("The door creaks. [request_roll characterId=c1 kind=custom]").trim(), "The door creaks.");
  console.log("ok: bare JSON is found and stripped, prose braces are not");
}

// An admin: only an admin's campaign runs on a backend address of its own
// (src/lib/db/settings.ts), and this one talks to the fake model below.
const lead = createUser(`lead${randomBytes(3).toString("hex")}`, "x", { isAdmin: true });
const probe = createCampaign(lead.id, {
  title: "Catalogue probe",
  description: "Reads the tool catalogue.",
  theme: "river ford",
  maxPlayers: 2,
  startingLevel: 1,
  difficulty: "normal",
  gameSettings: { ttsEnabled: false },
});
const catalogue = dmTurnToolCatalogue(getCampaignById(probe.id), false, false);
// Every tool a turn can offer is one the leak nets know by name: 33 were
// missing (issue 1025), so their bracket leaks reached the table, their XML
// calls were dropped, and a sentence planning one was read out.
{
  const known = new Set(DM_TOOL_NAME_PATTERN.split("|"));
  const offered = [
    ...dmTurnToolCatalogue(getCampaignById(probe.id), true, false),
    ...dmTurnToolCatalogue(getCampaignById(probe.id), false, true),
  ].map((tool) => tool.function?.name ?? tool.name);
  const grouped = Object.values(TOOL_GROUPS).flatMap((group) => group.tools);
  const missing = [...new Set([...offered, ...grouped])].filter((name) => name && name !== "more_tools" && !known.has(name));
  assert.deepEqual(missing, [], `add these tools to DM_TOOL_NAME_PATTERN (src/lib/dm/tool-text.ts): ${missing.join(", ")}`);
  console.log("ok: every tool a turn offers is one the leak nets know");
}
{
  const question = salvageJsonToolCalls('{"characterIds": ["c1"], "prompt": "Where do you move?"}', catalogue);
  assert.equal(question.text, "");
  assert.deepEqual(question.calls.map((call) => call.name), ["request_player_input"]);
  // Keys more than one tool takes are a guess the salvage never makes: a
  // heal and a hit both take characterId and amount.
  const either = salvageJsonToolCalls('The bandit circles. {"characterId":"c1","amount":5}', catalogue);
  assert.equal(either.text, "The bandit circles.");
  assert.equal(either.calls.length, 0);
  // A teleport is move_token's since teleport_token folded into it (issue
  // #471), so a token and a square name one tool now.
  const move = salvageJsonToolCalls('The bandit circles. {"token":"Bandit 1","x":5,"y":8}', catalogue);
  assert.deepEqual(move.calls.map((call) => call.name), ["move_token"]);
  assert.equal(move.text, "The bandit circles.");
  const named = salvageJsonToolCalls('{"name":"move_token","arguments":"{\\"token\\":\\"Avery\\",\\"x\\":2,\\"y\\":3}"}', catalogue);
  assert.deepEqual(named.calls.map((call) => call.name), ["move_token"]);
  assert.deepEqual(JSON.parse(named.calls[0].rawArguments), { token: "Avery", x: 2, y: 3 });
  // A key no tool takes: cut, never run.
  const stray = salvageJsonToolCalls('The fog rolls in. {"mood":"grim","weatherLevel":3}', catalogue);
  assert.equal(stray.text, "The fog rolls in.");
  assert.equal(stray.calls.length, 0);
  // The structured story format stays for extractStoryText.
  const story = salvageJsonToolCalls('{"storyText":"The fog rolls in.","image":{"needed":false}}', catalogue);
  assert.equal(story.calls.length, 0);
  assert.equal(extractStoryText(story.text), "The fog rolls in.");
  console.log("ok: bare arguments become the one call they fit; ambiguous and stray ones are cut, story JSON is kept");
}
{
  const filter = createStreamingArtifactFilter();
  const streamed = [`${NARRATION} What will you do?`, "{", '"characterIds":["c1"],', '"prompt":"Move?"}', " trailing"]
    .map((chunk) => filter.push(chunk))
    .join("") + filter.flush();
  assert.equal(streamed, `${NARRATION} What will you do?`);
  const plain = createStreamingArtifactFilter();
  const prose = ["A sign reads {closed}", " in chalk."].map((chunk) => plain.push(chunk)).join("") + plain.flush();
  assert.equal(prose, "A sign reads {closed} in chalk.");
  console.log("ok: the stream holds back bare JSON and nothing else");
}

// gpt-oss on llama-server ended a narration with the start of a Harmony tool
// call, " to=functions.request_player_input", which reached the table.
{
  const leaked = `${QUESTION}\n\n to=functions.request_player_input`;
  assert.equal(extractStoryText(leaked), QUESTION);
  const withArgs = extractReplyText(
    `${QUESTION} to=functions.request_player_input <|constrain|>json<|message|>{"characterIds":["c1"],"prompt":"Where?"}<|call|>`,
  );
  assert.ok(!/to=functions|<\|/.test(withArgs), withArgs);
  const salvaged = salvageJsonToolCalls(withArgs, catalogue);
  assert.deepEqual(salvaged.calls.map((call) => call.name), ["request_player_input"]);
  assert.equal(salvaged.text, QUESTION);
  assert.equal(extractStoryText("You walk to the door. It is locked."), "You walk to the door. It is locked.");
  const filter = createStreamingArtifactFilter();
  const streamed = [`${QUESTION} to`, "=functions.request", "_player_input"].map((chunk) => filter.push(chunk)).join("") + filter.flush();
  assert.equal(streamed.trim(), QUESTION);
  const plain = createStreamingArtifactFilter();
  const prose = ["You want to", " go on?"].map((chunk) => plain.push(chunk)).join("") + plain.flush();
  assert.equal(prose, "You want to go on?");
  console.log("ok: a Harmony tool call begun in the prose never reaches the table, and its arguments are salvaged");
}

// ---- the turn machine ----------------------------------------------------------
let script = [];
let calls = 0;
let requests = [];
let sheetId = "";
function sse(res, deltas) {
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  for (const delta of deltas) {
    res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`);
  }
  res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
  res.end("data: [DONE]\n\n");
}
const toolCall = (name, args) => ({
  tool_calls: [
    { index: 0, id: `call_${name}_${calls}`, type: "function", function: { name, arguments: JSON.stringify(args) } },
  ],
});
const askJson = () => JSON.stringify({ characterIds: [sheetId], prompt: QUESTION });
const invokeAskText = () =>
  `<invoke name="mcp__odm__request_player_input">\n<parameter name="characterIds">["${sheetId}"]</parameter>\n<parameter name="prompt">${QUESTION}</parameter>\n</invoke>`;
const askLines = () => `characterIds: ["${sheetId}"]\nprompt: "${QUESTION}"`;
const SECRET = "A cold voice in your blood whispers your true name.";
const invokeDamageText = () =>
  `<invoke name="mcp__odm__apply_damage">\n<parameter name="characterId">${sheetId}</parameter>\n<parameter name="amount">5</parameter>\n</invoke>`;
// Gemma's own format for a call, in its control tokens (issue 1581).
const tokenGoldText = () =>
  `<|tool_call>call:modify_gold{characterId:<|"|>${sheetId}<|"|>,delta:3,reason:<|"|>Found in the box.<|"|>}<tool_call|>`;
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    if (!req.url.endsWith("/chat/completions")) {
      res.writeHead(404).end();
      return;
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (isReaderRequest(body)) {
      answerReader(res);
      return;
    }
    requests.push(body);
    const reply = script[calls] ?? "narrate";
    if (reply === "empty") {
      sse(res, []);
    } else if (reply === "json-ask") {
      sse(res, [{ content: askJson() }]);
    } else if (reply === "stray-json") {
      // Arguments with no name and a key no offered tool has (Gemma4 e4b).
      sse(res, [{ content: '{\n"characterId": "Avery",\n"kind": "investigation",\n"summary": "Avery scans the ford.",\n"waypoint": 1\n}' }]);
    } else if (reply === "narrate-json-ask") {
      sse(res, [{ content: `${NARRATION} What will you do?` }, { content: askJson() }]);
    } else if (reply === "invoke-ask") {
      sse(res, [{ content: invokeAskText() }]);
    } else if (reply === "narrate-invoke-ask") {
      // Split inside the tag, as a provider's chunks may.
      const block = invokeAskText();
      sse(res, [{ content: `${NARRATION}\n\n${block.slice(0, 4)}` }, { content: block.slice(4) }]);
    } else if (reply === "invoke-damage") {
      sse(res, [{ content: invokeDamageText() }]);
    } else if (reply === "narrate-invoke-damage") {
      sse(res, [{ content: `${NARRATION}\n\n${invokeDamageText()}` }]);
    } else if (reply === "token-gold") {
      const block = tokenGoldText();
      sse(res, [{ content: block.slice(0, 6) }, { content: block.slice(6) }]);
    } else if (reply === "narrate-token-gold") {
      sse(res, [{ content: `${NARRATION}\n\n${tokenGoldText()}` }]);
    } else if (reply === "lines-ask") {
      sse(res, [{ content: askLines() }]);
    } else if (reply === "narrate-lines-ask") {
      // Split inside a key, as a provider's chunks may (issue 1025).
      const block = askLines();
      sse(res, [{ content: `${NARRATION}\n\n${block.slice(0, 7)}` }, { content: block.slice(7) }]);
    } else if (reply === "narrate-lines-whisper") {
      sse(res, [{ content: `${NARRATION}\n\ncharacterIds: ["${sheetId}"]\nmessage: "${SECRET}"` }]);
    } else if (reply === "qwen-unknown") {
      sse(res, [{ content: "<tool_call><function=dance_wildly><parameter=style>jig</parameter></function></tool_call>" }]);
    } else if (reply === "unknown-tool") {
      sse(res, [toolCall("dance_wildly", { style: "jig" })]);
    } else if (reply === "last-turn") {
      sse(res, [{ content: LAST_TURN }]);
    } else if (reply === "repeat") {
      sse(res, [{ content: (PASSAGE + "\n\n").repeat(4) }]);
    } else if (reply === "repeat-reasoning") {
      sse(res, [{ reasoning_content: (PASSAGE + "\n\n").repeat(4) }, { content: NARRATION }]);
    } else {
      sse(res, [{ content: NARRATION }]);
    }
    calls += 1;
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;

function table(title, lastDm = "") {
  const campaign = createCampaign(lead.id, {
    title,
    description: "A test of the bare-JSON salvage and the empty-reply retry.",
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
  sheetId = sheet.id;
  if (lastDm) {
    insertCampaignMessage({ campaignId: campaign.id, seq: allocateSeq(campaign.id), authorType: "dm", content: lastDm, speech: [] });
  }
  insertCampaignMessage({
    campaignId: campaign.id,
    seq: allocateSeq(campaign.id),
    authorType: "player",
    userId: lead.id,
    characterId: sheet.id,
    content: "I wade toward the bandit.",
  });
  return campaign;
}

async function run(title, replies, lastDm = "") {
  script = replies;
  calls = 0;
  requests = [];
  const campaign = table(title, lastDm);
  await startDmTurn(campaign.id);
  const messages = listRecentMessages(campaign.id, 20);
  const dm = messages.filter((m) => m.authorType === "dm");
  return { campaign, text: dm[dm.length - 1]?.content ?? "", messages, calls, requests };
}

const toolResults = (request) =>
  new Map(request.messages.filter((m) => m.role === "tool").map((m) => [m.tool_call_id, JSON.parse(m.content)]));

// The last turn's narration said again with no tool is sent back once, and
// the table reads the new reply (gpt-oss-20b and Qwen3.6-35B, a fight of
// identical lines).
{
  const repeated = await run("Last turn again", ["last-turn", "narrate"], LAST_TURN);
  assert.equal(repeated.text, NARRATION, `expected the new narration, got: ${repeated.text}`);
  assert.equal(repeated.calls, 2);
  assert.ok(
    repeated.requests[1].messages.some((m) => m.role === "user" && /repeats one of your earlier narrations/.test(String(m.content))),
    "the second call says why",
  );
  const fresh = await run("A new turn", ["narrate"], LAST_TURN);
  assert.equal(fresh.calls, 1, "a reply unlike the last turn is not sent back");
  console.log("ok: the last turn's narration said again is sent back once");
}

// The bug: a reply that is only the JSON closed the turn on the empty-turn line.
const whole = await run("JSON question only", ["json-ask", "narrate"]);
assert.equal(whole.text, NARRATION, `expected narration, got: ${whole.text}`);
assert.equal(whole.calls, 2, "the salvaged question gets the question-only narration call");
assert.match(toolResults(whole.requests[1]).get("json-salvaged-0")?.note ?? "", /The floor is theirs/, "the salvaged request_player_input handed Bram the floor");
assert.ok(toolResults(whole.requests[1]).has("json-salvaged-0"), "the salvaged call was answered");
assert.equal(getFloor(whole.campaign.id).mode, "spotlight");
console.log("ok: a reply that is bare request_player_input JSON runs as the call and is narrated");

// The bug: JSON glued to the prose reached the players.
const glued = await run("JSON glued to narration", ["narrate-json-ask"]);
assert.equal(glued.text, `${NARRATION} What will you do?`);
assert.equal(glued.calls, 1, "narration was already there; no extra call");
assert.equal(getFloor(glued.campaign.id).mode, "spotlight");
console.log("ok: JSON glued to the prose is cut from it and still runs");

// The bug: an empty reply closed the turn on the empty-turn line.
const empty = await run("Empty reply", ["empty", "narrate"]);
assert.equal(empty.text, NARRATION, `expected narration after a retry, got: ${empty.text}`);
assert.equal(empty.calls, 2);
assert.deepEqual(empty.requests[1].messages, empty.requests[0].messages, "the retry asks the same thing again");
assert.notEqual(empty.requests[1].tool_choice, "none", "the retry did not spend the call budget");
console.log("ok: an empty reply is asked again once");

// A reply that is only JSON no offered tool takes is as empty as no reply.
const stray = await run("Stray JSON only", ["stray-json", "narrate"]);
assert.equal(stray.text, NARRATION, `expected narration after a retry, got: ${stray.text}`);
assert.equal(stray.calls, 2);
assert.deepEqual(stray.requests[1].messages, stray.requests[0].messages, "the retry asks the same thing again");
console.log("ok: a reply of JSON no tool takes is asked again, like an empty one");

// Empty twice: the tools-closed call narrates.
const twice = await run("Empty twice", ["empty", "empty", "narrate"]);
assert.equal(twice.text, NARRATION, `expected narration from the tools-closed call, got: ${twice.text}`);
assert.equal(twice.calls, 3);
assert.match(twice.requests[2].messages.at(-1).content, /Tools are closed for this turn/);
console.log("ok: a reply still empty after the retry gets the tools-closed narration call");

// Empty on every call: one retry, then the loop runs out, then the rescue,
// whose empty reply with the tools closed is asked once more, told so
// (requestDmMessage, issue 1188).
const silent = await run("Empty throughout", Array(MAX_MODEL_CALLS + 3).fill("empty"));
assert.equal(silent.calls, 4, "one retry, one rescue and its one ask with the note, no loop");
assert.match(silent.requests[3].messages.at(-1).content, /Tools are closed for this reply/);
assert.ok(silent.text.length > 0, "the empty-turn line still lands");
console.log("ok: a model that never answers costs four calls and ends on the empty-turn line");

const haltNoticeOf = (result) =>
  result.messages.find((message) => message.authorType === "system" && /repeating the same long passage/i.test(message.content));

// The tools-closed rescue may only narrate, so when it loops its first copy
// is the narration and the turn finishes.
const rescueLoop = await run("Repeating rescue", ["empty", "empty", "repeat"]);
assert.equal(rescueLoop.text, PASSAGE, "the rescue's first copy is the narration");
assert.equal(haltNoticeOf(rescueLoop), undefined, "a loop with a first copy to keep halts nothing");
const rescued = rescueLoop.messages.find((message) => message.authorType === "dm");
assert.equal(getDmTurn(rescued.dmTurnId)?.status, "done", "the turn finished");
assert.equal(rescueLoop.calls, 3, "a repeating rescue does not start another model call");
console.log("ok: a tools-closed rescue that loops keeps its first copy as the narration");

// The forced last call (toolChoice "none") likewise.
const lastLoop = await run("Repeating last call", ["unknown-tool", "unknown-tool", "unknown-tool", "repeat"]);
assert.equal(lastLoop.calls, MAX_MODEL_CALLS);
assert.equal(lastLoop.requests[MAX_MODEL_CALLS - 1].tool_choice, "none", "the loop was on the forced last call");
assert.equal(lastLoop.text, PASSAGE, "the last call's first copy is the narration");
assert.equal(haltNoticeOf(lastLoop), undefined);
console.log("ok: a forced last call that loops keeps its first copy as the narration");

// A loop in the rescue's hidden reasoning is asked again before anything
// halts: a fresh ask rarely loops (Qwen3.6-35B, play-test 2026-12-19).
const thoughtOnce = await run("Rescue reasoning loops once", ["empty", "empty", "repeat-reasoning", "narrate"]);
assert.equal(thoughtOnce.text, NARRATION, "the fresh ask narrates the turn");
assert.equal(haltNoticeOf(thoughtOnce), undefined, "one reasoning loop halts nothing");
assert.equal(thoughtOnce.calls, 4, "the looping call was asked once more");
// A loop that comes back on every ask leaves nothing to keep, so the turn
// must remain retryable.
const thoughtLoop = await run("Repeating rescue reasoning", ["empty", "empty", "repeat-reasoning", "repeat-reasoning", "repeat-reasoning"]);
const haltNotice = haltNoticeOf(thoughtLoop);
assert.ok(haltNotice, "a rescue whose reasoning keeps looping posts a clear halt notice");
assert.equal(getDmTurn(haltNotice.dmTurnId)?.status, "failed", "the interrupted turn remains retryable");
assert.equal(thoughtLoop.text, "", "nothing is persisted as successful narration");
assert.equal(thoughtLoop.calls, 4, "the rescue, which does not think, is asked again once");
console.log("ok: a reasoning loop in the tools-closed rescue is asked again, and halts the turn for retry when it keeps looping");

// A call to a tool that does not exist, with no prose: told so, then narrated.
const unknown = await run("Unknown tool only", ["unknown-tool", "narrate"]);
assert.equal(unknown.text, NARRATION, `expected narration, got: ${unknown.text}`);
assert.equal(unknown.calls, 2);
assert.match(toolResults(unknown.requests[1]).get("call_dance_wildly_0")?.error ?? "", /no action called "dance_wildly"/);
console.log("ok: a reply of an unknown tool and no prose is narrated, and the tool result says it does not exist");

// Issue 794: an agent program's call written as Anthropic-style text. The
// input request reaches the real loop and the floor; the block reaches nobody.
const invokeAsk = await run("Invoke text beside prose", ["narrate-invoke-ask"]);
assert.equal(invokeAsk.text, NARRATION, `expected clean prose, got: ${invokeAsk.text}`);
assert.equal(invokeAsk.calls, 1, "narration was already there; no extra call");
const invokeFloor = getFloor(invokeAsk.campaign.id);
assert.equal(invokeFloor.mode, "spotlight");
assert.equal(invokeFloor.prompt, QUESTION);
console.log("ok: an input request written as invoke text hands the players the floor, and they never read it");

const invokeOnly = await run("Invoke text alone", ["invoke-ask", "narrate"]);
assert.equal(invokeOnly.text, NARRATION, `expected narration, got: ${invokeOnly.text}`);
assert.equal(invokeOnly.calls, 2, "the salvaged question gets the question-only narration call");
assert.match(toolResults(invokeOnly.requests[1]).get("xml-salvaged-0")?.note ?? "", /The floor is theirs/);
assert.equal(getFloor(invokeOnly.campaign.id).mode, "spotlight");
console.log("ok: a reply that is only the invoke text runs as the call and is narrated");

// A mutation written as text never runs: Bram keeps his hit points beside it
// or alone, and a reply that was only the block is asked again, not closed on
// the empty-turn line.
const invokeHurt = await run("Mutation as invoke text beside prose", ["narrate-invoke-damage"]);
assert.equal(invokeHurt.text, NARRATION);
assert.equal(invokeHurt.calls, 1);
assert.equal(getSheetById(sheetId).currentHp, getSheetById(sheetId).maxHp, "the damage written as text did not land");
assert.equal(getFloor(invokeHurt.campaign.id).mode === "spotlight", false);
console.log("ok: a mutation written as invoke text is cut from the prose and does not run");

const invokeHurtOnly = await run("Mutation as invoke text alone", ["invoke-damage", "narrate"]);
assert.equal(invokeHurtOnly.text, NARRATION, `expected narration, got: ${invokeHurtOnly.text}`);
assert.equal(invokeHurtOnly.calls, 2, "a reply that was only the block is asked again");
assert.equal(getSheetById(sheetId).currentHp, getSheetById(sheetId).maxHp, "the retry did not run it either");
console.log("ok: a reply that is only a mutation written as text is asked again");

// Issue 1025: gpt-oss-20b ended the opening scene on its request_player_input
// arguments one to a line, and made no call. The question runs and hands the
// floor over; the lines reach nobody, and are not read back to the model.
const linesAsk = await run("Argument lines beside prose", ["narrate-lines-ask"]);
assert.equal(linesAsk.text, NARRATION, `expected clean prose, got: ${linesAsk.text}`);
assert.equal(linesAsk.calls, 1, "narration was already there; no extra call");
const linesFloor = getFloor(linesAsk.campaign.id);
assert.equal(linesFloor.mode, "spotlight");
assert.equal(linesFloor.prompt, QUESTION);
console.log("ok: an input request written as argument lines hands the players the floor, and they never read it");

const linesOnly = await run("Argument lines alone", ["lines-ask", "narrate"]);
assert.equal(linesOnly.text, NARRATION, `expected narration, got: ${linesOnly.text}`);
assert.equal(linesOnly.calls, 2, "the salvaged question gets the question-only narration call");
assert.match(toolResults(linesOnly.requests[1]).get("text-salvaged-0")?.note ?? "", /The floor is theirs/);
console.log("ok: a reply that is only argument lines runs as the call and is narrated");

const linesWhisper = await run("Whisper as argument lines", ["narrate-lines-whisper"]);
assert.equal(linesWhisper.text, NARRATION, `expected clean prose, got: ${linesWhisper.text}`);
assert.ok(
  !linesWhisper.messages.some((message) => message.authorType === "dm" && message.content.includes(SECRET)),
  "the whisper never reached the shared table",
);
console.log("ok: a whisper written as argument lines is never read by the whole table");

const leakedBefore = await run("A leak stored before the fix", ["narrate"], `${LAST_TURN}\n\ncharacterIds: ["${"0".repeat(8)}-0000-0000-0000-000000000000"]\nprompt: "${QUESTION}"`);
const readBack = leakedBefore.requests[0].messages.map((message) => String(message.content ?? "")).join("\n");
assert.ok(readBack.includes(LAST_TURN), "the passage itself is read back");
assert.ok(!/characterIds:|prompt: "/.test(readBack), "the lines a passage stored before the fix holds are not read back as the model's own words");
console.log("ok: argument lines in an earlier passage are not read back to the model");

const qwenStray = await run("Qwen unknown tool alone", ["qwen-unknown", "narrate"]);
assert.equal(qwenStray.text, NARRATION, `expected narration, got: ${qwenStray.text}`);
assert.equal(qwenStray.calls, 2);
console.log("ok: a reply that is only a call to no known tool in the XML dialect is asked again");

// Issue 1581: a call in the model's control tokens. Mid-turn it runs, as the
// same call read by the server would.
const tokenGold = await run("Token call alone", ["token-gold", "narrate"]);
assert.equal(tokenGold.text, NARRATION, `expected narration, got: ${tokenGold.text}`);
assert.equal(tokenGold.calls, 2);
assert.equal(toolResults(tokenGold.requests[1]).get("xml-salvaged-0")?.error, undefined);
assert.equal(getSheetById(sheetId).gold, 3, "the gold was handed over");
console.log("ok: a call in control tokens runs mid-turn and is narrated");

// On the forced last call it cannot run. The narration is asked for with the
// tools closed, and once more with none when that leaks the call again.
const unknowns = Array(MAX_MODEL_CALLS - 1).fill("unknown-tool");
const tokenLast = await run("Token call on the last call", [...unknowns, "token-gold", "token-gold", "narrate"]);
assert.equal(tokenLast.requests[MAX_MODEL_CALLS - 1].tool_choice, "none", "the leak was on the forced last call");
assert.equal(tokenLast.text, NARRATION, `expected narration, got: ${tokenLast.text}`);
assert.equal(tokenLast.calls, MAX_MODEL_CALLS + 2);
assert.ok(tokenLast.requests[MAX_MODEL_CALLS].tools?.length, "the first ask keeps the turn's tools");
assert.equal(tokenLast.requests[MAX_MODEL_CALLS + 1].tools, undefined, "the second offers none");
assert.equal(getSheetById(sheetId).gold, 0, "a call leaked with the tools closed never runs");
console.log("ok: a call in control tokens on the last call is dropped and the turn is narrated");

const tokenBeside = await run("Token call beside the last narration", [...unknowns, "narrate-token-gold"]);
assert.equal(tokenBeside.text, NARRATION, `expected clean prose, got: ${tokenBeside.text}`);
assert.equal(tokenBeside.calls, MAX_MODEL_CALLS, "narration was already there; no extra call");
console.log("ok: a call in control tokens beside the last narration is cut from it");

server.close();
removeTempDir(dir);
console.log("PASS: bare JSON calls run and never reach the table; empty replies are asked again.");
