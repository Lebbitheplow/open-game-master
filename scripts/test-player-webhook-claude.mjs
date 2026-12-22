// The player receiver with Claude Code as the agent ("agent": "claude" in
// the private receiver file): its isolated profile, the lockdown flags, the
// MCP file that holds no token, every way a run can fail, and a polled turn
// through the public CLI with a stand-in for the Claude Code program.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

register("./lib/register-alias.mjs", import.meta.url);
const { claudeArgs, CLAUDE_ENV } = await import("../src/lib/harness/adapters/claude.ts");
const { CLAUDE_PLAYER_TOOLS, claudePlayerArgs, playerClaudeEnvironment, runClaudePlayerTurn, writeClaudeMcpConfig } = await import("./lib/player-webhook-claude.mjs");
const { PLAYER_TOOLS } = await import("./lib/player-webhook-codex.mjs");

const dir = mkdtempSync(path.join(os.tmpdir(), "ogm-player-claude-"));
let passed = 0;
async function test(name, fn) { await fn(); passed += 1; console.log(`ok - ${name}`); }

// A stand-in for spawnProgram: it answers with the lines it is given, after
// the prompt is written, or never when lines is null.
function fakeSpawn(lines, record = {}) {
  return (binary, args, options) => {
    record.binary = binary; record.args = args; record.cwd = options.cwd; record.kills = 0; record.written = [];
    return {
      write(line) {
        record.written.push(JSON.parse(line));
        if (lines) setImmediate(() => { for (const line of lines) options.onLine(typeof line === "string" ? line : JSON.stringify(line)); });
      },
      kill() { record.kills += 1; },
      stderrTail() { return ""; },
      exit(code) { options.onExit(code); },
    };
  };
}
const init = (tools = CLAUDE_PLAYER_TOOLS, status = "connected") => ({ type: "system", subtype: "init", tools, mcp_servers: [{ name: "odm", status }] });
const success = { type: "result", subtype: "success", is_error: false, result: "Took the action." };

