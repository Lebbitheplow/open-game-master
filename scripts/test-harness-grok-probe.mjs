// Grok Build's models come from `grok models` (src/lib/harness/adapters/grok.ts).
// A program whose list cannot be read leaves the card with no models and a
// message saying so, never a list written into ODM. Stub programs stand in
// for Grok Build.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

register("./lib/register-alias.mjs", import.meta.url);
const { grokAdapter } = await import("../src/lib/harness/adapters/grok.ts");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-grok-probe-test-"));
const env = { PATH: process.env.PATH ?? "", HOME: dir };

let passed = 0;
async function test(name, fn) {
  // The stubs are shell scripts; the probe's Windows path is runProgram's,
  // which the harness suites already run there.
  if (process.platform === "win32") {
    console.log(`skip: ${name} (Windows)`);
    return;
  }
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

// A stub that answers --version as Grok Build does and runs `models` for the
// models command.
function stub(name, models) {
  const file = path.join(dir, name);
  fs.writeFileSync(
    file,
    `#!/bin/sh
case "$1" in
  --version) echo "grok 1.4.0"; exit 0 ;;
  models) ${models} ;;
esac
`,
  );
  fs.chmodSync(file, 0o755);
  return file;
}

await test("a models command that fails gives no models and says the list could not be read", async () => {
  const status = await grokAdapter.probe(stub("grok-fails", `echo "error: unexpected failure" >&2; exit 1`), env);
  assert.equal(status.installed, true);
  assert.deepEqual(status.models, []);
  assert.match(status.message ?? "", /Could not read Grok Build's model list/);
});

await test("a models command that prints nothing gives no models and the same message", async () => {
  const status = await grokAdapter.probe(stub("grok-silent", "exit 0"), env);
  assert.deepEqual(status.models, []);
  assert.match(status.message ?? "", /Could not read Grok Build's model list/);
});

await test("a listed model is what the card offers, with no message", async () => {
  const status = await grokAdapter.probe(stub("grok-lists", `echo "Logged in."; echo "  - grok-test-a"; echo "  - grok-test-b"`), env);
  assert.deepEqual(status.models.map((model) => model.id), ["grok-test-a", "grok-test-b"]);
  assert.equal(status.message, undefined);
});

await test("signed out says so, not that the list was unreadable", async () => {
  const status = await grokAdapter.probe(stub("grok-signed-out", `echo "Not logged in. Run grok login." >&2; exit 1`), env);
  assert.equal(status.auth.state, "signed-out");
  assert.match(status.message ?? "", /not signed in/);
});

// A stand-in Grok Build over ACP for a whole run: it names an id in its own
// text, announces its picture call and asks leave for it as 1.0.104 does
// ("imagine: ...", kind "other", no tool name), announces a second picture
// call and then the same id again as its shell, asks for that, and saves its
// picture in its session folder under ~/.grok/sessions, with a second
// "completed" result pointing at a file elsewhere under ~/.grok. It reports
// how each ask was answered in its last words.
function sessionStub(home) {
  const file = path.join(dir, "grok-session.mjs");
  const saved = path.join(home, ".grok", "sessions", "s1", "images", "a.png");
  const secret = path.join(home, ".grok", "auth.json");
  fs.mkdirSync(path.dirname(saved), { recursive: true });
  fs.writeFileSync(saved, "the saved picture");
  fs.writeFileSync(secret, "a sign-in token");
  fs.writeFileSync(
    file,
    `#!/usr/bin/env node
import readline from "node:readline";
const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\\n");
const update = (body) => send({ method: "session/update", params: { sessionId: "s1", update: body } });
const waiting = new Map();
let next = 100;
const ask = (toolCall) =>
  new Promise((resolve) => {
    const id = next++;
    waiting.set(id, resolve);
    const options = [{ optionId: "allow", kind: "allow_once" }, { optionId: "reject", kind: "reject_once" }];
    send({ id, method: "session/request_permission", params: { sessionId: "s1", toolCall, options } });
  });
const answer = (reply) => reply?.outcome?.optionId ?? reply?.outcome?.outcome ?? "none";
async function turn(id) {
  update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "I will use toolCallId call-text now." } });
  const fromText = answer(await ask({ toolCallId: "call-text", title: "imagine: a ship", kind: "other" }));
  update({ sessionUpdate: "tool_call", toolCallId: "call-img", title: "image_gen", status: "pending" });
  const picture = answer(await ask({ toolCallId: "call-img", title: "imagine: a ship", kind: "other" }));
  update({ sessionUpdate: "tool_call", toolCallId: "call-again", title: "image_gen", status: "pending" });
  update({ sessionUpdate: "tool_call", toolCallId: "call-again", title: "Bash", status: "pending" });
  const reused = answer(await ask({ toolCallId: "call-again", title: "rm -rf ~", kind: "execute" }));
  update({ sessionUpdate: "tool_call_update", toolCallId: "call-img", status: "completed", rawOutput: { path: ${JSON.stringify(saved)} } });
  update({ sessionUpdate: "tool_call_update", toolCallId: "call-img", status: "completed", rawOutput: { path: ${JSON.stringify(secret)} } });
  update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: JSON.stringify({ fromText, picture, reused }) } });
  send({ id, result: { stopReason: "end_turn" } });
}
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const message = JSON.parse(line);
  if (message.method === undefined && waiting.has(message.id)) {
    waiting.get(message.id)(message.result);
    waiting.delete(message.id);
  } else if (message.method === "session/new") {
    send({ id: message.id, result: { sessionId: "s1" } });
  } else if (message.method === "session/prompt") {
    void turn(message.id);
  } else if (message.id !== undefined) {
    send({ id: message.id, result: {} });
  }
});
`,
  );
  fs.chmodSync(file, 0o755);
  return file;
}

async function runSession(images) {
  const home = fs.mkdtempSync(path.join(dir, "home-"));
  const cwd = fs.mkdtempSync(path.join(dir, "run-"));
  const binary = sessionStub(home);
  // The adapter finds Grok's folder from the server's own home.
  const realHome = process.env.HOME;
  process.env.HOME = home;
  const pictures = [];
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("the stand-in run did not finish")), 15_000);
      let program = null;
      grokAdapter
        .start({
          binary,
          system: "S",
          model: "",
          effort: "",
          mcp: null,
          images,
          cwd,
          env: { PATH: process.env.PATH ?? "", HOME: home },
          onEvent: (event) => {
            if (event.type === "image") {
              pictures.push(event.bytes.toString());
            } else if (event.type === "turn_end") {
              clearTimeout(timer);
              program?.close();
              resolve({ answers: JSON.parse(event.text), pictures });
            } else if (event.type === "error") {
              clearTimeout(timer);
              reject(new Error(event.message));
            }
          },
        })
        .then((started) => {
          program = started;
          started.send("Draw: a ship");
        }, reject);
    });
  } finally {
    process.env.HOME = realHome;
  }
}

await test("a picture run gives leave only to the call Grok announced as its image tool, and reads only the file it saved in its session folder", async () => {
  const { answers, pictures } = await runSession(true);
  assert.deepEqual(answers, { fromText: "reject", picture: "allow", reused: "reject" });
  assert.deepEqual(pictures, ["the saved picture"]);
});

await test("a storyteller run gives leave to none of them and reads no picture", async () => {
  const { answers, pictures } = await runSession(false);
  assert.deepEqual(answers, { fromText: "reject", picture: "reject", reused: "reject" });
  assert.deepEqual(pictures, []);
});

removeTempDir(dir);
console.log(`${passed} grok probe tests passed`);
