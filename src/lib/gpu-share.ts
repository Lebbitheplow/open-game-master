import { MAX_UPKEEP_WAIT_MS, hostOfUrl, quietCheck, sameMachine } from "@/lib/gpu-share-logic";
import { safeNetworkInterfaces } from "@/lib/network-interfaces";
import { serverEnv } from "@/lib/server-env";

// Who is using the machine the storyteller and ComfyUI share (issue 1403,
// src/lib/gpu-share-logic.ts): the storyteller's calls in flight, by the
// host they went to, and the pictures being painted, by ComfyUI's host. Every
// model call passes through src/lib/dm/model.ts and every ComfyUI picture
// through src/lib/comfyui.ts, and each tells this file; neither asks the
// other's server whether it is busy, which only KoboldCpp could answer.
// Kept on globalThis so dev-mode reloads cannot fork it (as the media queue).

type Call = { host: string; turn: boolean };

type State = {
  calls: Set<Call>;
  // When each storyteller host's last call ended.
  ended: Map<string, number>;
  // Pictures being painted, by ComfyUI's host.
  painting: Map<string, number>;
  own?: { at: number; addresses: string[] };
};

declare global {
  var __odmGpuShare: State | undefined;
}

function state(): State {
  return (globalThis.__odmGpuShare ??= { calls: new Set(), ended: new Map(), painting: new Map() });
}

const OWN_TTL_MS = 60_000;

// This server's own addresses, so a storyteller named by the machine's LAN
// address and a ComfyUI named "localhost" are known for one machine.
function ownAddresses(): string[] {
  const kept = state().own;
  if (kept && Date.now() - kept.at < OWN_TTL_MS) return kept.addresses;
  const addresses = Object.values(safeNetworkInterfaces())
    .flatMap((list) => list ?? [])
    .map((entry) => entry.address.toLowerCase().replace(/%.*$/, ""));
  state().own = { at: Date.now(), addresses };
  return addresses;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// The host a storyteller route's calls go to: a server at an address, or
// the "local" provider's Ollama where model-client dials it. An agent
// program has none, and is never on ComfyUI's card.
export function storytellerHost(route: { provider: string; baseUrl: string }): string {
  if (route.provider === "custom") return hostOfUrl(route.baseUrl);
  if (route.provider === "local") return hostOfUrl(serverEnv("OLLAMA_BASE_URL", "http://127.0.0.1:11434"));
  return "";
}

export function onOneMachine(storyteller: string, comfyUrl: string): boolean {
  return sameMachine(storyteller, hostOfUrl(comfyUrl), ownAddresses());
}

// A storyteller call, counted while it runs. `turn`: a table is waiting on
// it (or it is the next turn's first call, sent ahead), so a picture on a
// card too small for both stops for it; upkeep only keeps a picture from
// starting.
export async function duringStorytellerCall<T>(host: string, turn: boolean, run: () => Promise<T>): Promise<T> {
  if (!host) return run();
  const call: Call = { host, turn };
  state().calls.add(call);
  try {
    return await run();
  } finally {
    state().calls.delete(call);
    state().ended.set(host, Date.now());
  }
}

export type StorytellerBeside = {
  // A storyteller has been called on ComfyUI's machine since the server
  // started.
  known: boolean;
  // One of its calls is in flight.
  busy: boolean;
  // One a table waits on is.
  turn: boolean;
  // How long since its last call ended.
  quietMs: number;
};

export function storytellerBeside(comfyUrl: string): StorytellerBeside {
  const comfy = hostOfUrl(comfyUrl);
  const own = ownAddresses();
  let busy = false;
  let turn = false;
  for (const call of state().calls) {
    if (sameMachine(call.host, comfy, own)) {
      busy = true;
      turn = turn || call.turn;
    }
  }
  let last = 0;
  for (const [host, at] of state().ended) {
    if (sameMachine(host, comfy, own)) last = Math.max(last, at);
  }
  return { known: busy || last > 0, busy, turn, quietMs: last ? Date.now() - last : Number.POSITIVE_INFINITY };
}

// A picture's wait for the storyteller on ComfyUI's machine to fall quiet.
// Resolves with how long it waited; at once where no storyteller is beside
// it.
export async function waitForStorytellerQuiet(
  comfyUrl: string,
  limits: { quietMs?: number; maxWaitMs?: number; pollMs?: number } = {},
): Promise<number> {
  const started = Date.now();
  for (;;) {
    const beside = storytellerBeside(comfyUrl);
    if (!beside.known) break;
    const check = quietCheck({ busy: beside.busy, quietMs: beside.quietMs, waitedMs: Date.now() - started }, limits);
    if (!check.wait) break;
    await sleep(check.ms);
  }
  return Date.now() - started;
}

// A picture, counted while ComfyUI paints it.
export async function whilePainting<T>(comfyUrl: string, run: () => Promise<T>): Promise<T> {
  const host = hostOfUrl(comfyUrl);
  if (!host) return run();
  const painting = state().painting;
  painting.set(host, (painting.get(host) ?? 0) + 1);
  try {
    return await run();
  } finally {
    const left = (painting.get(host) ?? 1) - 1;
    if (left > 0) painting.set(host, left);
    else painting.delete(host);
  }
}

export function pictureBeside(storyteller: string): boolean {
  if (!storyteller) return false;
  const own = ownAddresses();
  for (const host of state().painting.keys()) {
    if (sameMachine(storyteller, host, own)) return true;
  }
  return false;
}

// Upkeep's wait for a picture being painted on the storyteller's machine,
// bounded as its wait for a turn is. Resolves with how long it waited.
export async function waitForPictures(
  storyteller: string,
  limits: { maxWaitMs?: number; pollMs?: number } = {},
): Promise<number> {
  const started = Date.now();
  const maxWait = limits.maxWaitMs ?? MAX_UPKEEP_WAIT_MS;
  while (pictureBeside(storyteller) && Date.now() - started < maxWait) {
    await sleep(limits.pollMs ?? 250);
  }
  return Date.now() - started;
}
