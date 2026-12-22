// Run this on the player's computer, never on ODM's server account.
import { execFile, spawn, spawnSync } from "node:child_process";
import { readFileSync, mkdirSync, existsSync, unlinkSync, renameSync } from "node:fs";
import { register } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { pollPlayerEvents, selectPollSubscription } from "./lib/player-webhook-poll.mjs";
import { LockRefused, PlayerInbox, atomicJson, playerPrompt, receiverServer, stillCurrent, takeReceiverLock } from "./lib/player-webhook-receiver.mjs";
import { promptSecret, saveToken, tokenStore } from "./lib/player-token-store.mjs";

import { runCodexPlayerTurn, playerCodexEnvironment, playerMcpOverride } from "./lib/player-webhook-codex.mjs";
import { claudePlayerArgs, playerClaudeEnvironment, runClaudePlayerTurn, writeClaudeMcpConfig } from "./lib/player-webhook-claude.mjs";

register("./lib/register-alias.mjs", import.meta.url);
const MODES = ["--setup", "--save-token", "--login", "--subscribe", "--listen", "--headers", "--unsubscribe"];
const [mode, configArg] = process.argv.slice(2);
if (!MODES.includes(mode) || !configArg) {
  console.error("Usage: node scripts/player-webhook-receiver.mjs --setup|--listen|--save-token|--login|--subscribe|--unsubscribe <private-config.json>");
  process.exit(1);
}
const configPath = path.resolve(configArg);
const config = JSON.parse(readFileSync(configPath, "utf8"));
const directory = path.resolve(path.dirname(configPath), config.stateDirectory ?? "player-webhook-state");
const subscriptionFile = path.join(directory, "subscription.json");
const receiverCodexHome = path.join(directory, "codex-home");
const receiverClaudeHome = path.join(directory, "claude-home");
// The agent this receiver wakes: Codex unless the file says "claude".
const agent = config.agent ?? "codex";
const agentName = agent === "claude" ? "Claude Code" : "Codex";
// Without an authCommand, the token lives in the operating system's store.
const store = tokenStore(directory);

// An error whose message holds no secret, so it may be printed as it is.
class Plain extends Error {}
class AccessDenied extends Error {}

async function headers() {
  if (config.authCommand === undefined) {
    return { Authorization: `Bearer ${await store.read()}` };
  }
  if (!Array.isArray(config.authCommand) || !config.authCommand.length || config.authCommand.some((s) => typeof s !== "string")) throw new Error("Configure authCommand as an executable and argument list.");
  const { stdout } = await promisify(execFile)(config.authCommand[0], config.authCommand.slice(1), { windowsHide: true, maxBuffer: 8192, timeout: 10_000 });
  const value = JSON.parse(stdout);
  if (typeof value.Authorization !== "string" || !/^Bearer\s+\S+$/i.test(value.Authorization)) throw new Error("The credential helper did not return bearer headers.");
  return { Authorization: value.Authorization };
}

