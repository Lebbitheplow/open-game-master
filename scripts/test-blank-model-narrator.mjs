// A table that names no model runs the one model its server lists: the
// documented single-model setup (docs/text-backends.md, .env.example,
// docker-compose.yml). Such a table lost everything the app keeps per model
// name (audit 2026-12-06, D5): the template's reasoning knob was stored
// under the blank name and read under the listed one, so gpt-oss never got
// its "low" effort; and the turn's slot, its prompt snapshots and the
// warm-up all asked for a name the table had typed.
//
// The backend is a stubbed fetch: a llama-server whose template thinks by
// effort (gpt-oss), with two slots and slot saving on. One address lists one
// model, the other two.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-blank-model-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
// The window, the knob and the name all come from the server, as a real
// llama-server's do.
delete process.env.OPENAI_COMPAT_CONTEXT;
delete process.env.OPENAI_COMPAT_MODEL;
process.on("exit", () => removeTempDir(dir));
register("./lib/register-alias.mjs", import.meta.url);

const { DEFAULT_STORY_SETTINGS } = await import("../src/lib/defaults.ts");
const { requestDmMessage, requestUtilityMessage } = await import("../src/lib/dm/model.ts");
const { probeStoryWindow } = await import("../src/lib/dm/context-retrieval.ts");
const { askNarratorSlots, narratorKeepsPromptStart, narratorKeepsTableSlot, takeTurnHead, turnHeadKey } = await import("../src/lib/dm/turn-warmup.ts");

const NAMED = "http://127.0.0.1:18001/v1";
const BLANK = "http://127.0.0.1:18002/v1";
const SEVERAL = "http://127.0.0.1:18003/v1";

const seen = [];
const props = [];
const paths = [];
globalThis.fetch = async (url, init) => {
  paths.push(new URL(String(url)).pathname);
  const { pathname, searchParams, port } = new URL(String(url));
  const json = (status, value) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
  if (pathname === "/props") {
    props.push({ port, model: searchParams.get("model") });
    return json(200, { total_slots: 2, default_generation_settings: { n_ctx: 65536 }, chat_template: "...{{ reasoning_effort }}..." });
  }
  if (pathname.endsWith("/models")) {
    const ids = port === "18003" ? ["gpt-oss-20b", "qwen-helper"] : ["gpt-oss-20b"];
    return json(200, { object: "list", data: ids.map((id) => ({ id, object: "model", meta: { n_params: 20.9e9 } })) });
  }
  if (pathname === "/slots") {
    return json(200, [0, 1].map((id) => ({ id, id_task: 3, n_prompt_tokens: 100 })));
  }
  if (/^\/slots\/\d+$/.test(pathname)) {
    // An action it does not know, refused by name: slot saving is on.
    return json(400, { error: { code: 400, message: "Invalid action", type: "invalid_request_error" } });
  }
  if (pathname.endsWith("/chat/completions")) {
    const body = JSON.parse(init.body);
    seen.push(body);
    return json(200, { choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "ok" } }] });
  }
  return new Response("Not Found", { status: 404 });
};

let passed = 0;
const ok = (name) => {
  passed += 1;
  console.log(`ok: ${name}`);
};

const tools = [{ type: "function", function: { name: "request_roll", description: "x", parameters: { type: "object", properties: {} } } }];
const rules = [
  { role: "system", content: "RULES" },
  { role: "user", content: "hi" },
];
const reader = [
  { role: "system", content: "READER" },
  { role: "user", content: "x" },
];
const settingsFor = (baseUrl, model) => ({ ...DEFAULT_STORY_SETTINGS, textProvider: "custom", customBaseUrl: baseUrl, customModel: model, utilityModel: "", imageGenerationEnabled: false });

// One turn's calls as turn.ts makes them: the window asked for as the turn
// opens, the first-message key and its slot, the story call, then a reader's.
async function turn(settings) {
  seen.length = 0;
  await probeStoryWindow(settings);
  const head = turnHeadKey(settings, "RULES", tools);
  // As a turn's first call takes its slot (takeTurnHead): the first message
  // keyed, and the slot that holds it made ready.
  const { slot } = await takeTurnHead(settings, "campaign-x", rules, tools, { opens: true, pinned: true });
  const story = await requestDmMessage(settings, rules, { tools, thinking: true, ...(slot !== undefined ? { slot } : {}) });
  const utility = await requestUtilityMessage(settings, reader, { thinking: false, temperature: 0 });
  return { head, slot, story, utility, calls: [...seen] };
}

