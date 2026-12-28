// The guided setup's eyes (src/app/setup): which AI services a fresh server
// looks for on its own machine, and how their answers are read. Pure, so
// scripts/test-setup-wizard.mjs can drive every rule without a network. The
// fetching lives in discovery.ts.
import { isPrivateBackendHost } from "../backend-host.ts";

// The kinds of local text server the wizard can name. A server it cannot
// tell apart still works; it is listed as "openai-compatible".
export type TextServerKind =
  | "llama.cpp"
  | "ollama"
  | "lm-studio"
  | "vllm"
  | "koboldcpp"
  | "tabbyapi"
  | "jan"
  | "openai-compatible";

export const TEXT_SERVER_LABEL: Record<TextServerKind, string> = {
  "llama.cpp": "llama.cpp",
  ollama: "Ollama",
  "lm-studio": "LM Studio",
  vllm: "vLLM",
  koboldcpp: "KoboldCpp",
  tabbyapi: "TabbyAPI",
  jan: "Jan",
  "openai-compatible": "OpenAI-compatible server",
};

// Each program's own default port, ODM's documented llama-server first. The
// guess names the program when its answer does not.
export const TEXT_PORTS: ReadonlyArray<{ port: number; guess: TextServerKind }> = [
  { port: 8001, guess: "llama.cpp" },
  { port: 8080, guess: "llama.cpp" },
  { port: 11434, guess: "ollama" },
  { port: 1234, guess: "lm-studio" },
  { port: 8000, guess: "vllm" },
  { port: 5001, guess: "koboldcpp" },
  { port: 5000, guess: "tabbyapi" },
  { port: 1337, guess: "jan" },
];

export const COMFYUI_PORT = 8188;
export const KOKORO_PORT = 8880;
export const WHISPER_PORT = 8870;

// Where to look. Inside a container 127.0.0.1 is the container itself, so
// the host is asked for by its Docker name first; host networking makes
// 127.0.0.1 the host again, which is why it stays on the list.
export function scanHosts(inContainer: boolean): string[] {
  return inContainer ? ["host.docker.internal", "127.0.0.1"] : ["127.0.0.1"];
}

// The text-server ports worth asking, without this server's own port: a
// server listening on 8000 or 8080 would otherwise find itself.
export function textPorts(ownPort: string | number | undefined): Array<{ port: number; guess: TextServerKind }> {
  const own = Number(ownPort);
  return TEXT_PORTS.filter((entry) => entry.port !== own);
}

// A base URL the way the app stores one: scheme, host, port and /v1. People
// paste a bare host, a /v1 base or the whole /chat/completions endpoint, and
// all three mean the same server.
export function normalizeBaseUrl(input: string): string {
  let text = input.trim();
  if (!text) {
    return "";
  }
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    text = `http://${text}`;
  }
  text = text.replace(/\/+$/, "").replace(/\/chat\/completions$/i, "").replace(/\/models$/i, "").replace(/\/+$/, "");
  return /\/v\d+$/.test(text) ? text : `${text}/v1`;
}

export function modelsUrl(baseUrl: string): string {
  const base = normalizeBaseUrl(baseUrl);
  return base ? `${base}/models` : "";
}

export type ListedModel = {
  id: string;
  label: string;
  // The model's window where the server says it; OpenRouter does.
  context?: number;
};

type RawModel = {
  id?: unknown;
  name?: unknown;
  owned_by?: unknown;
  context_length?: unknown;
  supported_parameters?: unknown;
};

function rawModels(json: unknown): RawModel[] {
  if (!json || typeof json !== "object") {
    return [];
  }
  const record = json as { data?: unknown; models?: unknown };
  const list = Array.isArray(record.data) ? record.data : Array.isArray(record.models) ? record.models : [];
  return list.filter((entry): entry is RawModel => Boolean(entry) && typeof entry === "object");
}

