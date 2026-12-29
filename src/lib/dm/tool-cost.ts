import { createHash } from "node:crypto";
import { readBody } from "@/lib/backend-fetch";
import { countingServer, probeCustomContextWindow } from "@/lib/model-client";
import { estimateTokens } from "@/lib/dm/context-budget";
import { TOOL_PROBE_MESSAGES, toolNames, trustedToolCost } from "@/lib/dm/tool-cost-logic";

// Asks a llama-server what a tool list costs (tool-cost-logic.ts): the server
// renders the same small request with and without the tools and counts both.
// Each distinct list is asked once per server and kept; a table has a handful
// (in and out of a fight, per tool profile). A server that cannot be asked,
// answers slowly or answers something that does not hold up is a miss, kept a
// short while so no turn pays for it twice, and the caller keeps the estimate.

export type ToolEndpoint = { baseUrl: string; apiKey: string; model: string };

type Kept = { tokens: number | null; at: number };

const HIT_TTL_MS = 30 * 60_000;
const MISS_TTL_MS = 2 * 60_000;
const PROBE_TIMEOUT_MS = 4_000;
// A render of the full tool set is about 80 KB and its token list about
// 150 KB as JSON: well under this, and anything over it is not an answer.
const MAX_REPLY_BYTES = 4 * 1024 * 1024;
const KEPT_MAX = 64;

declare global {
  var __odmToolCosts: Map<string, Kept> | undefined;
  var __odmToolCostProbes: Map<string, Promise<number | null>> | undefined;
  var __odmToolBaselines: Map<string, Promise<number | null>> | undefined;
}

const kept = () => (globalThis.__odmToolCosts ??= new Map<string, Kept>());
const probes = () => (globalThis.__odmToolCostProbes ??= new Map<string, Promise<number | null>>());
// The count of the probe request with no tools, asked once per server
// however many lists are measured at once; a failed ask is asked again.
const baselines = () => (globalThis.__odmToolBaselines ??= new Map<string, Promise<number | null>>());

function keyOf(serverId: string, tools: readonly unknown[]): string {
  return `${serverId}|${createHash("sha1").update(JSON.stringify(tools)).digest("hex")}`;
}

function fresh(entry: Kept | undefined): entry is Kept {
  return Boolean(entry) && Date.now() - entry!.at < (entry!.tokens === null ? MISS_TTL_MS : HIT_TTL_MS);
}

// What the server counted for these tools, when it has been asked and its
// answer is still kept; null otherwise. Never waits.
export function measuredToolTokens(endpoint: ToolEndpoint, tools: readonly unknown[] | undefined): number | null {
  if (!tools?.length) {
    return null;
  }
  const server = countingServer(endpoint.baseUrl, endpoint.apiKey, endpoint.model);
  const entry = server ? kept().get(keyOf(server.id, tools)) : undefined;
  return fresh(entry) ? entry.tokens : null;
}

async function post(root: string, key: string, path: string, body: unknown): Promise<unknown | null> {
  // Never redirected, and read under a ceiling, as the window's probe is
  // (model-client.ts probeCustomContextWindow): the address is a campaign's.
  const response = await fetch(`${root}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    redirect: "error",
  });
  if (!response.ok) {
    return null;
  }
  const read = await readBody(response, MAX_REPLY_BYTES);
  return read.complete ? JSON.parse(read.text) : null;
}

async function count(root: string, key: string, model: string, messages: unknown, tools: readonly unknown[] | null): Promise<{ tokens: number; rendered: string } | null> {
  const template = (await post(root, key, "/apply-template", { ...(model ? { model } : {}), messages, ...(tools ? { tools } : {}) })) as { prompt?: unknown } | null;
  const rendered = typeof template?.prompt === "string" ? template.prompt : "";
  if (!rendered) {
    return null;
  }
  // The template's own markers count as the single tokens the server reads
  // them as; no start-of-text token, which both renders would carry alike.
  const tokenized = (await post(root, key, "/tokenize", { ...(model ? { model } : {}), content: rendered, add_special: false, parse_special: true })) as { tokens?: unknown } | null;
  return Array.isArray(tokenized?.tokens) ? { tokens: tokenized.tokens.length, rendered } : null;
}

// Asks the server what these tools cost, once: the kept answer after that.
// Null when it cannot be asked or its answer is not trusted.
export async function measureToolTokens(endpoint: ToolEndpoint, tools: readonly unknown[] | undefined): Promise<number | null> {
  if (!tools?.length) {
    return null;
  }
  // A server nobody has asked for its window yet is asked now: that answer
  // is what says it is a llama-server (countingServer).
  if (!countingServer(endpoint.baseUrl, endpoint.apiKey, endpoint.model)) {
    await probeCustomContextWindow(endpoint.baseUrl, endpoint.apiKey, endpoint.model);
  }
  const server = countingServer(endpoint.baseUrl, endpoint.apiKey, endpoint.model);
  if (!server) {
    return null;
  }
  const key = keyOf(server.id, tools);
  const entry = kept().get(key);
  if (fresh(entry)) {
    return entry.tokens;
  }
  const running = probes().get(key);
  if (running) {
    return running;
  }
  const probe = (async () => {
    let tokens: number | null = null;
    try {
      let bare = baselines().get(server.id);
      if (!bare) {
        bare = count(server.root, server.key, endpoint.model, TOOL_PROBE_MESSAGES, null).then(
          (counted) => counted?.tokens ?? null,
          () => null,
        );
        baselines().set(server.id, bare);
      }
      const without = await bare;
      if (without === null) {
        baselines().delete(server.id);
      }
      const withTools = without === null ? null : await count(server.root, server.key, endpoint.model, TOOL_PROBE_MESSAGES, tools);
      tokens =
        withTools && without !== null
          ? trustedToolCost({ estimate: estimateTokens(JSON.stringify(tools)), withTools: withTools.tokens, without, rendered: withTools.rendered, names: toolNames(tools) })
          : null;
    } catch {
      // Not a server that counts, too slow, or a reply that would not parse.
      tokens = null;
    } finally {
      probes().delete(key);
    }
    if (kept().size >= KEPT_MAX) {
      kept().clear();
    }
    kept().set(key, { tokens, at: Date.now() });
    return tokens;
  })();
  probes().set(key, probe);
  return probe;
}

// What the server counts for a whole request (messages and tools as its
// template renders them): two local calls, a render and a count. Null when it
// cannot be asked, answers badly, or cannot render these messages (a
// server that cannot is not asked again for a short while). Asked only
// before a request would be refused or clipped for size, never for every
// call (src/lib/dm/model.ts).
export async function measureRequestTokens(endpoint: ToolEndpoint, messages: readonly unknown[], tools: readonly unknown[] | undefined): Promise<number | null> {
  const server = countingServer(endpoint.baseUrl, endpoint.apiKey, endpoint.model);
  if (!server) {
    return null;
  }
  const missKey = `${server.id}|request`;
  const miss = kept().get(missKey);
  if (miss && Date.now() - miss.at < MISS_TTL_MS) {
    return null;
  }
  try {
    const counted = await count(server.root, server.key, endpoint.model, messages, tools?.length ? tools : null);
    if (counted && counted.tokens > 0) {
      kept().delete(missKey);
      return counted.tokens;
    }
  } catch {
    // Not a server that counts, too slow, or a reply that would not parse.
  }
  kept().set(missKey, { tokens: null, at: Date.now() });
  return null;
}

// For a suite: what was asked and kept is forgotten.
export function forgetToolCosts(): void {
  kept().clear();
  probes().clear();
  baselines().clear();
}