try {
  await test("Claude Code runs from the receiver's own profile, without an ambient API key", () => {
    const inherited = { PATH: "tools", CLAUDE_CONFIG_DIR: "normal-profile", ANTHROPIC_API_KEY: "synthetic-api-key", ANTHROPIC_AUTH_TOKEN: "synthetic-bearer" };
    const env = playerClaudeEnvironment(dir, CLAUDE_ENV, inherited);
    assert.equal(env.CLAUDE_CONFIG_DIR, path.join(dir, "claude-home"));
    assert.equal(env.PATH, "tools");
    assert.equal(env.ANTHROPIC_API_KEY, undefined);
    assert.equal(env.ANTHROPIC_AUTH_TOKEN, undefined);
    assert.equal(env.ENABLE_CLAUDEAI_MCP_SERVERS, "false", "the server adapter's lockdown environment is kept");
    assert.equal(env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, "1");
    assert.equal(inherited.CLAUDE_CONFIG_DIR, "normal-profile");
    assert.equal(inherited.ANTHROPIC_API_KEY, "synthetic-api-key");
  });

  await test("the MCP file names the receiver's header helper and holds no token", () => {
    const file = writeClaudeMcpConfig(dir, "https://odm.example/api/mcp", "'node' 'receiver.mjs' '--headers' 'private.json'");
    const saved = JSON.parse(readFileSync(file, "utf8"));
    assert.deepEqual(saved, { mcpServers: { odm: { type: "http", url: "https://odm.example/api/mcp", headersHelper: "'node' 'receiver.mjs' '--headers' 'private.json'" } } });
    assert.ok(!JSON.stringify(saved).includes("Authorization"));
    if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
  });

  await test("the run keeps the server adapter's lockdown and allows only the player tools", () => {
    const args = claudePlayerArgs(claudeArgs, { model: "sonnet", effort: "medium", mcpConfigPath: "/private/claude-mcp.json" });
    const after = (flag) => args[args.indexOf(flag) + 1];
    assert.equal(after("--tools"), "", "no built-in tools");
    assert.ok(args.includes("--strict-mcp-config"));
    assert.equal(after("--setting-sources"), "");
    assert.equal(after("--permission-mode"), "dontAsk");
    assert.ok(args.includes("--no-session-persistence"));
    assert.equal(after("--mcp-config"), "/private/claude-mcp.json");
    assert.equal(after("--model"), "sonnet");
    assert.equal(after("--effort"), "medium");
    assert.ok(!args.includes("--system-prompt-file"), "Claude Code's own system prompt; the decision comes as the user message");
    assert.equal(args.filter((arg) => arg === "--allowedTools").length, 1);
    const allowed = after("--allowedTools").split(",");
    assert.deepEqual(allowed, PLAYER_TOOLS.map((tool) => `mcp__odm__${tool}`), "the same tools Codex approves");
    assert.ok(!allowed.includes("mcp__odm__*"));
    for (const tool of ["odm_secret_action", "odm_subscribe_player_webhook", "odm_unsubscribe_player_webhook", "odm_dm_invoke", "odm_get_character"]) {
      assert.ok(!allowed.includes(`mcp__odm__${tool}`), `${tool} stays out`);
    }
    const blank = claudePlayerArgs(claudeArgs, { mcpConfigPath: "/private/claude-mcp.json" });
    assert.ok(!blank.includes("--model") && !blank.includes("--effort"), "no model or effort leaves Claude Code's own default");
  });

  const options = { binary: "fake-claude", cwd: dir, env: {}, prompt: "synthetic opportunity turn:act", timeoutMs: 200 };

  await test("a run sends the decision as its one user message and counts only a successful result", async () => {
    const record = {};
    let peer;
    await runClaudePlayerTurn(fakeSpawn([init(), "not json", success], record), ["-p"], { ...options, onPeer(p) { peer = p; } });
    assert.equal(record.binary, "fake-claude");
    assert.deepEqual(record.args, ["-p"]);
    assert.deepEqual(record.written, [{ type: "user", message: { role: "user", content: "synthetic opportunity turn:act" } }]);
    assert.equal(record.kills, 1, "the program is stopped once the turn is done");
    assert.equal(peer, undefined, "the receiver no longer holds a finished program");
  });

  await test("a run that fails, stops, reaches past ODM, cannot reach ODM or runs out of time is stopped and rejected", async () => {
    const cases = [
      [[init(), { type: "result", subtype: "error_max_turns", is_error: true }], /failed/],
      [[init(), { type: "result", subtype: "success", is_error: true, result: "Not logged in" }], /failed/],
      [[init(["mcp__odm__odm_take_action", "Bash"]), success], /its own tools/],
      [[init(CLAUDE_PLAYER_TOOLS, "failed"), success], /could not reach ODM/],
      [[{ type: "system", subtype: "init", tools: [], mcp_servers: [] }, success], /could not reach ODM/],
      [null, /timed out/],
    ];
    for (const [lines, reason] of cases) {
      const record = {};
      await assert.rejects(runClaudePlayerTurn(fakeSpawn(lines, record), [], options), reason);
      assert.equal(record.kills, 1);
    }
    let exit;
    const record = {};
    const spawnThenExit = (binary, args, opts) => { const program = fakeSpawn(null, record)(binary, args, opts); exit = () => program.exit(1); return program; };
    const running = runClaudePlayerTurn(spawnThenExit, [], { ...options, timeoutMs: 5000 });
    exit();
    await assert.rejects(running, /Claude Code stopped/);
    assert.equal(record.kills, 1);
  });

  // The public CLI, polling a stub MCP transport, with Claude Code replaced
  // by a stand-in program that reports one successful run.
  const mockPath = path.join(dir, "fake-mcp.mjs");
  const helperPath = path.join(dir, "fake-token.mjs");
  const configPath = path.join(dir, "receiver.json");
  const runsPath = path.join(dir, "runs.json");
  writeFileSync(helperPath, 'process.stdout.write(JSON.stringify({Authorization:"Bearer fixture-token"}));');
  writeFileSync(mockPath, `
    import assert from "node:assert/strict";
    import { registerHooks } from "node:module";
    // The stand-in is source inside a string inside this file: a Windows path
    // written into it would lose its backslashes, so it comes by environment.
    const claude = \`
      import { writeFileSync } from "node:fs";
      export function spawnProgram(binary, args, options) {
        return {
          write(line) {
            writeFileSync(process.env.PLAYER_CLAUDE_TEST_RUNS, JSON.stringify({ binary, args, cwd: options.cwd, configDir: options.env.CLAUDE_CONFIG_DIR, prompt: JSON.parse(line).message.content }));
            setImmediate(() => {
              options.onLine(JSON.stringify({ type: "system", subtype: "init", tools: ["mcp__odm__odm_take_action"], mcp_servers: [{ name: "odm", status: "connected" }] }));
              options.onLine(JSON.stringify({ type: "result", subtype: "success", is_error: false }));
            });
          },
          kill() {}, stderrTail() { return ""; },
        };
      }
    \`;
    registerHooks({ resolve(specifier, context, next) {
      if (specifier.endsWith("/harness/process.ts")) return { url: "data:text/javascript," + encodeURIComponent(claude), shortCircuit: true };
      if (specifier.endsWith("/jsonrpc-stdio.ts")) throw new Error("The Claude receiver started Codex");
      return next(specifier, context);
    }});
    let reads = 0;
    globalThis.fetch = async (url, request) => {
      assert.equal(url, "https://odm.example.test/api/mcp");
      assert.equal(request.headers.Authorization, "Bearer fixture-token");
      const body = JSON.parse(request.body);
      let result = {};
      if (body.method !== "initialize") {
        assert.equal(body.params.name, "odm_get_player_webhook_opportunities");
        const snapshot = ++reads <= 2
          ? { campaignId: "table-a", characterId: "hero-a", seq: 7, lifecycle: "active", busy: false, opportunities: [{ opportunityId: "turn:act", type: "turn_started", phase: "act" }] }
          : { campaignId: "table-a", characterId: "hero-a", seq: 8, lifecycle: "ended", busy: false, opportunities: [] };
        result = { content: [{ type: "text", text: JSON.stringify(snapshot) }] };
      }
      return Response.json({ jsonrpc: "2.0", id: body.id, result });
    };
  `);
  const cli = fileURLToPath(new URL("./player-webhook-receiver.mjs", import.meta.url));
  const seat = { delivery: "poll", id: "seat-a", campaignId: "table-a", characterId: "hero-a", mcpUrl: "https://odm.example.test/api/mcp" };
  const listen = (extra) => {
    writeFileSync(configPath, JSON.stringify({ mcpUrl: seat.mcpUrl, delivery: "poll", campaignId: "table-a", characterId: "hero-a", stateDirectory: "claude-seat", authCommand: [process.execPath, helperPath], effort: "medium", ...extra }));
    return spawnSync(process.execPath, ["--import", pathToFileURL(mockPath).href, cli, "--listen", configPath], { encoding: "utf8", timeout: 15000, env: { ...process.env, PLAYER_CLAUDE_TEST_RUNS: runsPath } });
  };

  await test("a receiver file with \"agent\": \"claude\" wakes Claude Code for a polled turn", () => {
    const state = path.join(dir, "claude-seat");
    mkdirSync(state, { recursive: true });
    writeFileSync(path.join(state, "subscription.json"), JSON.stringify(seat));
    const result = listen({ agent: "claude", claudeBinary: process.execPath });
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
    assert.match(result.stdout, /campaign ended/);
    assert.doesNotMatch(result.stdout + result.stderr, /fixture-token/);
    const run = JSON.parse(readFileSync(runsPath, "utf8"));
    assert.equal(run.binary, process.execPath, "claudeBinary names the program");
    assert.equal(run.cwd, path.join(state, "scratch"));
    assert.equal(run.configDir, path.join(state, "claude-home"));
    assert.match(run.prompt, /turn:act/);
    assert.match(run.prompt, /An authenticated ODM status check/);
    assert.equal(run.args[run.args.indexOf("--permission-mode") + 1], "dontAsk");
    const mcpFile = run.args[run.args.indexOf("--mcp-config") + 1];
    assert.equal(mcpFile, path.join(state, "claude-mcp.json"));
    const mcpConfig = readFileSync(mcpFile, "utf8");
    assert.doesNotMatch(mcpConfig, /fixture-token/);
    assert.match(JSON.parse(mcpConfig).mcpServers.odm.headersHelper, /--headers/);
    const ledger = JSON.parse(readFileSync(path.join(state, "inbox.json"), "utf8"));
    assert.equal(ledger.threadId, null, "a Claude run keeps no thread between decisions");
    assert.deepEqual(Object.values(ledger.jobs).map((job) => [job.event.opportunityId, job.state]), [["turn:act", "complete"]]);
  });

  await test("an unknown agent is refused before anything starts", () => {
    const result = listen({ agent: "gemini" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Agent must be "codex" or "claude"/);
  });

  console.log(`${passed} Claude Code player receiver tests passed`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