// Models that cannot narrate: embeddings, speech, pictures, moderation,
// rerankers, and OpenAI's audio and realtime variants. A DM needs a chat
// model with tool calls, and a list full of these hides the one that works.
const NOT_A_STORYTELLER =
  /(embed|embedding|bge-|\be5-|minilm|rerank|whisper|transcribe|\btts\b|tts-|kokoro|dall-e|gpt-image|image-|sora|moderation|realtime|audio|search-preview|computer-use|davinci|babbage|\bclip\b|vision-encoder)/i;

export function isStorytellerModel(id: string): boolean {
  return !NOT_A_STORYTELLER.test(id);
}

// The chat models a server lists, in its own order. OpenRouter says which
// models take tools; those that do not are dropped, since the DM runs on
// tool calls and a model without them narrates past its dice.
export function readModelList(json: unknown): ListedModel[] {
  const seen = new Set<string>();
  const out: ListedModel[] = [];
  for (const entry of rawModels(json)) {
    const id = typeof entry.id === "string" ? entry.id.trim() : typeof entry.name === "string" ? entry.name.trim() : "";
    if (!id || seen.has(id) || !isStorytellerModel(id)) {
      continue;
    }
    if (Array.isArray(entry.supported_parameters) && !entry.supported_parameters.includes("tools")) {
      continue;
    }
    seen.add(id);
    const label = typeof entry.name === "string" && entry.name.trim() && entry.name.trim() !== id ? entry.name.trim() : id;
    const context = typeof entry.context_length === "number" && entry.context_length > 0 ? entry.context_length : undefined;
    out.push({ id, label, ...(context ? { context } : {}) });
  }
  return out;
}

// Which program answered, from the owner it gives its models, falling back
// to the program that usually sits on that port.
export function identifyTextServer(json: unknown, guess: TextServerKind): TextServerKind {
  const owners = rawModels(json)
    .map((entry) => (typeof entry.owned_by === "string" ? entry.owned_by.toLowerCase() : ""))
    .filter(Boolean);
  const owner = owners[0] ?? "";
  if (owner.includes("llamacpp") || owner.includes("llama.cpp") || owner.includes("llama-server")) return "llama.cpp";
  if (owner === "library" || owner.includes("ollama")) return "ollama";
  if (owner.includes("vllm")) return "vllm";
  if (owner.includes("koboldcpp")) return "koboldcpp";
  if (owner.includes("tabby")) return "tabbyapi";
  if (owner === "organization_owner" || owner.includes("lmstudio") || owner.includes("lm-studio")) return "lm-studio";
  return guess;
}

// What the wizard makes of one GET to a /models endpoint.
export type ProbeVerdict = "found" | "needs-key" | "absent";

export function readModelsAnswer(status: number): ProbeVerdict {
  if (status >= 200 && status < 300) return "found";
  // 401 is a key-gated OpenAI-style server (llama-server --api-key,
  // TabbyAPI). A 403 is not: macOS's AirPlay answers 403 on port 5000.
  if (status === 401) return "needs-key";
  return "absent";
}

// The hosted providers the wizard knows by name, each reached on the
// OpenAI-compatible API it publishes. Their base URL is fixed, so all that is
// asked is the key. "other" is any provider not on the list, at an address
// the person types; it stays last. Every base ends in a version segment, as
// normalizeBaseUrl keeps one (Gemini's /v1beta/openai would gain a /v1, so it
// is reached as "other" through a gateway such as OpenRouter instead).
export type KeyProviderId = "openai" | "openrouter" | "trustedrouter" | "martllm" | "groq" | "deepseek" | "mistral" | "xai" | "together" | "other";

export type KeyProvider = {
  id: KeyProviderId;
  label: string;
  baseUrl: string;
  keyUrl: string;
  keyPlaceholder: string;
  // How this provider's keys begin, where they say whose they are: a pasted
  // key that matches another provider's switches to it (keySwitch). A
  // provider whose keys look like others' ("sk-" at DeepSeek) has none, and
  // its pick is never overruled.
  keyPattern?: RegExp;
  // One key also covers pictures, narration and dictation.
  coversMedia: boolean;
};

