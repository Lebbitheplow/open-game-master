// Claude Code as the player's agent, beside player-webhook-codex.mjs. The
// receiver starts one headless Claude Code run per wake, with the same
// lockdown the server's own Claude adapter uses (src/lib/harness/adapters/
// claude.ts): no built-in tools, no user or project settings, hooks or
// CLAUDE.md, and only the player tools below allowed. Each wake is a fresh
// session: the prompt has it read the table again before every write, so
// nothing is carried from one decision to the next.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { PLAYER_TOOLS } from "./player-webhook-codex.mjs";

export const CLAUDE_SERVER = "odm";
const PREFIX = `mcp__${CLAUDE_SERVER}__`;
export const CLAUDE_PLAYER_TOOLS = Object.freeze(PLAYER_TOOLS.map((tool) => `${PREFIX}${tool}`));

// The receiver's own Claude Code profile, apart from the player's usual one
// (CLAUDE_CONFIG_DIR), signed in with `--login`. base is the server
// adapter's CLAUDE_ENV: no claude.ai connectors, IDE, advisor or
// non-essential traffic. An API key or bearer in the parent shell must not
// switch the player's subscription sign-in to paid API billing.
export function playerClaudeEnvironment(directory, base = {}, inherited = process.env) {
  const env = { ...inherited, ...base, CLAUDE_CONFIG_DIR: path.join(directory, "claude-home") };
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  return env;
}

// The MCP file holds the address and the receiver's own --headers command,
// never the token: Claude Code runs the helper for each connection, as
// Codex runs http_headers_helper.
export function writeClaudeMcpConfig(directory, url, helper) {
  const file = path.join(directory, "claude-mcp.json");
  writeFileSync(file, JSON.stringify({ mcpServers: { [CLAUDE_SERVER]: { type: "http", url, headersHelper: helper } } }), { mode: 0o600 });
  return file;
}

// claudeArgs is the server adapter's flag list, called with no MCP file so
// that its blanket mcp__odm__* allowance is not added; the exact player
// tools are allowed here instead, and dontAsk refuses the rest.
export function claudePlayerArgs(claudeArgs, options) {
  return [
    ...claudeArgs({ systemPromptPath: null, model: options.model ?? "", effort: options.effort ?? "", mcpConfigPath: null }),
    "--mcp-config", options.mcpConfigPath,
    "--allowedTools", CLAUDE_PLAYER_TOOLS.join(","),
  ];
}

function parse(line) {
  try {
    const value = JSON.parse(line);
    return value && typeof value === "object" ? value : null;
  } catch { return null; }
}

// One wake: the prompt goes in as the session's only user message, and the
// run counts only when Claude Code reports a successful result. A run that
// starts with any tool beyond ODM's, cannot reach ODM, fails, stops or runs
// out of time is killed and rejected, so the inbox marks the decision
// uncertain and never replays it.
export async function runClaudePlayerTurn(spawnProgram, args, options) {
  let resolveTurn, rejectTurn;
  const completed = new Promise((resolve, reject) => { resolveTurn = resolve; rejectTurn = reject; });
  completed.catch(() => {});
  const program = spawnProgram(options.binary, args, {
    cwd: options.cwd, env: options.env,
    // A runaway line stops the run rather than growing without end.
    maxLineBytes: 4 * 1024 * 1024,
    onLine(line) {
      const event = parse(line);
      if (!event) return;
      if (event.type === "system" && event.subtype === "init") {
        const tools = Array.isArray(event.tools) ? event.tools.map(String) : [];
        if (tools.some((tool) => !tool.startsWith(PREFIX))) { rejectTurn(new Error("Claude Code started with its own tools on.")); return; }
        const servers = Array.isArray(event.mcp_servers) ? event.mcp_servers : [];
        const odm = servers.find((server) => server?.name === CLAUDE_SERVER);
        if (!odm || odm.status !== "connected") rejectTurn(new Error("Claude Code could not reach ODM."));
        return;
      }
      if (event.type === "result") {
        if (event.is_error === true || (event.subtype !== undefined && event.subtype !== "success")) rejectTurn(new Error("Player turn failed."));
        else resolveTurn();
      }
    },
    onExit() { rejectTurn(new Error("Claude Code stopped.")); },
  });
  options.onPeer?.(program);
  const timeout = setTimeout(() => rejectTurn(new Error("Player turn timed out.")), options.timeoutMs ?? 180_000);
  try {
    program.write(JSON.stringify({ type: "user", message: { role: "user", content: options.prompt } }));
    await completed;
  } finally { clearTimeout(timeout); program.kill(); options.onPeer?.(undefined); }
}