for (const [label, settings] of [
  ["a table that names its model", settingsFor(NAMED, "gpt-oss-20b")],
  ["a table that names none, on a server that lists one", settingsFor(BLANK, "")],
]) {
  const first = await turn(settings);
  assert.equal(first.story.error, undefined, label);
  assert.equal(first.utility.error, undefined, label);
  const [story, read] = first.calls;
  assert.equal(story.model, "gpt-oss-20b", `${label}: the model the server lists is the one asked for`);
  assert.equal(first.slot, 0, `${label}: the turn's call is pinned to the table's slot`);
  assert.equal(story.id_slot, 0, label);
  assert.equal(story.reasoning_effort, "low", `${label}: the story call asks for low effort, from the process's first call on`);
  assert.equal(read.reasoning_effort, "low", `${label}: and so does a reader's, so the prompt's first tokens match`);
  assert.equal(read.id_slot, 1, `${label}: a helper call goes to the other slot, never onto the turn's prompt`);
  assert.equal(narratorKeepsPromptStart(settings), true, `${label}: the warm-up and the snapshots are on`);
  // The same table's next turn: the same first-message key, so the slot is
  // held and nothing is restored or read again.
  const second = await turn(settings);
  assert.equal(second.head, first.head, `${label}: the first message's key is the same on the next turn`);
  assert.equal(second.slot, 0, label);
  assert.equal(second.calls[0].reasoning_effort, "low", label);
  ok(`${label} gets low reasoning effort, its own slot, and the warm-up`);
}

{
  // Everything kept per model is kept under the listed name, as a table
  // that typed it would have it: a named table and a blank one on the same
  // server are the same narrator.
  assert.ok(props.some((entry) => entry.port === "18002" && entry.model === "gpt-oss-20b"), "the blank table's server is asked for its template under the model's name");
  assert.equal(turnHeadKey(settingsFor(BLANK, ""), "RULES", tools), turnHeadKey(settingsFor(BLANK, "gpt-oss-20b"), "RULES", tools), "one first-message key for the model, typed or listed");
  ok("a blank model is kept under the name the server lists it by");
}

{
  // Nothing is guessed on a server with several models: the call is refused
  // with the reason, as before, and nothing is pinned or sent ahead.
  const settings = settingsFor(SEVERAL, "");
  const result = await turn(settings);
  assert.equal(result.story.error?.status, 400);
  assert.match((await result.story.error.json()).error, /lists more than one/);
  assert.equal(result.slot, undefined);
  assert.equal(narratorKeepsPromptStart(settings), false);
  ok("a blank model on a server that lists several is still refused, with no slot and no warm-up");
}

// A hosted service answers none of llama-server's own questions and refuses
// its fields: nobody is billed for a prompt sent ahead, and the table's key
// goes to no path the service does not have. The stub above would answer
// them all, so a call that asked would be seen.
{
  const { saveGlobalConfig } = await import("../src/lib/db/app-settings.ts");
  saveGlobalConfig({ sampling: { profile: "", story: { temperature: 0.8, top_k: 20, min_p: 0.05, repeat_penalty: 1.1 }, utility: { top_k: 20 } } });
  for (const [label, base] of [["TrustedRouter", "https://api.trustedrouter.com/v1"], ["MartLLM", "https://api.martllm.com/v1"], ["OpenRouter", "https://openrouter.ai/api/v1"], ["OpenAI", "https://api.openai.com/v1"]]) {
    paths.length = 0;
    const settings = settingsFor(base, "some-model");
    const { slot, calls } = await turn(settings);
    await askNarratorSlots(settings);
    assert.equal(calls.length, 2, label);
    assert.equal(slot, undefined, `${label}: a turn was given a slot`);
    assert.equal(narratorKeepsPromptStart(settings), false, `${label}: the prompt is warmed up between turns`);
    assert.equal(narratorKeepsTableSlot(settings), false, `${label}: the table is read ahead`);
    assert.deepEqual(paths.filter((asked) => /\/(props|slots|tokenize|apply-template)/.test(asked)), [], `${label}: the service was asked llama-server's questions`);
    for (const body of calls) {
      const local = Object.keys(body).filter((key) => ["id_slot", "cache_prompt", "top_k", "min_p", "repeat_penalty", "reasoning_budget_tokens", "return_progress", "timings_per_token"].includes(key));
      assert.deepEqual(local, [], `${label}: local fields went to a hosted service`);
    }
  }
  const { calls } = await turn(settingsFor(NAMED, "gpt-oss-20b"));
  assert.equal(calls[0].top_k, 20, "the local table's own samplers were not configured: the check proves nothing");
  ok("a hosted service, TrustedRouter and MartLLM among them, gets no slot, no read-ahead, no llama-server question and no local field");
}

console.log(`${passed} checks passed`);