export const KEY_PROVIDERS: readonly KeyProvider[] = [
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    keyUrl: "https://platform.openai.com/api-keys",
    keyPlaceholder: "sk-...",
    keyPattern: /^sk-(?!or-|tr-)(proj-|svcacct-|admin-)?[A-Za-z0-9_-]{16,}/,
    coversMedia: true,
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    keyUrl: "https://openrouter.ai/keys",
    keyPlaceholder: "sk-or-...",
    keyPattern: /^sk-or-/i,
    coversMedia: false,
  },
  {
    id: "trustedrouter",
    label: "TrustedRouter",
    baseUrl: "https://api.trustedrouter.com/v1",
    keyUrl: "https://trustedrouter.com/console/api-keys",
    keyPlaceholder: "sk-tr-...",
    keyPattern: /^sk-tr-/i,
    coversMedia: false,
  },
  {
    id: "martllm",
    label: "MartLLM",
    baseUrl: "https://api.martllm.com/v1",
    keyUrl: "https://martllm.com/dashboard/keys",
    keyPlaceholder: "mart_...",
    // "mart_" today; keys made before 2026-12-17 begin "ull_" and still work.
    keyPattern: /^(mart|ull)_/,
    coversMedia: false,
  },
  {
    id: "groq",
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    keyUrl: "https://console.groq.com/keys",
    keyPlaceholder: "gsk_...",
    keyPattern: /^gsk_[A-Za-z0-9]{16,}/,
    coversMedia: false,
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    keyUrl: "https://platform.deepseek.com/api_keys",
    keyPlaceholder: "sk-...",
    coversMedia: false,
  },
  {
    id: "mistral",
    label: "Mistral",
    baseUrl: "https://api.mistral.ai/v1",
    keyUrl: "https://console.mistral.ai/api-keys",
    keyPlaceholder: "Your provider's API key",
    coversMedia: false,
  },
  {
    id: "xai",
    label: "xAI",
    baseUrl: "https://api.x.ai/v1",
    keyUrl: "https://console.x.ai",
    keyPlaceholder: "xai-...",
    keyPattern: /^xai-[A-Za-z0-9]{16,}/,
    coversMedia: false,
  },
  {
    id: "together",
    label: "Together AI",
    baseUrl: "https://api.together.xyz/v1",
    keyUrl: "https://api.together.ai/settings/api-keys",
    keyPlaceholder: "Your provider's API key",
    coversMedia: false,
  },
  {
    id: "other",
    label: "Another provider",
    baseUrl: "",
    keyUrl: "",
    keyPlaceholder: "Your provider's API key",
    coversMedia: false,
  },
];

export const KEY_PROVIDER_IDS = KEY_PROVIDERS.map((provider) => provider.id) as [KeyProviderId, ...KeyProviderId[]];

function hostnameOf(url: string): string {
  try {
    return new URL(normalizeBaseUrl(url)).hostname.toLowerCase();
  } catch {
    return "";
  }
}

// The domain a provider's addresses live under: its API host without the
// "api." in front, so a saved https://api.openai.com/v1 and a regional
// us.api.openai.com both read as OpenAI.
function providerDomain(provider: KeyProvider): string {
  return hostnameOf(provider.baseUrl).replace(/^api\./, "");
}

// Which of the wizard's answers a saved storyteller address is: a server on
// this machine or network ("local"), or a hosted provider reached on a key.
export function storySourceForUrl(url: string): "local" | KeyProviderId {
  const host = hostnameOf(url);
  if (!host || isPrivateBackendHost(normalizeBaseUrl(url))) return "local";
  const known = KEY_PROVIDERS.find((provider) => {
    const domain = provider.baseUrl ? providerDomain(provider) : "";
    return domain && (host === domain || host.endsWith(`.${domain}`));
  });
  return known?.id ?? "other";
}