// Read once per process and kept: on Windows each read starts PowerShell,
// which a companion checking every few seconds cannot afford. A token the
// server refuses is read again once, for a helper that hands out short-lived
// ones.
let auth = null;
async function mcp(method, params) {
  let response;
  for (;;) {
    const fresh = auth === null;
    auth ??= await headers();
    response = await fetch(config.mcpUrl, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(30_000),
      headers: { ...auth, "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-03-26" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    if (response.status !== 401 && response.status !== 403) break;
    auth = null;
    if (fresh) throw new AccessDenied();
  }
  if (!response.ok) throw new Error("ODM connection failed; check the grant and server.");
  const body = await response.text();
  let message;
  if (response.headers.get("content-type")?.includes("text/event-stream")) {
    message = body.split("\n").filter((line) => line.startsWith("data:")).map((line) => JSON.parse(line.slice(5))).find((item) => item.id === 1);
  } else message = JSON.parse(body);
  if (!message || message.error) throw new Error("ODM refused the request.");
  return message.result;
}
// A tool ODM refused. Its own reason is kept for matching against known
// cases; it is not printed as it is.
class Refused extends Error {
  constructor(reason) { super("ODM refused the player tool; inspect the connection and current character."); this.reason = reason; }
}
async function tool(name, args) {
  const result = await mcp("tools/call", { name, arguments: args });
  const text = result.content.filter((item) => item.type === "text").map((item) => item.text).join("");
  if (result.isError) throw new Refused(text);
  return JSON.parse(text);
}
function quoteCommand(value) {
  if (process.platform === "win32") {
    if (/["%!\r\n]/.test(value)) throw new Error("Helper paths cannot contain quotes, expansion characters or newlines.");
    return `"${value}"`;
  }
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function checkMcpUrl() {
  const url = new URL(config.mcpUrl);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new Plain("Configure a plain HTTPS MCP URL (mcpUrl).");
}

// A bare name, like the receiver file's "codex", is looked up the way the
// server finds its programs: on Windows npm installs codex.cmd, and spawn()
// does not find that by its bare name.
async function agentBinary() {
  const name = agent === "claude" ? config.claudeBinary ?? "claude" : config.codexBinary ?? "codex";
  if (os.platform() !== "win32" || /[\\/]/.test(name) || path.extname(name)) return name;
  const { findBinary } = await import("../src/lib/harness/discover.ts");
  return (await findBinary([name])) ?? name;
}

async function agentShim() {
  const { resolveWindowsShim } = await import("../src/lib/harness/discover.ts");
  return resolveWindowsShim(await agentBinary());
}

async function agentEnvironment() {
  if (agent !== "claude") return playerCodexEnvironment(directory);
  const { CLAUDE_ENV } = await import("../src/lib/harness/adapters/claude.ts");
  return playerClaudeEnvironment(directory, CLAUDE_ENV);
}

// The agent handles its own sign-in in the player's terminal: Codex by
// device code, Claude Code with its subscription sign-in. Either goes into
// the receiver's own profile folder. No credentials are read, copied from
// their normal profile, or logged here.
async function login() {
  mkdirSync(agent === "claude" ? receiverClaudeHome : receiverCodexHome, { recursive: true, mode: 0o700 });
  const { command, prefix } = await agentShim();
  const args = agent === "claude" ? ["auth", "login", "--claudeai"] : ["login", "--device-auth"];
  const env = await agentEnvironment();
  const exitCode = await new Promise((resolve, reject) => {
    const child = spawn(command, [...prefix, ...args], { env, stdio: "inherit", windowsHide: true });
    child.on("error", () => reject(new Plain(agent === "claude"
      ? "Claude Code could not be started. Install Claude Code, or set claudeBinary in the config to its path."
      : "Codex could not be started. Install the Codex CLI, or set codexBinary in the config to its path.")));
    child.on("exit", resolve);
  });
  if (exitCode !== 0) throw new Plain(`${agentName} sign-in did not finish.`);
}

async function signedIn() {
  if (!existsSync(agent === "claude" ? receiverClaudeHome : receiverCodexHome)) return false;
  const { command, prefix } = await agentShim();
  const env = await agentEnvironment();
  if (agent !== "claude") {
    const result = spawnSync(command, [...prefix, "login", "status"], { env, stdio: "ignore", windowsHide: true, timeout: 30_000 });
    return result.status === 0;
  }
  // `claude auth status` prints JSON; only a profile that says it is signed
  // in counts.
  const result = spawnSync(command, [...prefix, "auth", "status", "--json"], { env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true, timeout: 30_000 });
  try { return result.status === 0 && JSON.parse(result.stdout).loggedIn === true; } catch { return false; }
}

async function askForToken() {
  const token = await promptSecret("Paste this connection's token (from Settings > Connected agents; it is not shown): ");
  try {
    await saveToken(store, token);
  } catch (error) {
    throw new Plain(error instanceof Error ? error.message : "The token could not be saved.");
  }
  console.log(`Token saved in ${store.where}.`);
}

async function subscribe() {
  if (existsSync(subscriptionFile)) throw new Plain("A subscription is already saved here. Unsubscribe before replacing it.");
  if (config.delivery === "poll") {
    // The game UI owns slot assignment. Re-registering a poll link through
    // MCP can replace an existing one for this grant and campaign.
    const { subscriptions } = await tool("odm_list_player_webhooks", {});
    const subscription = selectPollSubscription(subscriptions, config);
    if (!subscription) throw new Plain("No polling seat for this campaign and character. In ODM, make a poll link on this dedicated connection, then run setup again. Do not copy the link.");
    atomicJson(subscriptionFile, { ...subscription, mcpUrl: config.mcpUrl });
    console.log("Polling seat attached. No poll link or receiver address is needed here.");
    return;
  }
  let subscription;
  try {
    subscription = await tool("odm_subscribe_player_webhook", { campaignId: config.campaignId, characterId: config.characterId, url: config.receiverUrl });
  } catch (error) {
    if (error instanceof Refused && /already has a webhook receiver/i.test(error.reason)) {
      throw new Plain("ODM already has a receiver registered for this character, from another folder or computer. Run --unsubscribe there, or revoke that connection under Settings > Connected agents, then run --setup again.");
    }
    throw new Plain("ODM did not register the webhook. Check that the server's admin allowed this receiver address (Admin > Player agents) and that this character is still the one you play at that table.");
  }
  atomicJson(subscriptionFile, subscription);
  console.log("Subscription saved privately. Its signing secret was not printed.");
}

function savedSubscription() {
  const saved = JSON.parse(readFileSync(subscriptionFile, "utf8"));
  const transportMatches = config.delivery === "poll"
    ? saved.delivery === "poll" && saved.mcpUrl === config.mcpUrl
    : saved.delivery !== "poll" && saved.url === config.receiverUrl;
  if (!transportMatches || saved.campaignId !== config.campaignId || saved.characterId !== config.characterId) {
    throw new Plain("This folder's saved webhook is for another campaign, character or address than this config. Give this config its own stateDirectory, or run --unsubscribe with the old config first.");
  }
  return saved;
}

// Everything before --listen, in one run: the token once, ODM's answer to
// it, the receiver's own Codex or Claude Code sign-in, and the webhook
// registration. Steps
// already done are kept, after asking ODM whether they still hold: a
// connection that expired or was revoked takes its webhook with it.
async function setup() {
  checkMcpUrl();
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  let storedEarlier = false;
  if (config.authCommand === undefined) {
    try { await store.read(); storedEarlier = true; } catch { storedEarlier = false; }
    if (storedEarlier) console.log(`A token is already saved in ${store.where}; --save-token replaces it.`);
    else await askForToken();
  }
  try {
    await mcp("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "odm-player-receiver", version: "1" } });
  } catch {
    throw new Plain(storedEarlier
      ? "ODM did not accept the saved token. If you made a new connection, run --save-token with its token, then --setup again. Otherwise check mcpUrl."
      : "ODM did not accept this connection. Check mcpUrl, and that the connection still exists with Read and Play.");
  }
  console.log("ODM accepted the connection.");
  if (await signedIn()) console.log(`The receiver's ${agentName} profile is already signed in.`);
  else {
    console.log(`Sign the receiver's own ${agentName} profile in (your usual ${agentName} sign-in is not touched):`);
    await login();
  }
  if (existsSync(subscriptionFile)) {
    const saved = savedSubscription();
    let live = true;
    try { await tool("odm_get_player_webhook_opportunities", { subscriptionId: saved.id }); } catch { live = false; }
    if (live) console.log("The player subscription is already registered.");
    else if (config.delivery === "poll") {
      throw new Plain("The saved polling seat could not be verified. Check the server and the seat in Connected agents before pairing again; do not start another agent for the same character.");
    } else {
      // Kept beside the ledger rather than deleted, for anyone checking an
      // uncertain turn later.
      renameSync(subscriptionFile, `${subscriptionFile}.gone-${Date.now()}`);
      console.log("The saved webhook is no longer on the server (it was removed, or its connection expired or was revoked). Registering it again.");
      await subscribe();
    }
  } else await subscribe();
  console.log(`Done. Start the receiver and keep it running:\n  node scripts/player-webhook-receiver.mjs --listen ${configArg}`);
  if (config.delivery !== "poll") console.log(`Then point an HTTPS tunnel at http://127.0.0.1:${config.port ?? 8787} so ${config.receiverUrl} reaches it.`);
}

try {
  if (config.delivery !== undefined && !["push", "poll"].includes(config.delivery)) throw new Plain('Delivery must be "push" or "poll".');
  if (!["codex", "claude"].includes(agent)) throw new Plain('Agent must be "codex" or "claude".');
  if (mode === "--setup") {
    await setup();
  } else if (mode === "--save-token") {
    if (config.authCommand !== undefined) throw new Plain("This config reads its token through authCommand, so a saved token would not be used. Remove authCommand to use the saved one.");
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    await askForToken();
  } else if (mode === "--login") {
    await login();
  } else if (mode === "--headers") {
    process.stdout.write(JSON.stringify(await headers()));
  } else {
    checkMcpUrl();
    await mcp("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "odm-player-receiver", version: "1" } });
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    if (mode === "--subscribe") {
      await subscribe();
      console.log("Start --listen.");
    } else if (mode === "--unsubscribe") {
      // Read as saved, not checked against the config: a receiver whose
      // address changed (a new tunnel) is told to unsubscribe the old one.
      const subscription = JSON.parse(readFileSync(subscriptionFile, "utf8"));
      await tool("odm_unsubscribe_player_webhook", { subscriptionId: subscription.id });
      unlinkSync(subscriptionFile);
      // Leave the local ledger for inspecting any uncertain submissions.
      console.log("Player subscription removed. Stop the receiver with Ctrl+C if it is still running.");
    } else {
      const subscription = savedSubscription();
      let release;
      try {
        release = takeReceiverLock(path.join(directory, "receiver.lock"));
      } catch (error) {
        throw error instanceof LockRefused ? new Plain(error.message) : error;
      }
      process.once("exit", release);
      const inbox = new PlayerInbox(directory);
      const helper = [process.execPath, fileURLToPath(import.meta.url), "--headers", configPath].map(quoteCommand).join(" ");
      const scratch = path.join(directory, "scratch");
      mkdirSync(scratch, { recursive: true, mode: 0o700 });
      const binary = await agentBinary();
      const env = await agentEnvironment();
      const prompt = (event) => playerPrompt(event, config.playerInstructions ?? "Play only your assigned character, helpfully and concisely.",
        config.delivery === "poll" ? "An authenticated ODM status check" : undefined);
      let activePeer;
      let wake;
      if (agent === "claude") {
        const { spawnProgram } = await import("../src/lib/harness/process.ts");
        const { claudeArgs } = await import("../src/lib/harness/adapters/claude.ts");
        mkdirSync(receiverClaudeHome, { recursive: true, mode: 0o700 });
        const args = claudePlayerArgs(claudeArgs, { model: config.model, effort: config.effort, mcpConfigPath: writeClaudeMcpConfig(directory, config.mcpUrl, helper) });
        wake = (event) => runClaudePlayerTurn(spawnProgram, args, {
          binary, cwd: scratch, env, prompt: prompt(event),
          onPeer(peer) { activePeer = peer; },
        });
      } else {
        const { startJsonRpc } = await import("../src/lib/harness/jsonrpc-stdio.ts");
        const { codexArgs } = await import("../src/lib/harness/adapters/codex.ts");
        mkdirSync(receiverCodexHome, { recursive: true, mode: 0o700 });
        const args = [...codexArgs({ mcpUrl: null, images: false, disableServers: [], catalogPath: null }), "-c",
          playerMcpOverride(config.mcpUrl, helper)];
        wake = (event) => runCodexPlayerTurn(startJsonRpc, args, {
          binary, cwd: scratch, env,
          threadId: inbox.state.threadId, model: config.model, effort: config.effort,
          prompt: prompt(event),
          onThreadId(threadId) { inbox.state.threadId = threadId; inbox.save(); },
          onPeer(peer) { activePeer = peer; },
        });
      }
      const abort = new AbortController();
      const readState = () => tool("odm_get_player_webhook_opportunities", { subscriptionId: subscription.id });
      const check = async (event) => {
        if (event.subscriptionId !== subscription.id) return false;
        const state = await readState();
        if (abort.signal.aborted) throw new Error("The player companion is stopping.");
        if (config.delivery === "poll" && state.characterId !== subscription.characterId) return false;
        return stillCurrent(state, event);
      };
      if (config.delivery === "poll") {
        const stop = () => { abort.abort(); activePeer?.kill(); };
        process.once("SIGINT", stop);
        process.once("SIGTERM", stop);
        console.log("Checking for decisions from this computer. No inbound connection is needed. Press Ctrl+C to stop.");
        let failures = 0;
        try {
          while (!abort.signal.aborted) {
            let state, events;
            try {
              state = await readState();
              if (abort.signal.aborted) break;
              events = pollPlayerEvents(state, subscription);
              if (state.characterId !== subscription.characterId) {
                // The server moved the seat to the player's new hero, and it
                // still counts them present at a table that waits for players.
                console.log("This seat now plays another character, so this companion stopped. To play that one, pair it with its own state folder; otherwise run --unsubscribe so the table does not wait on this seat.");
                break;
              }
              if (state.lifecycle === "ended") {
                console.log("The campaign ended. This player has stopped.");
                break;
              }
              failures = 0;
            } catch (error) {
              if (error instanceof AccessDenied || error instanceof Refused) {
                throw new Plain("ODM no longer accepts this polling seat. Check the connection and seat in Connected agents.");
              }
              failures += 1;
              if (failures === 1) console.error("Could not check this player's turn. Waiting before trying the status again.");
            }
            if (abort.signal.aborted) break;
            if (!failures && state.lifecycle === "active") {
              for (const event of events) inbox.accept(event, { skipUncertainCorrection: true });
              await inbox.processOne(check, wake);
            }
            const wait = failures ? Math.min(60_000, 5000 * 2 ** Math.min(failures - 1, 4))
              : state.lifecycle === "active" ? 5000 : 30_000;
            await delay(wait, undefined, { signal: abort.signal });
          }
        } catch (error) {
          if (error?.name !== "AbortError") throw error;
        } finally {
          process.removeListener("SIGINT", stop);
          process.removeListener("SIGTERM", stop);
        }
      } else {
        const server = receiverServer({ ...subscription, path: new URL(config.receiverUrl).pathname }, inbox);
        server.requestTimeout = 10_000;
        server.headersTimeout = 10_000;
        server.listen(config.port ?? 8787, "127.0.0.1", () => console.log("Player receiver listening on loopback. Keep the HTTPS tunnel and this process running."));
        const timer = setInterval(() => void inbox.processOne(check, wake).catch(() => console.error("Receiver storage failed; inspect local state.")), 1000);
        const stop = () => { clearInterval(timer); activePeer?.kill(); server.close(); };
        process.on("SIGINT", stop);
        process.on("SIGTERM", stop);
      }
    }
  }
} catch (error) {
  // Helper output and raw server/app-server errors can contain credentials,
  // so only this script's own plain messages are printed.
  console.error(error instanceof Plain
    ? error.message
    : "Receiver setup failed. Check the private config, saved token or credential helper, grant scopes, allowed receiver address and saved subscription. No secrets were printed.");
  process.exitCode = 1;
}
