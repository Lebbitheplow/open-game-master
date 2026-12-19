// Who a text call is for (issue #1412): the backend is told the account and
// campaign as labels a proxy such as LiteLLM can total the real cost by,
// never as the ids themselves; nothing is sent outside a request's usage
// scope or without a database key; and a strict host that refuses the
// fields still answers the turn.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-usage-attribution-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
const KEY = randomBytes(32).toString("hex");
process.env.DB_ENCRYPTION_KEY = KEY;
register("./lib/register-alias.mjs", import.meta.url);

const { attributionFields, attributionLabel } = await import("../src/lib/usage/attribution-logic.ts");
const { runInUsageScope } = await import("../src/lib/usage/scope.ts");
const { requestCustomMessage } = await import("../src/lib/model-client.ts");

let passed = 0;
const ok = (name) => {
  passed += 1;
  console.log(`ok: ${name}`);
};

// ---- the labels ----
const scope = { userId: "user-42", campaignId: "camp-7" };
const local = attributionFields({ scope, key: KEY, endpointKind: "local", task: "turn" });
assert.equal(local.user, attributionLabel("user", "user-42", KEY));
assert.match(local.user, /^u_[0-9a-f]{24}$/);
assert.equal(local.metadata?.campaign, attributionLabel("campaign", "camp-7", KEY));
assert.equal(local.metadata?.task, "turn");
assert.deepEqual(local.metadata?.tags, [`campaign:${local.metadata.campaign}`, "task:turn"], "LiteLLM totals spend by these tags");
assert.ok(!JSON.stringify(local).includes("user-42") && !JSON.stringify(local).includes("camp-7"), "no raw id leaves");
assert.equal(attributionLabel("user", "user-42", KEY), local.user, "the same account always gets the same label");
assert.notEqual(attributionLabel("user", "user-42", randomBytes(32).toString("hex")), local.user, "another server, another label");
assert.notEqual(attributionLabel("campaign", "user-42", KEY).slice(2), local.user.slice(2), "an account and a campaign with one id differ");
ok("accounts and campaigns go out as stable labels, never as their ids");

assert.deepEqual(attributionFields({ scope, key: "", endpointKind: "local" }), {}, "no key, nothing sent");
assert.deepEqual(attributionFields({ scope: {}, key: KEY, endpointKind: "local" }), {}, "no scope, nothing sent");
const vendor = attributionFields({ scope, key: KEY, endpointKind: "openrouter", task: "turn" });
assert.equal(vendor.user, local.user);
assert.equal(vendor.metadata, undefined, "a named vendor gets no metadata");
// OpenAI routes prompt caches by "user": players taking turns at one table
// would each land on a cache of their own.
assert.deepEqual(attributionFields({ scope, key: KEY, endpointKind: "openai", task: "turn" }), {}, "OpenAI is told nothing");
ok("nothing is sent without a key or a scope, OpenRouter gets only the user label, OpenAI nothing");

// ---- the requests ----
const seen = [];
let refuse = null;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body);
  seen.push(body);
  if (refuse && body[refuse] !== undefined) {
    return Response.json(
      { error: { message: `Unsupported parameter: '${refuse}' is not supported.`, param: refuse, code: "unsupported_parameter" } },
      { status: 400 },
    );
  }
  return Response.json({ choices: [{ message: { role: "assistant", content: "Reply." }, finish_reason: "stop" }], usage: { prompt_tokens: 5, completion_tokens: 2 } });
};

const PROXY = "http://127.0.0.1:4000/v1";
const call = (base, meta) => requestCustomMessage(base, "story-model", "sk-test", [{ role: "user", content: "hi" }], { meta });

await runInUsageScope(scope, () => call(PROXY, { task: "turn" }));
assert.equal(seen.at(-1).user, local.user);
assert.deepEqual(seen.at(-1).metadata, {
  campaign: local.metadata.campaign,
  task: "turn",
  tags: [`campaign:${local.metadata.campaign}`, "task:turn"],
});
ok("a call made for a campaign tells the proxy whose it is");

await call(PROXY);
assert.equal(seen.at(-1).user, undefined);
assert.equal(seen.at(-1).metadata, undefined);
ok("a call outside any request's scope is sent as before");

await runInUsageScope(scope, () => call("https://openrouter.ai/api/v1", { task: "turn" }));
assert.equal(seen.at(-1).user, local.user);
assert.equal(seen.at(-1).metadata, undefined);
ok("OpenRouter is told the user label alone");

await runInUsageScope(scope, () => call("https://api.openai.com/v1", { task: "turn" }));
assert.equal(seen.at(-1).user, undefined);
assert.equal(seen.at(-1).metadata, undefined);
ok("OpenAI's own API is told neither");

for (const field of ["user", "metadata"]) {
  refuse = field;
  const before = seen.length;
  const answer = await runInUsageScope(scope, () => call(`http://127.0.0.1:${field === "user" ? 4001 : 4002}/v1`, { task: "turn" }));
  assert.equal(answer.message?.content, "Reply.", `the turn answered without ${field}`);
  const [first, retry] = seen.slice(before);
  assert.notEqual(first[field], undefined);
  assert.equal(retry[field], undefined, `the retry dropped ${field}`);
}
refuse = null;
ok("a host that refuses either field still answers, without it");

// A strict host that names one unknown field per refusal, as Mistral's and
// Gemini's do, and knows neither presence_penalty nor chat_template_kwargs:
// it answered on two drops before the labels were sent, and the labels'
// two must not use up the cap of three, on this turn or the next.
const KNOWN = new Set(["model", "messages", "temperature", "top_p", "max_tokens", "stream", "stream_options", "tools", "tool_choice"]);
globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body);
  seen.push(body);
  const unknown = Object.keys(body).find((key) => !KNOWN.has(key));
  if (unknown) {
    return Response.json({ detail: [{ type: "extra_forbidden", loc: ["body", unknown], msg: "Extra inputs are not permitted" }] }, { status: 422 });
  }
  return Response.json({ choices: [{ message: { role: "assistant", content: "Reply." }, finish_reason: "stop" }], usage: { prompt_tokens: 5, completion_tokens: 2 } });
};
for (const turn of ["first", "next"]) {
  const answer = await runInUsageScope(scope, () => call("http://127.0.0.1:4003/v1", { task: "turn" }));
  assert.equal(answer.message?.content, "Reply.", `the ${turn} turn answered on a host that refuses four fields`);
}
ok("the labels never use up the drops a strict host needs for its own fields");

// A host that checks metadata as OpenAI defines it, string values only,
// names the key inside it: the whole field is dropped.
globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body);
  seen.push(body);
  if (Array.isArray(body.metadata?.tags)) {
    return Response.json(
      { error: { message: "Invalid type for 'metadata.tags': expected a string, but got an array instead.", param: "metadata.tags", code: "invalid_type" } },
      { status: 400 },
    );
  }
  return Response.json({ choices: [{ message: { role: "assistant", content: "Reply." }, finish_reason: "stop" }], usage: { prompt_tokens: 5, completion_tokens: 2 } });
};
const typed = await runInUsageScope(scope, () => call("http://127.0.0.1:4004/v1", { task: "turn" }));
assert.equal(typed.message?.content, "Reply.");
assert.equal(seen.at(-1).metadata, undefined);
assert.equal(seen.at(-1).user, local.user, "the user label is kept");
ok("a host that refuses a key inside metadata still answers, without metadata");

globalThis.fetch = realFetch;
removeTempDir(dir);
console.log(`test-usage-attribution: ${passed} passed`);