export function keyProvider(id: KeyProviderId): KeyProvider {
  return KEY_PROVIDERS.find((provider) => provider.id === id) ?? KEY_PROVIDERS[KEY_PROVIDERS.length - 1];
}

// A pasted key often says whose it is: OpenRouter's start "sk-or-",
// TrustedRouter's "sk-tr-", MartLLM's "mart_", Groq's "gsk_", xAI's "xai-",
// most of OpenAI's "sk-". Anything else is left to the person.
export function providerForKey(key: string): KeyProviderId | null {
  const text = key.trim();
  return KEY_PROVIDERS.find((provider) => provider.keyPattern?.test(text))?.id ?? null;
}

// The provider a pasted key moves the form to, or null to stay. Only a pick
// whose keys can be told apart is overruled: an "sk-" key under DeepSeek or
// Another provider is theirs to know, not OpenAI's.
export function keySwitch(current: KeyProviderId, key: string): KeyProviderId | null {
  if (!keyProvider(current).keyPattern) return null;
  const guess = providerForKey(key);
  return guess && guess !== current ? guess : null;
}

// The model to preselect before the catalog has had its say: the first chat
// model listed, in the server's own order. No model is named in code; the
// setup route ranks the list with the catalog (src/lib/model-registry).
export function recommendedModel(models: readonly ListedModel[]): string {
  return models[0]?.id ?? "";
}

// A loader node's file list, from GET /object_info/<node>. ComfyUI declares
// a file input as [names, options], and its newer nodes as
// ["COMBO", { options: names }].
export function readComfyFiles(json: unknown, node: string, input: string): string[] {
  const field = (json as Record<string, { input?: { required?: Record<string, unknown> } }> | null)?.[node]?.input
    ?.required?.[input];
  const list = !Array.isArray(field)
    ? null
    : Array.isArray(field[0])
      ? field[0]
      : field[0] === "COMBO"
        ? (field[1] as { options?: unknown } | undefined)?.options
        : null;
  return Array.isArray(list) ? list.filter((name): name is string => typeof name === "string" && name.trim() !== "") : [];
}

// ComfyUI's checkpoint list, from GET /object_info/CheckpointLoaderSimple.
export function readComfyCheckpoints(json: unknown): string[] {
  return readComfyFiles(json, "CheckpointLoaderSimple", "ckpt_name");
}

// Kokoro-FastAPI's voice list, from GET /v1/audio/voices.
export function readKokoroVoices(json: unknown): string[] {
  const voices = (json as { voices?: unknown } | null)?.voices;
  return Array.isArray(voices) ? voices.filter((voice): voice is string => typeof voice === "string") : [];
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return "";
  }
}

// The key a model listing is asked with. A typed key always; otherwise the
// saved one, but only for the host it was saved for, so running the wizard
// again lists the models without pasting the key, and a saved key can never
// be sent to an address somebody typed.
export function keyForListing(input: { typed: string; savedKey: string; savedBaseUrl: string; baseUrl: string }): string {
  if (input.typed.trim()) {
    return input.typed.trim();
  }
  const saved = input.savedKey.trim();
  const host = hostOf(normalizeBaseUrl(input.baseUrl));
  return saved && host && host === hostOf(normalizeBaseUrl(input.savedBaseUrl)) ? saved : "";
}

// Whether two addresses name the same server, "localhost" and 127.0.0.1
// alike: the scan asks 127.0.0.1, an env var may say localhost.
export function sameServer(a: string, b: string): boolean {
  const named = (url: string) => hostOf(normalizeBaseUrl(url)).replace(/^localhost(?=:|$)/, "127.0.0.1");
  const first = named(a);
  return Boolean(first) && first === named(b);
}

export function originOf(host: string, port: number): string {
  return `http://${host}:${port}`;
}
