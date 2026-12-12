// Grok Build (xAI's `grok`), driven over the Agent Client Protocol on stdio,
// the same way T3 Code drives it.
//
// NOT YET RUN on a real install (Grok Build is not installed on the machine
// this was written on), so the admin page marks its lockdown unproven. Its
// picture run was since run on Grok Build 1.0.104 on Windows.
//
// Lockdown, "contained": `--permission-mode dontAsk` refuses anything not
// pre-approved; every permission request ODM receives for anything but its
// own MCP tools is rejected; the session's agent profile names only ODM's
// tools; the Claude and Cursor MCP imports are switched off; the working
// folder is an empty scratch directory; and the program is told the client
// offers no file system or terminal at all.

import { closeSync, constants, fstatSync, openSync, readSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { startJsonRpc } from "../jsonrpc-stdio.ts";
import { runProgram } from "../process.ts";
import type { HarnessAdapter, HarnessModel, HarnessStartOptions } from "../types.ts";

export const GROK_ENV = {
  GROK_CLAUDE_MCPS_ENABLED: "0",
  GROK_CURSOR_MCPS_ENABLED: "0",
  GROK_DISABLE_AUTOUPDATER: "1",
};

// Pure, so scripts/test-harness-args.mjs can pin it.
export function grokArgs(): string[] {
  return ["--permission-mode", "dontAsk", "agent", "stdio"];
}

// An agent profile listing ODM's tools only. Grok names MCP tools
// server__tool; an image tool is added for a picture run alone, the drawing
// one or, for a run that changes a picture, the editing one.
export function grokAgentProfile(system: string, images: boolean, edits = false): string {
  const tools = ["odm__*", ...(images ? [edits ? "image_edit" : "image_gen"] : [])];
  return [
    "---",
    "name: odm-dm",
    "description: Open Game Master",
    `tools: [${tools.map((tool) => JSON.stringify(tool)).join(", ")}]`,
    "---",
    "",
    system,
    "",
  ].join("\n");
}

export function parseGrokModels(output: string): HarnessModel[] {
  const models: HarnessModel[] = [];
  for (const line of output.split("\n")) {
    const match = /^\s*[-*]?\s*(grok[\w.-]*)/i.exec(line);
    if (match && !models.some((entry) => entry.id === match[1])) {
      models.push({ id: match[1], label: match[1] });
    }
  }
  return models;
}

// `grok --version` prints "grok 1.0.60 (01a8e1c591c0)": the version is the
// first word that reads as one, not the last word, which is the build.
export function grokVersion(output: string): string | undefined {
  return /\d+\.\d+[\w.+-]*/.exec(output)?.[0] ?? (output.trim().split(/\s+/).pop() || undefined);
}

// A picture file the program says it saved, when it is inside one of the
// folders it may write and no larger than a picture is. The path comes from
// the program, so it is judged by where it really leads: links are followed
// before the check (a link in the session folder to a key elsewhere is
// outside), the last step is opened without following a link swapped in
// since, and the size is read from the open file and never trusted past the
// cap, so a file that grows after the check is not read whole. A FIFO or
// device is not a picture: non-blocking open, then refused as not a file.
const MAX_PICTURE_FILE_BYTES = 8 * 1024 * 1024;
export function readPicture(file: string, within: string[]): Buffer | null {
  let fd: number | null = null;
  try {
    const full = realpathSync(path.resolve(file));
    const inside = within.some((folder) => {
      let root: string;
      try {
        root = realpathSync(path.resolve(folder));
      } catch {
        return false;
      }
      const relative = path.relative(root, full);
      return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
    });
    if (!inside) {
      return null;
    }
    // O_NOFOLLOW and O_NONBLOCK are not defined on Windows, where neither
    // a FIFO nor a swapped link of this kind applies.
    fd = openSync(full, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_PICTURE_FILE_BYTES) {
      return null;
    }
    const buffer = Buffer.alloc(MAX_PICTURE_FILE_BYTES + 1);
    let length = 0;
    let read = 0;
    do {
      read = readSync(fd, buffer, length, buffer.length - length, null);
      length += read;
    } while (read > 0 && length <= MAX_PICTURE_FILE_BYTES);
    return length > MAX_PICTURE_FILE_BYTES ? null : buffer.subarray(0, length);
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      closeSync(fd);
    }
  }
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

async function start(options: HarnessStartOptions) {
  const profilePath = path.join(options.cwd, "odm-dm.md");
  writeFileSync(profilePath, grokAgentProfile(options.system, Boolean(options.images), Boolean(options.edits)), { mode: 0o600 });
  let closed = false;
  let sessionId = "";
  let turnText = "";
  // A picture run's own tool, by the calls that named it. Grok asks leave
  // before it paints (seen in 1.0.104; the ask is titled "imagine: ..." with
  // no tool name in it), and a run that refused the ask ended with no
  // picture. The call is known by its id from the update that announced it.
  const pictureTool = options.images ? (options.edits ? "image_edit" : "image_gen") : "";
  const pictureCalls = new Set<string>();

  const peer = startJsonRpc(
    options.binary,
    grokArgs(),
    { cwd: options.cwd, env: { ...options.env, ...GROK_ENV } },
    {
      onNotification(method, params) {
        if (method !== "session/update") {
          return;
        }
        const update = (params.update ?? {}) as Record<string, unknown>;
        const kind = update.sessionUpdate;
        if (kind === "agent_message_chunk") {
          const content = (update.content ?? {}) as { type?: string; text?: string; data?: string; mimeType?: string };
          if (content.type === "text" && content.text) {
            turnText += content.text;
            options.onEvent({ type: "delta", text: content.text });
          } else if (content.type === "image" && content.data) {
            options.onEvent({ type: "image", bytes: Buffer.from(content.data, "base64"), mime: content.mimeType ?? "image/png" });
          }
          return;
        }
        // An id announced again under another title is that tool's now, so
        // its ask is refused like any other.
        if (kind === "tool_call" && typeof update.toolCallId === "string") {
          if (pictureTool && update.title === pictureTool) {
            pictureCalls.add(update.toolCallId);
          } else {
            pictureCalls.delete(update.toolCallId);
          }
        }
        // Its result names the file Grok saved, in its own session folder
        // under ~/.grok/sessions and not in the run's folder, where the
        // picture runner looks: the file is read here and handed on as the
        // picture. Only a path inside that session folder or the run's is
        // opened (the rest of ~/.grok is Grok's own state, which no picture
        // needs), and the runner checks the bytes are a picture before
        // keeping them.
        if (kind === "tool_call_update" && update.status === "completed" && pictureCalls.has(textOf(update.toolCallId))) {
          const saved = textOf((update.rawOutput as { path?: unknown } | undefined)?.path);
          const bytes = saved ? readPicture(saved, [options.cwd, path.join(os.homedir(), ".grok", "sessions")]) : null;
          if (bytes) {
            options.onEvent({ type: "image", bytes, mime: "image/jpeg" });
          }
        }
        if (kind === "tool_call" || kind === "tool_call_update") {
          // A new tool round begins; text written before it was not the
          // narration. The bridge was streamed that text already, so it is
          // told too: Grok wrote its notes on the scene there ("Mother Hesk
          // is already on the green, and Kara has asked her...") and they
          // reached the table, and text before one of Grok's own tools ran
          // into the text after it ("the village.Mother Hesk").
          turnText = "";
          if (kind === "tool_call") {
            options.onEvent({ type: "tool_round" });
          }
        }
      },
      onRequest(method, params) {
        if (method === "session/request_permission") {
          const toolCall = (params.toolCall ?? {}) as { toolCallId?: string; title?: string; kind?: string; rawInput?: unknown };
          const title = textOf(toolCall.title);
          const odm = /\bodm__|^odm[_ ]/i.test(title) || toolCall.kind === "mcp" || pictureCalls.has(textOf(toolCall.toolCallId));
          const opts = (params.options ?? []) as Array<{ optionId: string; kind?: string }>;
          const allow = opts.find((option) => option.kind === "allow_once") ?? opts.find((option) => /allow/.test(option.kind ?? ""));
          const reject = opts.find((option) => option.kind === "reject_once") ?? opts.find((option) => /reject/.test(option.kind ?? ""));
          if (odm && allow) {
            return { outcome: { outcome: "selected", optionId: allow.optionId } };
          }
          return reject ? { outcome: { outcome: "selected", optionId: reject.optionId } } : { outcome: { outcome: "cancelled" } };
        }
        if (method.startsWith("fs/") || method.startsWith("terminal/")) {
          throw new Error("This client offers no file system or terminal.");
        }
        if (method === "x.ai/ask_user_question" || method === "_x.ai/ask_user_question") {
          return { answers: [] };
        }
        throw new Error(`Unsupported request ${method}`);
      },
      onExit(code, stderr) {
        if (!closed) {
          if (code !== 0 && stderr) {
            options.onEvent({
              type: "error",
              kind: /log ?in|auth/i.test(stderr) ? "signed-out" : "crash",
              message: stderr.split("\n").filter(Boolean).slice(-2).join(" ").slice(0, 400),
            });
          }
          options.onEvent({ type: "exit", code });
        }
      },
    },
  );

  await peer.request("initialize", {
    protocolVersion: 1,
    clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    clientInfo: { name: "open-game-master", version: "1" },
  });
  await peer
    .request("authenticate", { methodId: options.env.XAI_API_KEY ? "xai.api_key" : "cached_token" })
    .catch(() => undefined);
  const created = await peer.request<{ sessionId?: string }>("session/new", {
    cwd: options.cwd,
    mcpServers: options.mcp
      ? [
          {
            type: "http",
            name: "odm",
            url: options.mcp.url,
            headers: [{ name: "Authorization", value: `Bearer ${options.mcp.token}` }],
          },
        ]
      : [],
    _meta: {
      agentProfile: profilePath,
      systemPromptOverride: options.system,
      rules: [
        { action: "deny", tool: "Bash" },
        { action: "deny", tool: "Edit" },
        { action: "deny", tool: "Write" },
        { action: "deny", tool: "Read" },
        { action: "deny", tool: "Grep" },
        { action: "deny", tool: "WebFetch" },
        { action: "deny", tool: "WebSearch" },
        { action: "allow", tool: "MCPTool(odm__*)" },
      ],
    },
  });
  sessionId = created.sessionId ?? "";
  if (!sessionId) {
    peer.kill();
    throw new Error("Grok Build did not start a session.");
  }
  if (options.model) {
    await peer.request("session/set_model", { sessionId, modelId: options.model }).catch(() => undefined);
  }
  options.onEvent({ type: "ready", tools: [] });

  return {
    send(text: string) {
      turnText = "";
      peer
        .request<{ stopReason?: string }>("session/prompt", { sessionId, prompt: [{ type: "text", text }] }, 30 * 60_000)
        .then((result) => {
          if (result.stopReason === "refusal") {
            options.onEvent({ type: "error", kind: "crash", message: "Grok declined this turn." });
            return;
          }
          options.onEvent({ type: "turn_end", text: turnText.trim() });
        })
        .catch((error) => {
          const message = error instanceof Error ? error.message : String(error);
          options.onEvent({
            type: "error",
            kind: /limit|quota|429/i.test(message) ? "limit" : /auth|log ?in/i.test(message) ? "signed-out" : "crash",
            message,
          });
        });
    },
    close() {
      closed = true;
      if (sessionId) {
        peer.notify("session/cancel", { sessionId });
      }
      peer.kill();
    },
  };
}

export const grokAdapter: HarnessAdapter = {
  id: "grok",
  label: "Grok Build",
  binaryNames: ["grok"],
  installHint: "curl -fsSL https://x.ai/cli/install.sh | bash",
  // xAI's npm package: the curl piped to bash is no use in PowerShell. Its
  // postinstall script copies the program into ~/.grok/bin, and npm 12 runs
  // it only when allowed by name: without the flag, 1.0.60 stayed in place
  // under a package that said 1.0.104 (an older npm ignores the flag).
  installHintWindows: "npm install -g --allow-scripts=@xai-official/grok @xai-official/grok",
  signInHint: "grok login",
  lockdown: "contained",
  paints: true,
  edits: true,
  async probe(binary, env) {
    const version = await runProgram(binary, ["--version"], env, 15_000);
    const installed = version.code === 0;
    if (!installed) {
      return { installed: false, auth: { state: "unknown" }, models: [] };
    }
    const listed = await runProgram(binary, ["models"], { ...env, ...GROK_ENV }, 30_000);
    const text = `${listed.stdout}\n${listed.stderr}`;
    const signedOut = /not logged in|log in first|please log in/i.test(text);
    const models = parseGrokModels(listed.stdout);
    return {
      installed,
      version: grokVersion(version.stdout),
      auth: signedOut
        ? { state: "signed-out" }
        : { state: models.length || /logged in/i.test(text) ? "ready" : "unknown", kind: env.XAI_API_KEY ? "api-key" : "subscription" },
      // No list of our own when `grok models` gives none: a name written
      // here would outlive the model it names.
      models,
      lockdownProven: false,
      message: signedOut
        ? "Grok Build is installed but not signed in on this machine."
        : models.length
          ? undefined
          : "Could not read Grok Build's model list (`grok models` gave none). Type the model's name, or leave it blank for Grok's own default.",
    };
  },
  start,
};
