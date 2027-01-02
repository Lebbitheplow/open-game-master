import { getAppSetting, getGlobalConfig, setAppSetting } from "@/lib/db/app-settings";
import {
  BackendRefusal,
  describeTransportFailure,
  fetchBackend,
  forEachStreamLine,
  MAX_BACKEND_BODY_BYTES,
  MAX_BACKEND_ERROR_BYTES,
  readBody,
} from "@/lib/backend-fetch";
import {
  describeEndpoint,
  endpointKind,
  profileById,
  resolveSampling,
  NO_JINJA_MESSAGE,
  toolRouteFromError,
  toolsNeedJinjaFlag,
  toolsUnsupportedByServer,
  unsupportedParamFromError,
  type OpenAiToolRoute,
} from "@/lib/dm/sampling-logic";
import {
  customChatEndpoint,
  customResponsesEndpoint,
  readResponsesReply,
  responsesPayload,
} from "@/lib/openai-responses";
import {
  buildPropsUrl,
  contextCacheKey,
  knownContextWindow,
  normalizeBaseUrl,
  OPENAI_CONTEXT_TOKENS,
  paramsFromModelName,
  probeMissUnreachable,
  readContextWindow,
  readRememberedWindows,
  readReasoningKnob,
  CALL_OPENING_TAG,
  THINKING_HEAD_MARK,
  singleToken,
  thinkingLeadsPrompt,
  readModelParams,
  rememberWindow,
  type RememberedWindow,
} from "@/lib/dm/context-probe-logic";
import { serverEnv } from "@/lib/server-env";
import { isPrivateBackendHost } from "@/lib/backend-host";
import { chatTimings, chatUsage, ollamaUsage, type TokenUsage } from "@/lib/usage/parse";
import { ATTRIBUTION_PARAMS, attributionFields } from "@/lib/usage/attribution-logic";
import { currentUsageScope } from "@/lib/usage/scope";
import { apiSpeedEligibility } from "@/lib/speed-tier";
import { noteSpeed } from "@/lib/speed-status";
import { DEFAULT_LOCAL_CONTEXT_TOKENS, knownLocalContextWindow, knownLocalModelParams } from "@/lib/text-models";
import { DECIDE_NOW_MESSAGE, DECIDE_NOW_NOTE, SMALL_MODEL_PARAMS, thinkingBudgetChars, thinkingBudgetTokens } from "@/lib/dm/model-tuning-logic";
import { catalogContextWindow, hostedCatalogModel, hostedContextWindow } from "@/lib/model-registry/catalog";
import { ollamaModelInfo, soleListedModel, soleModelListing } from "@/lib/model-registry/discovery";
import { harnessConfig, harnessContextTokens } from "@/lib/harness/status";
import { DEFAULT_WINDOW } from "@/lib/story-window";
import { translate } from "@/lib/messages-logic";

// English-bound: the eligibility check asks yes/no; its reason is the admin
// panel's to word (SpeedField, which asks the same question with its own
// translator).
const enT = (key: string, vars?: Record<string, string | number>) => translate("en", key, vars);
import { currentJobSignal, jobStopReason, noteJobProgress, withJobStage } from "@/lib/dm/job-control";
import { MODEL_STAGE_GRACE_MS } from "@/lib/dm/job-stage-logic";
import { rolesMustAlternate, withAlternatingRoles, withReadableCalls } from "@/lib/chat-roles-logic";
import {
  createStreamRepetitionGuard,
  cutRepetition,
  firstCopyOf,
  streamRepetitionResponse,
} from "@/lib/stream-repetition";

// Shared chat-completion client for both providers:
// - custom: any OpenAI-compatible /chat/completions (llama.cpp, LM Studio,
//   vLLM, OpenRouter, remote Ollama), streaming SSE
// - local: Ollama /api/chat, streaming NDJSON
// Used by the solo narrator (/api/story) and the campaign DM loop.

// How long a reply may run, in tokens, where the server's variables do not
// say: on an OpenAI-style backend and on Ollama, and the most either
// variable may ask for.
const OUTPUT_TOKENS = { custom: 16_384, local: 4_096, most: 65_536 } as const;
// How long a call may take: each backend's limit where nothing sets one, and
// the bounds any setting is held to.
const TEXT_TIMEOUT_MS = { custom: 3 * 60_000, local: 6 * 60_000, least: 30_000, most: 30 * 60_000 } as const;

// The whole number a server variable holds, or null when it holds none.
function variableNumber(name: string): number | null {
  const number = Number.parseInt(serverEnv(name), 10);
  return Number.isFinite(number) ? number : null;
}

const within = (value: number, least: number, most: number) => Math.max(least, Math.min(value, most));
const SMALL_MODEL_LOCAL_CONTEXT_TOKENS = 32_768;

export type TextContentPart = {
  type: "text";
  text: string;
};

export type ImageContentPart = {
  type: "image_url";
  image_url: {
    url: string;
  };
};

export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | Array<TextContentPart | ImageContentPart>;
  tool_calls?: unknown;
  tool_call_id?: string;
  // A provider's own continuation items that rode with this assistant turn
  // (the Responses API's encrypted reasoning, src/lib/openai-responses.ts):
  // replayed to that transport on the next step of the same DM turn, never
  // shown, never sent to any other backend.
  provider_items?: unknown[];
};

export type StreamDeltaHandler = (text: string) => void;

export type StreamedToolCall = {
  id?: string;
  type?: "function";
  function: { name: string; arguments: string };
};

export type UpstreamChatMessage = {
  content?: unknown;
  tool_calls?: unknown;
  // See ChatMessage.provider_items.
  provider_items?: unknown[];
};

export type UpstreamResult = {
  message?: UpstreamChatMessage;
  error?: Response;
  // The backend's finish_reason for the first choice, when it sent one:
  // "stop", "tool_calls", or "length" for a reply cut at the output cap.
  // Read by the DM turn loop to tell a model that ran out of room from one
  // that chose to say nothing (issue #120). "repetition" is this client's
  // own: a narration-only reply that began looping, cut after its first copy
  // (src/lib/stream-repetition.ts).
  finishReason?: string;
  // The reply is the second ask: the first thought past its budget, was cut
  // and asked again without thinking, DECIDE_NOW_NOTE last. A turn keeps
  // the note in its conversation, where the server read it.
  decidedNow?: true;
  // What the backend said the call cost, for the usage ledger
  // (src/lib/usage/ledger.ts); absent when it said nothing.
  usage?: UpstreamUsage;
  // The backend has no function calling and this reply came from the same
  // call sent again without tools (sampling-logic.ts toolsUnsupportedByServer).
  toolsDropped?: true;
  // With a 413 the backend itself answered (contextOverflowWindow): the
  // window its refusal named, and its own count of the request when it gave
  // one (llama-server's n_prompt_tokens). Null for what it did not say.
  overflow?: { window: number | null; promptTokens: number | null };
};

export type UpstreamUsage = TokenUsage & {
  model: string;
  backend: "local" | "custom" | "openai" | "openrouter" | "harness";
  // Sent with a key.
  keyed: boolean;
  // Sent with a key to a public host: the host pays per call
  // (src/lib/shared-host.ts isPrivateBackendHost says which hosts are local).
  paid: boolean;
};

export type ChatRequestOptions = {
  tools?: readonly unknown[];
  toolChoice?: "auto" | "none";
  temperature?: number;
  onDelta?: StreamDeltaHandler;
  timeoutMs?: number;
  // Ask the backend for reasoning/thinking mode on this call. Qwen-family
  // models are unreliable tool callers without it under long prompts
  // (measured ~1/5 request_roll without vs ~4/5 with on qwen3.6-35b);
  // llama.cpp and vLLM honor chat_template_kwargs, and OpenRouter ignores
  // the unknown field. OpenAI answers 400 for it, so describeEndpoint keeps
  // it off that backend entirely. Reasoning deltas never reach onDelta: the
  // stream parser forwards only delta.content, and reads the reasoning only
  // to stop a loop in it. `false` is sent too, not left to the server:
  // Qwen's and Gemma's chat templates reason by default, so a call that
  // wants none (the final narration) would think anyway. Left unset, it is
  // off as well, as on Ollama: a stock llama-server running Qwen3.5 9B spent
  // the whole 4,096-token reply of the campaign's setup call thinking and
  // wrote no JSON.
  thinking?: boolean;
  // As little thinking as the model allows. A model whose template reads
  // reasoning_effort and has no thinking switch (gpt-oss) is sent "low":
  // `thinking: false` alone reaches it as enable_thinking, which it ignores,
  // and the claims reader on gpt-oss-20b wrote up to 4,011 tokens (52
  // seconds) to answer a short form while the table waited (2026-10-23).
  // The effort is written into the prompt's first tokens, so every call
  // sends the same value (src/lib/dm/model.ts): a turn whose calls differed
  // would make the server read the whole prompt again.
  reasoningEffort?: "low";
  // The most reasoning this call may stream, in characters, before it is cut
  // and the same call asked again without thinking, told to decide. Unset,
  // the cap every call has (model-tuning-logic.ts THINKING_BUDGET_TOKENS).
  // Ollama has no budget of its own, and Qwen3.5 9B there thought 18,700
  // characters to the reply cap and wrote nothing.
  reasoningBudgetChars?: number;
  // The most tokens this call may think, below what the admin's budget allows:
  // held by the server where it takes a budget, by this app's own cut on any
  // other local backend.
  thinkingTokens?: number;
  // `thinking` only where the server holds the thought to that length and
  // goes on to the answer in the same call; anywhere else without, since a
  // thought cut from here is a call asked twice.
  thinkingWhereHeld?: true;
  // The second ask of a call whose thought was cut: it is not cut again.
  decidesNow?: true;
  // The most this call's reply may run to: what the window leaves after the
  // prompt (src/lib/dm/request-fit.ts), or what the task needs. The backend's
  // own cap still applies when it is smaller. Unset keeps that cap alone.
  maxOutputTokens?: number;
  // The shape the reply must have, as a JSON Schema, for a call answered in
  // JSON with no tools (the arc's planners, src/lib/dm/arc-schemas.ts). A
  // planner's reply that was almost JSON made an act with no ending (full
  // campaign run, 2026-12-26); a backend that takes a schema cannot write
  // one. Sent the way each backend takes it: response_format on Chat
  // Completions (llama.cpp turns it into a grammar), text.format on the
  // Responses route, format on Ollama; an agent program gets none. A backend
  // that refuses the field is asked again without it, and never sent it
  // again while the server runs. `name`: letters, digits and underscores.
  jsonSchema?: { name: string; schema: Record<string, unknown> };
  // What the call is for and where it sits, for the usage record
  // (src/lib/usage/model-calls.ts): "turn", "claims", "compaction"... Never
  // sent to the backend.
  meta?: { task?: string; turnId?: string; callIndex?: number };
  // Body fields a previous attempt was rejected for, omitted on the retry.
  // Set only by requestCustomMessage's own unsupported-parameter path; no
  // caller outside this module should populate it.
  dropParams?: readonly string[];
  // The tool routes this call has already been refused on, so two refusals
  // that each name the other route cannot send it back and forth. Set only
  // by requestCustomMessage's own route switch, like dropParams.
  refusedRoutes?: readonly OpenAiToolRoute[];
  // Set on the one retry of a reply the backend's own parser threw away
  // (UNPARSED_REPLY), so a second refusal is the answer. Set only by
  // requestCustomMessage, like dropParams.
  unparsedRetried?: boolean;
  // How many times this call's reasoning has looped (ReasoningLoopError),
  // so the second ask goes without thinking and a third loop halts. Set
  // only by this module's own retry, like dropParams.
  reasoningLoops?: number;
  // Which of the server's two models this call is for: the admin's Fast
  // setting is per role (issue 255). Unset reads as the story model.
  role?: "story" | "utility";
  // The llama-server slot the call is pinned to (id_slot). Set only for a
  // narrator that answered as a llama-server keeping prompt snapshots
  // (src/lib/dm/prompt-snapshot.ts); no other backend is sent the field.
  slot?: number;
  // Told how much of the prompt the server kept, as soon as it says so and
  // before it has read the rest (llama-server's return_progress). Asked only
  // of a streamed call pinned to a slot; a server that knows no such field
  // never calls it.
  onPromptKept?: (tokens: number) => void;
  // Told the name of each tool call as the model begins its arguments, so work
  // the call will need can start while they are still being written. Only from
  // a stream that sends a call in pieces (Chat Completions); a caller must not
  // count on being told, and a call asked again may be told of twice.
  onToolCall?: (name: string) => void;
  // Only read by the "harness" provider (src/lib/harness/bridge.ts). An agent
  // program reads its tool list once, when it starts, so the DM loop hands
  // over every tool the turn could offer; the bridge still refuses a call
  // that is not offered at that moment.
  harness?: {
    campaignId?: string;
    catalogue?: readonly unknown[];
    turn?: boolean;
    // The turn's own conversation, when the call sends it with messages of
    // its own after it (a tools-closed prompt).
    // The bridge finds and releases the program by this array, and reads
    // what follows it as this call's alone: keyed on the per-call copy, each
    // call after the first started another program (issue 1308).
    conversation?: readonly ChatMessage[];
  };
};

// The reply cap a request to this hosted model goes out with: the
// configured cap, or the model's own when the catalog says it writes less
// (issue #383). A strict API refuses a max_tokens above the model's limit.
// A server on this machine or the LAN caps its own replies to its window.
export function maxOutputTokensFor(baseUrl: string, model: string): number {
  const configured = configuredMaxOutputTokens();
  const own = hostedCatalogModel(baseUrl, model)?.outputTokens ?? 0;
  return own > 0 && own < configured ? own : configured;
}

// The cap a call goes out with: the backend's, or the call's own when that
// is smaller (what the window leaves, or what the task needs).
function callOutputCap(backendCap: number, options: ChatRequestOptions): number {
  const asked = options.maxOutputTokens;
  return typeof asked === "number" && Number.isFinite(asked) && asked > 0 ? Math.max(16, Math.min(backendCap, Math.floor(asked))) : backendCap;
}

export function configuredMaxOutputTokens() {
  const asked = variableNumber("OPENROUTER_MAX_TOKENS");
  return asked === null ? OUTPUT_TOKENS.custom : within(asked, 512, OUTPUT_TOKENS.most);
}

export function localMaxOutputTokens() {
  const asked = variableNumber("LOCAL_TEXT_MAX_TOKENS");
  return asked === null ? OUTPUT_TOKENS.local : within(asked, 256, OUTPUT_TOKENS.most);
}

// The window Ollama is asked for (num_ctx): the model's own, capped at the
// 64K the docs run llama-server with (story-window.ts DEFAULT_WINDOW), which
// plays the full tool set. Ollama reserves the cache for the whole window
// when it loads the model, used or not: gpt-oss-20b's native 128K is about
// 3 GB of cache on top of the model, more than a 16 GB card has to spare.
// The model's own window comes from the documented table, then what Ollama
// said of the model, then the catalog's row for the same weights, then the
// 128K most current models share. A small model (model-tuning-logic.ts
// SMALL_MODEL_PARAMS) plays on the short rules, whose prompts stay near 20K,
// so it asks for 32K: Qwen3.5 9B's native 262K is a cache of about 8.6 GB,
// which pushed most of the model off a 4 GB card. LOCAL_TEXT_CONTEXT, when
// set, decides instead, up to the model's own window.
export function localContextTokens(model: string) {
  const native = knownLocalContextWindow(model) ?? catalogContextWindow(model) ?? DEFAULT_LOCAL_CONTEXT_TOKENS;
  const asked = variableNumber("LOCAL_TEXT_CONTEXT");
  if (asked === null) {
    const params = knownLocalModelParams(model) ?? paramsFromModelName(model);
    if (params && params < SMALL_MODEL_PARAMS) {
      return Math.min(native, SMALL_MODEL_LOCAL_CONTEXT_TOKENS);
    }
    return Math.min(native, DEFAULT_WINDOW);
  }
  return within(asked, 2_048, native);
}

// Conservative stand-in for an OpenAI-compatible endpoint whose window we
// cannot know. llama.cpp, LM Studio, vLLM and OpenRouter all report it
// differently or not at all, and overshooting means the server silently
// truncates the prompt, which is far worse than packing less. Operators who
// know their endpoint can raise it with OPENAI_COMPAT_CONTEXT.
export const DEFAULT_CUSTOM_CONTEXT_TOKENS = 16_384;

// The context window the DM prompt is being built against, resolved the same
// way requestDmMessage routes the call (src/lib/dm/model.ts). Local models
// have a known native window; custom endpoints do not, so they fall back to
// the documented default unless the operator says otherwise.
export function storyContextTokens(settings: {
  textProvider: string;
  localTextModel: string;
  customBaseUrl?: string;
  customModel?: string;
}): number {
  if (settings.textProvider === "local") {
    return localContextTokens(settings.localTextModel);
  }
  // An agent program's model has a large window, but the table packs against
  // 128K for the same reason OpenAI does (src/lib/harness/status.ts).
  if (settings.textProvider === "harness") {
    return harnessContextTokens();
  }
  // An explicit setting always wins: the operator knows their deployment
  // better than a probe does.
  const raw = Number.parseInt(serverEnv("OPENAI_COMPAT_CONTEXT"), 10);
  if (Number.isFinite(raw) && raw > 0) {
    return Math.max(2_048, raw);
  }
  // OpenAI has nothing to probe, so its window comes from the catalog's
  // row, capped at the shared floor (src/lib/dm/context-probe-logic.ts): the
  // retired small-window models keep their real size, a model the catalog
  // has never heard of packs against the floor. A blank campaign model
  // resolves the way requestCustomMessage resolves it.
  if (endpointKind(settings.customBaseUrl ?? "") === "openai") {
    return openAiWindow(
      settings.customBaseUrl ?? "",
      (settings.customModel ?? "").trim() || getGlobalConfig().text.customModel || serverEnv("OPENAI_COMPAT_MODEL"),
    );
  }
  const probed = windowFor(contextCacheKey(settings.customBaseUrl ?? "", settings.customModel ?? ""));
  if (probed) {
    return Math.max(2_048, probed);
  }
  // A hosted provider (OpenRouter, DeepSeek, Groq and the rest) answers no
  // /props, but the catalog knows its models' windows. Capped where OpenAI
  // is, and for the same reason: the prompt is billed by the token.
  const hosted = hostedContextWindow(settings.customBaseUrl ?? "", settings.customModel ?? "");
  return hosted ? Math.min(Math.max(2_048, hosted), OPENAI_CONTEXT_TOKENS) : DEFAULT_CUSTOM_CONTEXT_TOKENS;
}

// Whether the story window above is only the conservative stand-in: a custom
// endpoint nobody configured, that answered no probe and that the catalog
// does not know. The request fitter treats such a window as advice, not a
// wall (src/lib/dm/model.ts): the real server may well have more room, and
// a turn it would have answered is never refused on a guess.
export function storyWindowAssumed(settings: {
  textProvider: string;
  customBaseUrl?: string;
  customModel?: string;
}): boolean {
  if (settings.textProvider === "local" || settings.textProvider === "harness") {
    return false;
  }
  if (Number.parseInt(serverEnv("OPENAI_COMPAT_CONTEXT"), 10) > 0 || endpointKind(settings.customBaseUrl ?? "") === "openai") {
    return false;
  }
  if (windowFor(contextCacheKey(settings.customBaseUrl ?? "", settings.customModel ?? ""))) {
    return false;
  }
  return !hostedContextWindow(settings.customBaseUrl ?? "", settings.customModel ?? "");
}

// Where a table's utility model on an OpenAI-compatible server is reached:
// its own address, or with none typed the storyteller's server and key, so
// a helper model on the same llama.cpp server needs only its name.
export function utilityEndpoint(settings: {
  customBaseUrl?: string;
  customApiKey?: string;
  utilityBaseUrl: string;
  utilityApiKey: string;
}): { baseUrl: string; apiKey: string } {
  const own = settings.utilityBaseUrl.trim();
  return own
    ? { baseUrl: own, apiKey: settings.utilityApiKey }
    : { baseUrl: (settings.customBaseUrl ?? "").trim(), apiKey: settings.customApiKey ?? "" };
}

// The same for a table's own utility model on a custom endpoint.
export function utilityWindowAssumed(settings: { utilityProvider: string; utilityModel: string; utilityBaseUrl: string; customBaseUrl?: string }): boolean {
  const { baseUrl } = utilityEndpoint({ ...settings, utilityApiKey: "" });
  if (settings.utilityProvider === "local" || endpointKind(baseUrl) === "openai") {
    return false;
  }
  return !windowFor(contextCacheKey(baseUrl, settings.utilityModel.trim()));
}

// Whether the story endpoint's last probe found nothing listening (or a
// llama-server still loading its model): a turn then waits for it rather
// than building its prompt against a window nobody reported (turn.ts).
export function storyEndpointUnreachable(settings: { textProvider: string; customBaseUrl?: string; customModel?: string }): boolean {
  if (settings.textProvider === "local" || settings.textProvider === "harness") {
    return false;
  }
  return endpointUnreachable(settings.customBaseUrl ?? "", settings.customModel ?? "");
}

export function endpointUnreachable(baseUrl: string, model: string): boolean {
  return probedContextWindows.get(contextCacheKey(baseUrl, model))?.unreachable === true;
}

function openAiWindow(baseUrl: string, model: string): number {
  const known = hostedContextWindow(baseUrl, model);
  return known ? Math.min(Math.max(2_048, known), OPENAI_CONTEXT_TOKENS) : OPENAI_CONTEXT_TOKENS;
}

// Windows learned from an endpoint's own /props (or from its refusal of a
// request too big for it), keyed by base URL and model. A window is kept for
// a while, not for the life of the process: llama-server can be restarted
// with another -c while ODM runs on, and a probe that failed at startup
// (the server still loading) must not leave the default in place until ODM
// restarts. A miss is retried sooner than a hit, and probes of one endpoint
// that overlap share one request.
//
// unreachable: the last probe found nothing listening (probeMissUnreachable).
// Such a miss is asked again on the next turn (at 0): a refused connection
// costs nothing, and a server still loading must be seen the moment it is up.
type ProbedWindow = { window: number; at: number; unreachable?: boolean };
const PROBE_HIT_TTL_MS = 30 * 60_000;
const PROBE_MISS_TTL_MS = 2 * 60_000;
const probedContextWindows = new Map<string, ProbedWindow>();
const probesInFlight = new Map<string, Promise<number | null>>();
// The endpoints whose /props named a window in this process: a llama-server
// (or llama-swap in front of one), which can also render a request by the
// model's template and count it (countingServer). Dropped with the windows,
// and each drop starts a new generation, so what was counted for a server
// before the settings changed is counted again (src/lib/dm/tool-cost.ts).
const propsAnswered = new Set<string>();
let probeGeneration = 0;

// Each endpoint's last reported window, in the database, so a restart does
// not forget it (issue #925): the app starts its own llama-server after the
// world, and a first turn that probed it too early packed against the 16K
// stand-in on a 64K server and left the scene out of the prompt.
const REMEMBERED_WINDOWS_SETTING = "probedContextWindows";

function rememberedWindows(): Record<string, RememberedWindow> {
  // A cache: a database that cannot be read only means the probe decides.
  try {
    return readRememberedWindows(getAppSetting<unknown>(REMEMBERED_WINDOWS_SETTING, {}));
  } catch {
    return {};
  }
}

function saveRememberedWindow(key: string, window: number): void {
  try {
    const next = rememberWindow(rememberedWindows(), key, window, Date.now());
    if (next) {
      setAppSetting(REMEMBERED_WINDOWS_SETTING, next);
    }
  } catch (error) {
    console.warn("[model] could not save the probed context window", error);
  }
}

// The saved window as a cache entry that is already due (at 0): it serves
// until the next probe, which asks the server again before trusting it.
function rememberedEntry(key: string): ProbedWindow | undefined {
  const saved = rememberedWindows()[key];
  return saved ? { window: saved.window, at: 0 } : undefined;
}

// The window known for an endpoint and model (context-probe-logic.ts
// knownContextWindow): this process's, else the saved one.
function windowFor(key: string): number | null {
  const cached = probedContextWindows.get(key);
  if (cached?.window) {
    return cached.window;
  }
  const saved = rememberedEntry(key);
  const known = knownContextWindow(cached, saved);
  if (known && !cached) {
    probedContextWindows.set(key, { window: known, at: 0 });
  }
  return known;
}

// A refusal that named the server's real window teaches it; one that did
// not forgets what was known, saved or not, so the next turn probes again
// instead of packing against the same number the server just refused.
export function learnContextWindow(baseUrl: string, model: string, window: number | null): void {
  const key = contextCacheKey(baseUrl, model);
  if (window && window > 0) {
    probedContextWindows.set(key, { window: Math.floor(window), at: Date.now() });
    saveRememberedWindow(key, Math.floor(window));
  } else {
    probedContextWindows.delete(key);
    saveRememberedWindow(key, 0);
  }
}

// Every window learned so far is dropped; the admin's text settings changed.
// The saved ones stay: each comes back due, so it is asked again before use.
// The model sizes go with them: a miss is otherwise kept two minutes.
export function forgetContextWindows(): void {
  probedContextWindows.clear();
  propsAnswered.clear();
  probeGeneration += 1;
  reasoningKnobs.clear();
  templateFacts.clear();
  probedModelParams.clear();
  soleModelNames.clear();
}

// What a backend's refusal says of its window, when the request was too big
// for it: llama-server names n_ctx, vLLM and OpenAI the maximum context
// length. Null when the refusal was about something else; 0 when it was
// about the window but named no size. llama-server words two refusals with
// no size in them: "Context size has been exceeded." when a decode runs out
// of room, and before its build of 2025-05-21 "Input prompt is too big
// compared to KV size"; both read as a bare "Backend request failed (500)".
// LM Studio ("loaded with context length
// of only N"), Gemini ("exceeds the maximum number of tokens allowed (N)"),
// xAI ("maximum prompt length is N") and text-generation-inference ("must be
// <= N") word it their own way; each was a bare "Backend request failed"
// and the window it names was never learned (gap sweep 2026-11-09).
export function contextOverflowWindow(text: string): number | null {
  if (
    !/exceed(?:s|ed)? the available context|context[_ ]length[_ ]exceeded|maximum context length|context window|exceed_context_size|context size has been exceeded|prompt is too big compared to kv size|too many tokens|prompt is too long|context the overflows|loaded with context length of only|exceeds the maximum number of tokens allowed|maximum prompt length is|`inputs` tokens \+ `max_new_tokens` must be/i.test(
      text,
    )
  ) {
    return null;
  }
  const named =
    /"n_ctx"\s*:\s*(\d+)/.exec(text) ??
    /maximum context length is (\d+)/i.exec(text) ??
    /context (?:window|length) of (?:only )?(\d+)/i.exec(text) ??
    /maximum number of tokens allowed \((\d+)\)/i.exec(text) ??
    /maximum prompt length is (\d+)/i.exec(text) ??
    /`max_new_tokens` must be <= (\d+)/i.exec(text);
  return named ? Number.parseInt(named[1], 10) : 0;
}

// How each probed model's template is told to think less (readReasoningKnob),
// keyed like the windows above.
const reasoningKnobs = new Map<string, "effort" | "switch" | null>();
// What else a llama-server's template says of each probed model: whether it
// writes that switch at the prompt's start (thinkingLeadsPrompt), and the one
// token its tool calls open with, null when they open with none. `offEffort`:
// the reasoning_effort a template wants beside enable_thinking false, null for
// one that takes the switch alone.
type TemplateFacts = { thinkingLeads: boolean; callToken: number | null; offEffort: string | null };
const templateFacts = new Map<string, TemplateFacts>();

// Asked once a probe: two short messages rendered with thinking on and off,
// and the call's opening tag as a token. A server that will not say is taken
// to have neither, and is called as before.
async function askTemplateFacts(baseUrl: string, key: string, model: string, props: { chat_template?: unknown } | null): Promise<TemplateFacts> {
  const root = normalizeBaseUrl(baseUrl);
  const template = typeof props?.chat_template === "string" ? props.chat_template : "";
  const ask = async (path: string, body: Record<string, unknown>): Promise<Record<string, unknown> | null> => {
    try {
      const response = await fetch(`${root}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
        body: JSON.stringify({ model, ...body }),
        signal: AbortSignal.timeout(2_000),
        redirect: "error",
      });
      const read = response.ok ? await readBody(response, MAX_BACKEND_ERROR_BYTES) : null;
      return read?.complete ? (JSON.parse(read.text) as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };
  const render = async (thinking: boolean, effort?: string) =>
    (
      await ask("/apply-template", {
        messages: [
          { role: "system", content: THINKING_HEAD_MARK },
          { role: "user", content: "Hello." },
        ],
        chat_template_kwargs: { enable_thinking: thinking, ...(effort ? { reasoning_effort: effort } : {}) },
      })
    )?.prompt;
  const [on, off, opened] = await Promise.all([
    template.includes("enable_thinking") ? render(true) : null,
    template.includes("enable_thinking") ? render(false) : null,
    template.includes(CALL_OPENING_TAG) ? ask("/tokenize", { content: CALL_OPENING_TAG, add_special: false, parse_special: true }) : null,
  ]);
  // Qwen4's template refuses the two when they disagree ("Conflicting thinking
  // settings: enable_thinking=false with reasoning_effort=high"), and a server
  // started with an effort of its own (--reasoning-effort) puts it in every
  // request. Each call that asked for no thought was then a 500: the readers
  // that check a narration, and the narration itself. The word for none is the
  // template's own, so the one that renders is the one sent.
  let [quiet, offEffort]: [unknown, string | null] = [off, null];
  if (typeof on === "string" && typeof off !== "string" && template.includes("reasoning_effort")) {
    for (const effort of ["off", "none"]) {
      quiet = await render(false, effort);
      if (typeof quiet === "string") {
        offEffort = effort;
        break;
      }
    }
  }
  return { thinkingLeads: thinkingLeadsPrompt(on, quiet), callToken: singleToken(opened?.tokens), offEffort };
}

// What a backend taught us about a model, keyed like the windows above and
// kept for the process: the route its tools run on when its 400 named one
// (issue #129), and the body fields it refused, so the next call omits them
// instead of paying the 400 again.
const learnedToolRoutes = new Map<string, OpenAiToolRoute>();
const rememberedDrops = new Map<string, Set<string>>();
// Models whose chat template refused two user messages in a row
// (src/lib/chat-roles-logic.ts): sent with neighbours joined from then on.
const alternatingRoles = new Set<string>();

// llama.cpp and llama-swap expose the real n_ctx the server was launched with
// (its -c flag) on /props. Nothing else in the OpenAI-compatible ecosystem
// reports it, so a miss is completely ordinary and falls through quietly.
export async function probeCustomContextWindow(
  baseUrl: string,
  apiKey: string,
  model: string,
): Promise<number | null> {
  // A vendor API has no /props; asking would only post the table's key to a
  // path that answers 404.
  const url = endpointKind(baseUrl) === "local" ? buildPropsUrl(baseUrl, model) : "";
  if (!url) {
    return null;
  }
  // Keyed by base URL AND model: llama-server's --models-preset router serves
  // several models from one port, each launched with its own -c.
  const cacheKey = contextCacheKey(baseUrl, model);
  const cached = probedContextWindows.get(cacheKey) ?? rememberedEntry(cacheKey);
  if (cached && Date.now() - cached.at < (cached.window ? PROBE_HIT_TTL_MS : PROBE_MISS_TTL_MS)) {
    return cached.window || null;
  }
  const running = probesInFlight.get(cacheKey);
  if (running) {
    return running;
  }
  // The key the chat call itself goes out with (resolveCustomKey): a table
  // on the server's own backend names no key of its own, and a keyed
  // llama-server refuses /props without one, so every such table was packed
  // against the 16K default on a 64K server.
  const trimmedBase = baseUrl.trim();
  const key = resolveCustomKey(trimmedBase, apiKey, customChatEndpoint(trimmedBase)).resolvedKey;
  // Not listening, not llama.cpp, or too slow. The miss is remembered for a
  // short while so a turn does not pay the timeout again (one that found
  // nothing listening is asked again at once); a window learned before, or
  // saved, stays until a probe says otherwise.
  const miss = (outcome: { status?: number; error?: unknown }) => {
    const unreachable = probeMissUnreachable(outcome);
    probedContextWindows.set(cacheKey, { window: cached?.window ?? 0, at: unreachable ? 0 : Date.now(), ...(unreachable ? { unreachable } : {}) });
    return cached?.window || null;
  };
  const probe = (async () => {
    try {
      let response: Response;
      try {
        // Never redirected (the URL is a campaign's; see fetchBackend), and
        // read under a ceiling: the window is one number in a small object.
        response = await fetch(url, {
          headers: key ? { Authorization: `Bearer ${key}` } : undefined,
          signal: AbortSignal.timeout(2_000),
          redirect: "error",
        });
      } catch (error) {
        return miss({ error });
      }
      if (!response.ok) {
        return miss({ status: response.status });
      }
      const body = await readBody(response, MAX_BACKEND_ERROR_BYTES);
      const props = body.complete ? JSON.parse(body.text) : null;
      // n_ctx 0 is a router answering for itself, not for the model
      // (readContextWindow): a window known before is kept.
      const window = readContextWindow(props) ?? 0;
      probedContextWindows.set(cacheKey, { window: window || cached?.window || 0, at: Date.now() });
      if (window) {
        propsAnswered.add(cacheKey);
      }
      reasoningKnobs.set(cacheKey, readReasoningKnob(props));
      if (window) {
        templateFacts.set(cacheKey, await askTemplateFacts(trimmedBase, key, model, props));
      }
      if (window) {
        saveRememberedWindow(cacheKey, window);
      }
      return window || cached?.window || null;
    } catch {
      // A body that would not read or parse: the server answered, so this
      // is an ordinary miss.
      return miss({ status: 0 });
    } finally {
      probesInFlight.delete(cacheKey);
    }
  })();
  probesInFlight.set(cacheKey, probe);
  return probe;
}

// A server that can count its own prompts: the root its /apply-template and
// /tokenize live under, the key its chat calls go out with, and what its
// answers are filed by. Null for a vendor API and for a server whose /props
// has not named a window for this model: nothing is posted to a path that a
// server gave no sign of having.
export function countingServer(baseUrl: string, apiKey: string, model: string): { root: string; key: string; id: string } | null {
  const cacheKey = contextCacheKey(baseUrl, model);
  if (endpointKind(baseUrl) !== "local" || !propsAnswered.has(cacheKey)) {
    return null;
  }
  const trimmedBase = baseUrl.trim();
  const root = normalizeBaseUrl(trimmedBase);
  return root ? { root, key: resolveCustomKey(trimmedBase, apiKey, customChatEndpoint(trimmedBase)).resolvedKey, id: `${probeGeneration}|${cacheKey}` } : null;
}

// How many parameters the model behind a custom endpoint has, from its
// /v1/models listing (llama-server's meta.n_params), kept like the windows
// above: a hit for half an hour, a miss for two minutes. Only a server on
// this machine or the LAN is asked; a vendor API lists no sizes.
const probedModelParams = new Map<string, { params: number; at: number }>();

export async function probeCustomModelParams(baseUrl: string, apiKey: string, model: string): Promise<number | null> {
  const base = normalizeBaseUrl(baseUrl);
  if (!base || endpointKind(baseUrl) !== "local") {
    return null;
  }
  const cacheKey = contextCacheKey(baseUrl, model);
  const cached = probedModelParams.get(cacheKey);
  if (cached && Date.now() - cached.at < (cached.params ? PROBE_HIT_TTL_MS : PROBE_MISS_TTL_MS)) {
    return cached.params || null;
  }
  const key = resolveCustomKey(baseUrl.trim(), apiKey, customChatEndpoint(baseUrl.trim())).resolvedKey;
  let params = 0;
  try {
    const response = await fetch(`${base}/v1/models`, {
      headers: key ? { Authorization: `Bearer ${key}` } : undefined,
      signal: AbortSignal.timeout(2_000),
      redirect: "error",
    });
    if (response.ok) {
      const body = await readBody(response, MAX_BACKEND_ERROR_BYTES);
      params = (body.complete ? readModelParams(JSON.parse(body.text), model) : null) ?? 0;
    }
  } catch {
    // Unreachable or not llama.cpp: the model's name may still say.
  }
  probedModelParams.set(cacheKey, { params, at: Date.now() });
  return params || null;
}

// The story model's size where anything says it: what the server reported
// (Ollama's /api/show, llama-server's /v1/models), else the figure its name
// states. A small model is small wherever it runs, so a hosted one is sized
// by its name too. Null for an agent program or a name with no size.
export function storyModelParams(settings: {
  textProvider: string;
  localTextModel: string;
  customBaseUrl?: string;
  customModel?: string;
}): number | null {
  if (settings.textProvider === "harness") {
    return null;
  }
  if (settings.textProvider === "local") {
    return knownLocalModelParams(settings.localTextModel) ?? paramsFromModelName(settings.localTextModel);
  }
  const model = (settings.customModel ?? "").trim() || getGlobalConfig().text.customModel || serverEnv("OPENAI_COMPAT_MODEL");
  return probedModelParams.get(contextCacheKey(settings.customBaseUrl ?? "", settings.customModel ?? ""))?.params || paramsFromModelName(model);
}

// The context window of the model a utility call (Ask, the lore check) runs
// on, resolved the way requestUtilityMessage (src/lib/dm/model.ts) routes it.
// A local or custom utility model that fails is retried on the story model
// with the same messages, so those two routes answer the smaller of the two
// windows: what is sized for the utility model must still fit the story
// model it may land on. A custom endpoint is probed once, as the turn probes
// the story endpoint (src/lib/dm/context-retrieval.ts).
export async function utilityContextTokens(settings: {
  textProvider: string;
  localTextModel: string;
  customBaseUrl?: string;
  customModel?: string;
  utilityProvider: string;
  utilityModel: string;
  utilityBaseUrl: string;
  utilityApiKey: string;
}): Promise<number> {
  const model = settings.utilityModel.trim();
  if (settings.utilityProvider === "harness" || (settings.textProvider === "harness" && !model)) {
    const config = harnessConfig();
    return harnessContextTokens({ ...config, model: config.utilityModel || config.model });
  }
  const story = storyContextTokens(settings);
  if (!model) {
    return story;
  }
  return Math.min(await utilityModelContextTokens(settings), story);
}

// The utility model's own window, for a table that names one: what a call
// on it is fitted to before any fallback (src/lib/dm/model.ts), where
// utilityContextTokens above answers the smaller of it and the story's.
export async function utilityModelContextTokens(settings: {
  utilityProvider: string;
  utilityModel: string;
  utilityBaseUrl: string;
  utilityApiKey: string;
  customBaseUrl?: string;
  customApiKey?: string;
}): Promise<number> {
  const model = settings.utilityModel.trim();
  if (settings.utilityProvider === "local") {
    return localContextTokens(model);
  }
  const { baseUrl, apiKey } = utilityEndpoint(settings);
  if (endpointKind(baseUrl) === "openai") {
    return openAiWindow(baseUrl, model);
  }
  const probed = await probeCustomContextWindow(baseUrl, apiKey, model);
  return probed ? Math.max(2_048, probed) : DEFAULT_CUSTOM_CONTEXT_TOKENS;
}

export function resolveTextTimeoutMs(
  explicit: number | undefined,
  envKey: string,
  fallback: number,
) {
  const raw = explicit ?? Number.parseInt(serverEnv(envKey), 10);

  if (!Number.isFinite(raw)) {
    return fallback;
  }

  return within(raw, TEXT_TIMEOUT_MS.least, TEXT_TIMEOUT_MS.most);
}

// Story-arc generation and chapter summaries digest the whole story so far
// with no streaming, so the entire reply must land inside one timeout.
export function arcTextTimeoutMs() {
  return resolveTextTimeoutMs(undefined, "ARC_TEXT_TIMEOUT_MS", 8 * 60 * 1000);
}

// A time limit as an error message says it: "45 seconds", "1 minute",
// "3 minutes".
function timeInWords(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) {
    return `${seconds} seconds`;
  }
  const minutes = Math.round(seconds / 60);
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

// One request's way out: a signal that ends it when its time is up (or when
// abortNow says a stream has gone quiet for that long), when cancel() gives
// it up, or when the DM job it runs in is stopped.
function createRequestTimeout(ms: number) {
  const controller = new AbortController();
  let ranOut = false;
  const abortNow = () => {
    ranOut = true;
    controller.abort();
  };
  const timer = setTimeout(abortNow, ms);
  // The DM job this call runs in may be stopped (the lead's Stop, a rewind,
  // the queue's watchdog: src/lib/dm/job-control.ts). The request goes with
  // it, headers or stream, and says so rather than blaming the backend.
  const job = currentJobSignal();
  if (job?.aborted) {
    controller.abort();
  } else {
    job?.addEventListener("abort", () => controller.abort(), { once: true });
  }
  return {
    signal: controller.signal,
    abortNow,
    cancel: () => controller.abort(),
    clear: () => clearTimeout(timer),
    timedOut: () => ranOut,
    stopped: () => job?.aborted === true && !ranOut,
  };
}

// A call that got no reply, as every caller is handed it: what to tell the
// table, the status, and the backend's own words where it had some. Logged as
// well: not every caller says why its call came to nothing, and a server log
// with no word of a model that refuses reads as one that is broken.
function failedResult(status: number, error: string, detail?: string): UpstreamResult {
  console.warn(`[model] ${error} (${status})${detail?.trim() ? `: ${detail.trim()}` : ""}`);
  return { error: Response.json(detail === undefined ? { error } : { error, detail }, { status }) };
}

// A call cut short because its DM job was stopped, in the stop's own words.
function stoppedResult(): UpstreamResult {
  return {
    error: Response.json({ error: jobStopReason() ?? "the turn was stopped.", code: "stopped" }, { status: 499 }),
  };
}

// Thrown from inside a stream reader to stop a reply that began repeating.
// firstCopy is the reply up to the end of the loop's first copy, or null
// when there is no reply to keep: a loop in the reasoning channel, or one
// whose first copy ends inside reasoning the server left in the reply.
class StreamRepetitionError extends Error {
  readonly firstCopy: string | null;

  constructor(firstCopy: string | null) {
    super("The model began repeating itself.");
    this.firstCopy = firstCopy;
  }
}

// A call that may only narrate (toolChoice "none": the turn's forced last
// call, its tools-closed rescue, a continue, a reroll) loses nothing a table
// needs when its reply is cut after the loop's first copy, so that copy is
// the reply. A call that could still choose tools fails instead: its prose
// without the calls the stream never finished would narrate outcomes nothing
// resolved.
function narratesOnly(options: ChatRequestOptions) {
  return options.toolChoice === "none";
}

function repeatedStreamResult(error: StreamRepetitionError, options: ChatRequestOptions): UpstreamResult {
  if (error.firstCopy !== null && narratesOnly(options)) {
    console.warn("[model] the narration began repeating one passage; its first copy is the reply");
    return { message: { content: error.firstCopy }, finishReason: "repetition" };
  }
  return { error: streamRepetitionResponse() };
}

// Whether any of the reply has reached the table, shared by a call's two
// guards: a call whose reasoning loops is asked again only while the table
// has seen nothing of it.
type StreamShown = { any: boolean };

function guardStreamDelta(onDelta: StreamDeltaHandler | undefined, cancel: () => void, shown: StreamShown) {
  if (!onDelta) return undefined;
  const guard = createStreamRepetitionGuard();
  let streamed = "";
  return (text: string) => {
    streamed += text;
    if (guard.push(text)) {
      cancel();
      throw new StreamRepetitionError(firstCopyOf(streamed, guard.firstCopyEnd));
    }
    shown.any = true;
    onDelta(text);
  };
}

// Reasoning past the call's budget (ChatRequestOptions.reasoningBudgetChars).
class ReasoningBudgetError extends Error {
  constructor() {
    super("The model's reasoning ran past its budget.");
  }
}

// A loop in the reasoning channel before anything reached the table. The
// loop is the model's thought, not its answer: Qwen3.6-35B at ~50K context
// looped "I'll start the encounter / Then I'll ask for the roll / Actually"
// and the whole turn halted, while a replay of the same request left
// running recovered and called start_encounter, and ten fresh asks of it
// never looped (play-test 2026-12-19). So the call is asked again before
// the table is shown a halt.
class ReasoningLoopError extends Error {
  constructor() {
    super("The model's reasoning began repeating itself.");
  }
}

// The reasoning channel loops too, and on a server with no reasoning budget
// it runs to the output cap before any story text. Read only for that, and
// for the call's own budget; it never reaches the table.
function guardReasoningDelta(streaming: boolean, cancel: () => void, shown: StreamShown, budgetChars?: number) {
  if (!streaming) return undefined;
  const guard = createStreamRepetitionGuard();
  let length = 0;
  return (text: string) => {
    length += text.length;
    if (budgetChars && length > budgetChars) {
      cancel();
      throw new ReasoningBudgetError();
    }
    if (guard.push(text)) {
      cancel();
      throw shown.any ? new StreamRepetitionError(null) : new ReasoningLoopError();
    }
  };
}

// llama-server's own parser refusing what the model wrote (common/chat.cpp:
// "The model produced output that does not match the expected peg-native
// format"), inside a stream that answered 200 or as a 500. The whole reply is
// thrown away. gpt-oss-20b does it when the server's reasoning budget forces
// the end of its thought (--reasoning-budget, which the app's preset sets) and
// it writes on without opening its answer: 4 of 734 calls on the BC-250 and 2
// of about 80 fight turns, each a halted turn (2026-10-20). llama.cpp b10621,
// the build the app pins, b11721 and master all parse it so. A fresh reply is
// almost always whole, so the call is asked once more.
const UNPARSED_REPLY = /model produced output that does not match the expected/i;

function unparsedRetry(options: ChatRequestOptions): ChatRequestOptions {
  console.warn("[model] the backend could not parse the model's reply and threw it away; the call is asked again");
  return { ...options, unparsedRetried: true };
}

// The same call asked again once its reasoning looped: first as it was,
// since thinking keeps a local model's tool calls reliable and the loop is
// chance (above); after a second loop without thinking, as for a budget
// (withoutThinking). A third loop halts the turn as any loop does. Null
// when the asks are spent.
function afterReasoningLoop(options: ChatRequestOptions): ChatRequestOptions | null {
  const loops = (options.reasoningLoops ?? 0) + 1;
  if (loops === 1) {
    console.warn("[model] the reasoning began repeating itself; the call is asked again");
    return { ...options, reasoningLoops: loops };
  }
  if (loops === 2 && options.thinking !== false) {
    console.warn("[model] the reasoning looped again; the call is asked again without thinking");
    return { ...options, thinking: false, reasoningBudgetChars: undefined, reasoningLoops: loops };
  }
  return null;
}

// The same call asked again without thinking, once its reasoning ran past
// the budget: an answer decided at once beats none after minutes.
function withoutThinking(options: ChatRequestOptions): ChatRequestOptions {
  console.warn("[model] the reasoning ran past its budget; the call is asked again without thinking, told to decide now");
  return { ...options, thinking: false, reasoningBudgetChars: undefined, decidesNow: true };
}

// The messages of that second ask: the note last, so the prompt the server
// read holds up to it.
function toldToDecide<T extends { role: string; content: unknown }>(messages: T[]): T[] {
  return [...messages, { role: "user", content: DECIDE_NOW_NOTE } as T];
}

function decided<T extends UpstreamResult>(result: T): T {
  return result.error ? result : { ...result, decidedNow: true };
}

// How far a call's streamed thought may run: its own budget, else the one
// every call on the table's own hardware has (`local`). A hosted backend
// meters its own reasoning, and a thought cut there is paid for twice. The
// second ask of a cut call is not cut again, so a backend that thinks
// whatever it is told still answers.
function reasoningCap(options: ChatRequestOptions, local: boolean): number | undefined {
  if (options.decidesNow) {
    return undefined;
  }
  const held = local ? thinkingBudgetChars(serverEnv("DM_THINKING_BUDGET"), options.thinkingTokens) || undefined : undefined;
  return options.reasoningBudgetChars === undefined ? held : Math.min(options.reasoningBudgetChars, held ?? options.reasoningBudgetChars);
}

// A reply that arrived whole cannot be stopped early, but one that may only
// narrate is cut after a loop's first copy before a continue, a reroll, an
// expansion, the guard's rewrite or a recap keeps it. A loop inside reasoning
// the server left in the reply has no copy worth keeping and fails as a
// streamed one does.
function cutWholeReply(result: UpstreamResult, options: ChatRequestOptions): UpstreamResult {
  const content = result.message?.content;
  if (!narratesOnly(options) || typeof content !== "string") {
    return result;
  }
  const cut = cutRepetition(content);
  if (cut === undefined) {
    return result;
  }
  if (cut === null) {
    return { error: streamRepetitionResponse() };
  }
  console.warn("[model] the narration repeated one passage; its first copy is the reply");
  return { ...result, message: { ...result.message, content: cut }, finishReason: "repetition" };
}

type OllamaChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  images?: string[];
  tool_calls?: unknown;
};

// Ollama takes a call's arguments as an object and refuses a JSON string with
// a 400. The calls it returned itself are objects already; a call the turn
// salvaged from a reply's text (a small model writing its call as JSON:
// src/lib/dm/json-salvage.ts) is echoed in the OpenAI shape, a string, and
// sank the next request of the turn.
function ollamaToolCalls(calls: unknown): unknown {
  if (!Array.isArray(calls)) {
    return calls;
  }
  return calls.map((call) => {
    const fn = (call as { function?: { name?: unknown; arguments?: unknown } })?.function;
    if (!fn || typeof fn.arguments !== "string") {
      return call;
    }
    let args: unknown = {};
    try {
      args = JSON.parse(fn.arguments || "{}");
    } catch {
      // A model's malformed arguments: the call already failed on its own.
    }
    return { function: { name: fn.name, arguments: args && typeof args === "object" && !Array.isArray(args) ? args : {} } };
  });
}

// A message's text when it comes as parts: the text parts, a blank line
// between them. Pictures are not text; their captions are.
const textOf = (parts: Array<TextContentPart | ImageContentPart>) =>
  parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n\n");

// The conversation as Ollama takes it: a message's pictures apart from its
// text, each as bare base64 (what follows the comma of the data URL it
// arrives as).
function toOllamaMessages(messages: ChatMessage[]): OllamaChatMessage[] {
  return messages.map((message): OllamaChatMessage => {
    const { role, content } = message;
    if (typeof content === "string") {
      return {
        role,
        content,
        ...(message.tool_calls ? { tool_calls: ollamaToolCalls(message.tool_calls) } : {}),
      };
    }
    const images = content.flatMap((part) => (part.type === "text" ? [] : part.image_url.url.split(",")[1] || []));
    return { role, content: textOf(content), ...(images.length ? { images } : {}) };
  });
}

function hasImageParts(messages: ChatMessage[]) {
  return messages.some(({ content }) => Array.isArray(content) && content.some((part) => part.type === "image_url"));
}

// The same conversation without its pictures, for a backend that takes none.
// What each picture was labelled stays as text, so a character is still
// described where it can no longer be shown.
function stripImageParts(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((message) => (typeof message.content === "string" ? message : { ...message, content: textOf(message.content) }));
}
const PICTURES_REFUSED = /image input|mmproj|image_url|vision/i;

// The request both backends are sent: a JSON body, posted.
function jsonPost(payload: unknown, signal: AbortSignal, headers: Record<string, string> = {}): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(payload), signal };
}

// Text read as JSON, or undefined when it is not JSON (which never reads as
// undefined itself).
function jsonOrNothing(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// The JSON a server-sent event line carries, or undefined for a line that
// carries none: one that is not "data:", an empty one, the "[DONE]" that
// ends a stream, or text that is not JSON.
function eventData(line: string): unknown {
  const data = line.startsWith("data:") ? line.slice(5).trim() : "";
  return data && data !== "[DONE]" ? jsonOrNothing(data) : undefined;
}

// A streamed tool call arrives in pieces, each naming the call it belongs to
// by its place in the list (the first, when it names none): the call's id
// once, and its name and its arguments' JSON some characters at a time.
function addToolCallPieces(calls: Array<StreamedToolCall | undefined>, pieces: unknown[]): void {
  for (const piece of pieces) {
    const raw = piece as { index?: unknown; id?: unknown; function?: { name?: unknown; arguments?: unknown } };
    const call = (calls[typeof raw.index === "number" ? raw.index : 0] ??= { type: "function", function: { name: "", arguments: "" } });
    if (typeof raw.id === "string" && raw.id) {
      call.id = raw.id;
    }
    for (const part of ["name", "arguments"] as const) {
      const more = raw.function?.[part];
      if (typeof more === "string") {
        call.function[part] += more;
      }
    }
  }
}

// A streamed reply as one message: its text, and its tool calls when it made
// any.
function streamedMessage(content: string, toolCalls: unknown[]): UpstreamChatMessage {
  return { content, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) };
}

// Which key, if any, a request to this base URL goes out with. Per-campaign
// key wins, then the admin-panel key, then the env vars. Fallback keys
// belong to the admin-configured backend: attaching them to any other URL
// would hand the server's key to whatever host a campaign's settings point
// at. The OpenRouter env key is gated on the host being OpenRouter, and on
// https: a campaign's http://openrouter.ai would send it in clear text
// (OpenRouter itself only answers https, so nothing working is lost). The
// optional utility backend gets the same treatment: its key is host-gated
// to its own configured URL, so pointing a campaign elsewhere cannot borrow
// it.
function resolveCustomKey(
  trimmedBase: string,
  apiKey: string,
  endpoint: string,
): { isGlobalBackend: boolean; isUtilityBackend: boolean; resolvedKey: string } {
  const globalText = getGlobalConfig().text;
  const isOpenRouter = describeEndpoint(trimmedBase).kind === "openrouter";
  const chatEndpoint = customChatEndpoint(trimmedBase);
  const globalBase = (globalText.customBaseUrl || serverEnv("OPENAI_COMPAT_BASE_URL") || "").trim();
  const isGlobalBackend = Boolean(globalBase) && customChatEndpoint(globalBase) === chatEndpoint;
  const utilityBase = (globalText.utilityBaseUrl || serverEnv("UTILITY_TEXT_BASE_URL") || "").trim();
  const isUtilityBackend = Boolean(utilityBase) && customChatEndpoint(utilityBase) === chatEndpoint;
  const resolvedKey =
    (apiKey || "").trim() ||
    (isGlobalBackend ? globalText.customApiKey : "") ||
    (isUtilityBackend ? globalText.utilityApiKey : "") ||
    (isOpenRouter && /^https:\/\//i.test(endpoint) ? serverEnv("OPENROUTER_API_KEY") : "") ||
    (isGlobalBackend ? serverEnv("OPENAI_COMPAT_API_KEY") : "") ||
    (isUtilityBackend ? serverEnv("UTILITY_TEXT_API_KEY") : "");
  return { isGlobalBackend, isUtilityBackend, resolvedKey };
}

// The one model each server was last found to list, for the tables that name
// none: kept for the process, so what is filed per model (the template's
// reasoning knob, a narrator's slots and prompt snapshots, the warm-up) is
// found again without asking.
const soleModelNames = new Map<string, string>();

// The model a table's setting names, or with none typed the server's
// configured one. Blank when neither names it.
function namedCustomModel(baseUrl: string, model: string): string {
  return (
    (model || "").trim() ||
    getGlobalConfig().text.customModel ||
    serverEnv("OPENAI_COMPAT_MODEL") ||
    (endpointKind(baseUrl) === "openrouter" ? serverEnv("OPENROUTER_MODEL") : "")
  );
}

// The model a call to this address runs: the one named, else the one model
// the server lists when it lists exactly one (src/lib/model-registry), with
// whether the server answered the listing at all. Resolved here once for
// everything that is kept per model. A table that names no model is the
// documented single-model setup, and it lost all of it (audit 2026-12-06,
// D5): the reasoning knob was filed under the blank name and read under the
// listed one, so gpt-oss was never asked for low effort, and the narrator's
// slot, snapshots and warm-up wanted a typed name.
export async function resolveCustomModel(baseUrl: string, model: string, apiKey: string): Promise<{ id: string; answered: boolean }> {
  const base = (baseUrl || "").trim();
  const named = namedCustomModel(base, model);
  if (named) {
    return { id: named, answered: true };
  }
  const listing = await soleModelListing({ provider: "custom", baseUrl: base, apiKey: resolveCustomKey(base, apiKey, customChatEndpoint(base)).resolvedKey });
  if (listing.id) {
    soleModelNames.set(base, listing.id);
  } else if (listing.answered) {
    soleModelNames.delete(base);
  }
  return listing;
}

// The same without asking: the name as far as it is known now. Blank until
// a call or a turn's opening (context-retrieval.ts probeStoryWindow) has
// resolved it for a table that names none.
export function knownCustomModel(baseUrl: string, model: string): string {
  const base = (baseUrl || "").trim();
  return namedCustomModel(base, model) || soleModelNames.get(base) || "";
}

// The key a request to this address goes out with when none is typed, the
// way a turn's own call resolves it (above): the admin pages' probe and
// model listing use it too, so they never try one host's key on another and
// find the utility server's key set in the environment.
export function backendKeyFor(baseUrl: string, typedKey = ""): string {
  const trimmedBase = baseUrl.trim();
  return resolveCustomKey(trimmedBase, typedKey, customChatEndpoint(trimmedBase)).resolvedKey;
}

// Whether a request to this backend would carry a key to a public host:
// the shared-host policy (src/lib/shared-host.ts) reads it before the call.
// A keyed server on this machine or the LAN is the host's own; a keyed
// public one bills the host per call.
export function customBackendIsPaid(baseUrl: string, apiKey: string): boolean {
  const trimmedBase = (baseUrl || "").trim();
  if (!trimmedBase || isPrivateBackendHost(trimmedBase)) {
    return false;
  }
  return resolveCustomKey(trimmedBase, apiKey, customChatEndpoint(trimmedBase)).resolvedKey !== "";
}

// Every model call says it is waiting on the model while it runs, with a
// deadline past its own timeout, so the DM queue's watchdog shows the stage
// and never stops a call its own timeout would still answer.
export function requestCustomMessage(
  baseUrl: string,
  model: string,
  apiKey: string,
  messages: ChatMessage[],
  options: ChatRequestOptions = {},
): Promise<UpstreamResult> {
  const timeoutMs = resolveTextTimeoutMs(options.timeoutMs, "CUSTOM_TEXT_TIMEOUT_MS", TEXT_TIMEOUT_MS.custom);
  return withJobStage("waiting_model", timeoutMs + MODEL_STAGE_GRACE_MS, () =>
    requestCustomMessageNow(baseUrl, model, apiKey, messages, options),
  );
}

async function requestCustomMessageNow(
  baseUrl: string,
  model: string,
  apiKey: string,
  messages: ChatMessage[],
  asked: ChatRequestOptions = {},
): Promise<UpstreamResult> {
  let options = asked;
  const { tools, toolChoice, temperature, onDelta } = options;
  const trimmedBase = (baseUrl || "").trim();

  if (!trimmedBase) {
    // A blank base URL under a server-wide "none" provider is not a
    // misconfiguration to debug; it is the admin's recorded answer, so the
    // table gets a plain statement instead of a hint about backend URLs.
    const configuredProvider =
      getGlobalConfig().text.provider || serverEnv("DEFAULT_TEXT_PROVIDER");
    if (configuredProvider === "none") {
      return {
        error: Response.json(
          { error: "This world has no AI storyteller configured." },
          { status: 400 },
        ),
      };
    }

    return {
      error: Response.json(
        {
          error:
            "No backend URL set. An admin sets the server's in the admin panel's text model settings (for example http://127.0.0.1:8080/v1).",
        },
        { status: 400 },
      ),
    };
  }

  const globalText = getGlobalConfig().text;
  const globalSampling = getGlobalConfig().sampling;
  // What this backend accepts in the body. "local" reproduces the behaviour
  // every self-hosted server already had, so the default llama-server install
  // receives the same payload it always did.
  const caps = describeEndpoint(trimmedBase);
  // Whole-host match from the parsed URL, never a substring of it: this flag
  // releases the server's OPENROUTER_API_KEY, and a campaign controls the
  // URL, so https://evil.test/.openrouter.ai must not read as OpenRouter.
  const isOpenRouter = caps.kind === "openrouter";
  // Nothing is named in code: a blank setting runs the one chat model the
  // server lists, when it lists exactly one (resolveCustomModel).
  const listing = await resolveCustomModel(trimmedBase, model, apiKey);
  const resolvedModel = listing.id;
  if (!resolvedModel) {
    // A server that never answered the listing is down or misaddressed;
    // only one that answered with several models needs a pick.
    return {
      error: listing.answered
        ? Response.json(
            {
              error:
                "No model name set, and the server lists more than one. Pick the model in Text Model settings.",
            },
            { status: 400 },
          )
        : Response.json(
            {
              error: `Could not reach the backend at ${trimmedBase} to list its models. Check the URL and that your server is running.`,
            },
            { status: 502 },
          ),
    };
  }

  // How this model runs its tools: Chat Completions until its first refusal
  // names another route (issue #129), then that route for the life of the
  // process. The Responses route is a different endpoint on the same base.
  const routeKey = contextCacheKey(trimmedBase, resolvedModel);
  const route: OpenAiToolRoute = learnedToolRoutes.get(routeKey) ?? "chat";
  const viaResponses = route === "responses";
  if (options.thinkingWhereHeld && !(caps.allowTemplateKwargs && reasoningKnobs.get(routeKey) === "switch")) {
    options = { ...options, thinking: false };
  }
  const dropped = new Set([
    ...(rememberedDrops.get(routeKey) ?? []),
    ...(options.dropParams ?? []),
  ]);
  // On both routes a call whose arguments are no JSON goes back with none:
  // llama-server answers 500 to a history that carries one, on every request
  // (chat-roles-logic.ts readableCallArguments).
  const sentMessages = withReadableCalls(alternatingRoles.has(routeKey) ? withAlternatingRoles(messages) : messages);
  const chatEndpoint = customChatEndpoint(trimmedBase);
  const endpoint = viaResponses ? customResponsesEndpoint(trimmedBase) : chatEndpoint;
  const { isGlobalBackend, isUtilityBackend, resolvedKey } = resolveCustomKey(trimmedBase, apiKey, endpoint);
  // The Fast tier (issue 255): asked for only on the server's own backend
  // for this role (a campaign's own key is never spent at a premium on the
  // admin's word), on OpenAI's API, for any model: one without the tier
  // refuses the field, and the drop below runs it at standard speed.
  // Anywhere else nothing is sent, so a local or third-party server never
  // sees the field.
  const role = options.role ?? "story";
  const speedWanted =
    (role === "utility" ? globalText.utilitySpeed : globalText.speed) === "fast" &&
    (role === "utility" ? isUtilityBackend : isGlobalBackend) &&
    apiSpeedEligibility(enT, { endpointKind: caps.kind, model: resolvedModel }).ok;
  // Thinking runs cooler per Qwen guidance; 0.9 there makes the thought
  // ramble past the point of ever emitting the tool call.
  // Per-role sampling, resolved from the admin config
  // (src/lib/dm/sampling-logic.ts). An explicit per-call temperature still
  // wins, and an unconfigured install resolves to exactly the previous
  // built-in defaults.
  const sampling = resolveSampling({
    role: isUtilityBackend ? "utility" : "story",
    configured: {
      ...(isUtilityBackend ? globalSampling.utility : globalSampling.story),
      ...(temperature !== undefined ? { temperature } : {}),
    },
    profile: profileById(globalSampling.profile || "default"),
    // Local servers ignore fields they do not know; OpenRouter and OpenAI
    // reject the local-only sampler fields (src/lib/dm/sampling-logic.ts).
    allowLocalOnly: caps.allowLocalOnlySamplers,
    thinking: options.thinking,
  });
  const facts = templateFacts.get(routeKey);
  const steadyThinking = Boolean(tools?.length) && facts?.thinkingLeads === true;
  const thinkingBudget = options.thinking === true ? thinkingBudgetTokens(serverEnv("DM_THINKING_BUDGET"), options.thinkingTokens) : 0;
  const requestPayload: Record<string, unknown> = viaResponses
    ? responsesPayload({
        model: resolvedModel,
        messages: sentMessages,
        sampling,
        maxOutputTokens: callOutputCap(maxOutputTokensFor(trimmedBase, resolvedModel), options),
        stream: Boolean(onDelta),
        tools,
        toolChoice,
      })
    : {
        model: resolvedModel,
        // A Responses turn's reasoning items are that API's own; Chat
        // Completions would refuse the unknown field.
        messages: sentMessages.map((message) => {
          if (!message.provider_items) return message;
          const rest = { ...message };
          delete rest.provider_items;
          return rest;
        }),
        ...sampling,
        // Explicit 0 so a server-side sampler preset cannot override it: a
        // positive presence penalty over the long DM prompt suppresses the
        // tool-call token sequence (measured 2/5 vs 4/5 request_roll rate on
        // llama-server with the qwen preset's 1.5). Deliberately NOT exposed as a
        // sampling option, and written after the spread so nothing can reinstate
        // it from config. Skipped on backends with no preset to override, where
        // 0 is already the default and reasoning models reject the field.
        ...(caps.sendZeroPresencePenalty ? { presence_penalty: 0 } : {}),
        // Where the template opens the prompt with the switch, every call that
        // carries tools (a turn's calls, its rescue, the guard's rewrite)
        // says it the same way, so the prompt the server read holds; one that
        // wants no thought is given a budget of none, which closes it at once.
        ...(caps.allowTemplateKwargs
          ? steadyThinking
            ? { chat_template_kwargs: { enable_thinking: true }, ...(options.thinking === true ? {} : { reasoning_budget_tokens: 0 }) }
            : { chat_template_kwargs: { enable_thinking: options.thinking === true, ...(options.thinking !== true && facts?.offEffort ? { reasoning_effort: facts.offEffort } : {}) } }
          : {}),
        // A call that thinks is given a budget, with the words that end the
        // thought: a server that takes it (llama-server) goes on to the
        // answer in the same call, nothing read again. Only where the
        // template has a thinking switch: one that thinks by effort is held
        // by its effort, and its server's own budget is left as its owner
        // set it.
        ...(caps.allowTemplateKwargs && thinkingBudget > 0 && reasoningKnobs.get(routeKey) === "switch"
          ? { reasoning_budget_tokens: thinkingBudget, reasoning_budget_message: DECIDE_NOW_MESSAGE }
          : {}),
        // The last chunk of a stream carries the token counts only when
        // asked (OpenAI, llama-server, vLLM, LM Studio and OpenRouter all
        // honour it); a backend that rejects the field names it in its 400
        // and the retry drops it (DROPPABLE_PARAMS).
        ...(onDelta ? { stream: true, stream_options: { include_usage: true } } : {}),
      };

  // The reply's shape, where the call gave one. Never beside tools: a call
  // that may call a tool is not all JSON.
  if (options.jsonSchema && !tools?.length) {
    const { name, schema } = options.jsonSchema;
    if (viaResponses) {
      requestPayload.text = { format: { type: "json_schema", name, schema, strict: true } };
    } else {
      requestPayload.response_format = { type: "json_schema", json_schema: { name, schema, strict: true } };
    }
  }

  if (!viaResponses) {
    // The output cap, under whichever name this backend takes. Dropping
    // max_tokens promotes the request to max_completion_tokens rather than
    // uncapping it, because that rename is why OpenAI's reasoning models
    // reject the older field.
    const maxTokensField =
      caps.maxTokensField === "max_completion_tokens" || dropped.has("max_tokens")
        ? "max_completion_tokens"
        : "max_tokens";
    if (!dropped.has(maxTokensField)) {
      requestPayload[maxTokensField] = callOutputCap(maxOutputTokensFor(trimmedBase, resolvedModel), options);
    }
    if (tools?.length) {
      requestPayload.tools = tools;
      requestPayload.tool_choice = toolChoice ?? "auto";
      // A model whose refusal asked for reasoning off: Chat Completions
      // cannot carry function tools alongside reasoning (issue #129). Off
      // this route the field is never sent: gpt-4.1 and the like 400 on it.
      if (route === "chat-no-reasoning") {
        requestPayload.reasoning_effort = "none";
      }
    }
    // A call on a template that thinks by effort, not by a switch
    // (readReasoningKnob): "low" is the least it does.
    if (
      options.reasoningEffort &&
      caps.allowTemplateKwargs &&
      requestPayload.reasoning_effort === undefined &&
      reasoningKnobs.get(routeKey) === "effort"
    ) {
      requestPayload.reasoning_effort = options.reasoningEffort;
    }
    // A call that may only narrate keeps the tools in its prompt, so the
    // server's reading of them holds, and a model that wants one more writes
    // the call into the story: the turn is then asked again. Where the tag is
    // one token of the model's own, it is not offered that token.
    if (toolChoice === "none" && tools?.length && facts?.callToken != null) {
      requestPayload.logit_bias = [[facts.callToken, false]];
    }
    if (options.slot !== undefined) {
      requestPayload.id_slot = options.slot;
      // Said batch by batch while it reads, which also keeps the call's
      // silence short: a laptop's graphics take longer over the rules of a
      // first turn than the whole time a silent backend is given.
      if (onDelta) {
        requestPayload.return_progress = true;
      }
    }
    // Who the call is for, as labels a proxy can total cost by (issue
    // #1412). Chat Completions only: the Responses route is OpenAI's own,
    // whose dashboard already splits by key.
    Object.assign(
      requestPayload,
      attributionFields({
        scope: currentUsageScope(),
        key: serverEnv("DB_ENCRYPTION_KEY"),
        endpointKind: caps.kind,
        task: options.meta?.task,
      }),
    );
  }

  if (speedWanted) {
    requestPayload.service_tier = "fast";
  }
  for (const field of dropped) {
    delete requestPayload[field];
  }
  // A Fast request the provider refused (the drop below): said once, in
  // the panel, as the standard-speed call it became.
  if (speedWanted && dropped.has("service_tier")) {
    noteSpeed(role, { model: resolvedModel, refused: "The provider refused the Fast tier for this model or account; calls run at standard speed." });
  }

  const backendName = isOpenRouter ? "OpenRouter" : "Backend";
  const timeoutMs = resolveTextTimeoutMs(options.timeoutMs, "CUSTOM_TEXT_TIMEOUT_MS", TEXT_TIMEOUT_MS.custom);
  const requestTimeout = createRequestTimeout(timeoutMs);
  const shown: StreamShown = { any: false };
  const guardedDelta = guardStreamDelta(onDelta, requestTimeout.cancel, shown);
  const guardedReasoning = guardReasoningDelta(Boolean(onDelta), requestTimeout.cancel, shown, reasoningCap(options, caps.kind === "local"));
  let upstream: Response;
  try {
    const headers: Record<string, string> = {};
    if (resolvedKey) {
      headers.Authorization = `Bearer ${resolvedKey}`;
    }
    if (isOpenRouter) {
      // OpenRouter credits a request to the app these two headers name.
      headers["HTTP-Referer"] = serverEnv("OPENROUTER_APP_URL", "http://localhost:3000");
      headers["X-Title"] = serverEnv("OPENROUTER_APP_TITLE", "Open Game Master");
    }
    upstream = await fetchBackend(endpoint, jsonPost(requestPayload, requestTimeout.signal, headers));
  } catch (error) {
    if (error instanceof BackendRefusal) {
      return { error: Response.json({ error: error.message }, { status: 502 }) };
    }
    if (requestTimeout.stopped()) {
      return stoppedResult();
    }
    if (requestTimeout.timedOut()) {
      return failedResult(
        504,
        `${backendName} request timed out after ${timeInWords(timeoutMs)}. The server may still be generating in the background; wait a moment, then retry or lower that backend's context/output settings.`,
      );
    }
    // Connection refused, DNS, TLS and a connect timeout all land here and
    // used to read alike; the reason tells a server that is down from a
    // wrong address or a certificate, and the code goes to the log.
    const failure = describeTransportFailure(error);
    return failedResult(
      502,
      `Could not reach the backend at ${endpoint}.${failure.reason ? ` ${failure.reason}` : ""} Check the URL and that your server is running.`,
      `transport ${failure.code}`,
    );
  } finally {
    requestTimeout.clear();
  }

  if (!upstream.ok) {
    // Enough to recognise the error and quote its start; the rest unread.
    const { text } = await readBody(upstream, MAX_BACKEND_ERROR_BYTES);

    // A server that takes no pictures (llama.cpp with no mmproj file, a
    // text-only model) says so in its refusal: the call is made again with
    // the pictures left out and their captions kept.
    if (hasImageParts(messages) && PICTURES_REFUSED.test(text)) {
      return requestCustomMessage(trimmedBase, resolvedModel, apiKey, stripImageParts(messages), options);
    }

    // A chat template that takes user and assistant only in turn refused two
    // user messages in a row: the same call again with neighbours joined,
    // and every later call for this model joined from the start.
    if (!alternatingRoles.has(routeKey) && rolesMustAlternate(text)) {
      console.warn(`[model] ${endpoint}: ${resolvedModel}'s chat template takes user and assistant in turn; joining neighbouring messages`);
      alternatingRoles.add(routeKey);
      return requestCustomMessage(trimmedBase, resolvedModel, apiKey, messages, options);
    }

    // A request bigger than the server's window. The refusal often names
    // the real window (llama-server's n_ctx, vLLM's maximum context length),
    // which is kept for the next sizing; one that names none drops what was
    // known so the next turn probes again. Answered as the fitter's own
    // capacity refusal, so the caller can refit once and the table reads
    // what to change rather than a bare 400.
    const overflow = contextOverflowWindow(text);
    if (overflow !== null) {
      learnContextWindow(trimmedBase, model, overflow || null);
      const counted = /"n_prompt_tokens"\s*:\s*(\d+)/.exec(text);
      return {
        overflow: { window: overflow || null, promptTokens: counted ? Number.parseInt(counted[1], 10) : null },
        error: Response.json(
          {
            error: `The request was larger than the model's context window${overflow ? ` (${overflow.toLocaleString("en-US")} tokens, as the backend reports)` : ""}.`,
            code: "context_capacity",
            learnedWindow: overflow || null,
            detail: text.slice(0, 300),
          },
          { status: 413 },
        ),
      };
    }

    // OpenAI's GPT-6 line refuses function tools on Chat Completions and
    // says what to do instead (issue #129): reasoning_effort "none", or the
    // Responses API. Take the route it names, remembered for the model, and
    // retry the same call there. Checked first because the retry without
    // tools at the bottom would otherwise match "Function tools ... not
    // supported" and hand the table a narrator with no request_roll and no
    // engines, in silence.
    // Never back to a route this call was already refused on: there are
    // three routes, so a backend whose refusals contradict each other costs
    // at most two switches, and the last refusal is the answer.
    const askedRoute = toolRouteFromError(text);
    const refusedRoutes = [...(options.refusedRoutes ?? []), route];
    if (tools?.length && askedRoute && askedRoute !== route && !refusedRoutes.includes(askedRoute)) {
      console.warn(
        `[model] ${endpoint} refused tools for ${resolvedModel}; switching to the "${askedRoute}" route`,
      );
      learnedToolRoutes.set(routeKey, askedRoute);
      return requestCustomMessage(trimmedBase, resolvedModel, apiKey, messages, { ...options, refusedRoutes });
    }

    // A strict backend rejected one named body field. Drop that field and
    // retry, so a model family ODM has never heard of still runs instead of
    // costing the table its turn. Checked BEFORE the tool retry below,
    // whose /not support/ arm would otherwise swallow "Unsupported
    // parameter: 'temperature' is not supported with this model" and strip
    // the tools instead of the temperature.
    //
    // Bounded three ways: only fields on the droppable list in
    // sampling-logic.ts, never the same field twice, and at most three drops
    // per request. Unreachable on a healthy local server, which answers 200.
    // The field stays dropped for this model for the life of the process,
    // so one 400 is paid once rather than on every turn. The who-is-it-for
    // labels (src/lib/usage/attribution-logic.ts) sit outside the three: a
    // host that refuses presence_penalty and chat_template_kwargs answered
    // before they were sent, and spending the last drops on them left it
    // refusing every turn after.
    // A schema the backend would not take, said in its own words rather
    // than by naming the field (llama.cpp: "JSON schema conversion failed",
    // a grammar that will not parse): the same drop.
    const schemaField = viaResponses ? "text" : "response_format";
    const schemaRefused = requestPayload[schemaField] !== undefined && !dropped.has(schemaField) && /response_format|json[_ ]schema|grammar/i.test(text.slice(0, 4000));
    const offending = unsupportedParamFromError(text) ?? (schemaRefused ? schemaField : null);
    const cappedDrops = [...dropped].filter((field) => !ATTRIBUTION_PARAMS.has(field)).length;
    if (offending && !dropped.has(offending) && (ATTRIBUTION_PARAMS.has(offending) || cappedDrops < 3)) {
      console.warn(
        `[model] ${endpoint} rejected "${offending}"; retrying without it`,
      );
      const remembered = rememberedDrops.get(routeKey) ?? new Set<string>();
      remembered.add(offending);
      rememberedDrops.set(routeKey, remembered);
      return requestCustomMessage(trimmedBase, resolvedModel, apiKey, messages, {
        ...options,
        dropParams: [...dropped, offending],
      });
    }

    // Some servers don't implement function tools; retry without them.
    // Never on OpenAI, and never for a refusal that names reasoning or the
    // Responses API: those fail loudly below (src/lib/dm/sampling-logic.ts).
    // The result says so (toolsDropped), so a caller can tell a narration
    // that had no tools to call from one that chose none.
    if (tools?.length && toolsUnsupportedByServer(caps.kind, text, upstream.status)) {
      console.warn(`[model] ${endpoint} refused tools; retrying without them`);
      const bare = await requestCustomMessage(trimmedBase, resolvedModel, apiKey, messages, {
        ...options,
        tools: undefined,
        toolChoice: undefined,
      });
      return bare.error ? bare : { ...bare, toolsDropped: true };
    }

    // llama-server without --jinja: fails loudly, naming the flag
    // (src/lib/dm/sampling-logic.ts toolsNeedJinjaFlag).
    if (tools?.length && toolsNeedJinjaFlag(text)) {
      return {
        error: Response.json({ error: NO_JINJA_MESSAGE, code: "no_jinja", detail: text.slice(0, 300) }, { status: upstream.status }),
      };
    }

    if (!options.unparsedRetried && UNPARSED_REPLY.test(text)) {
      return requestCustomMessageNow(baseUrl, model, apiKey, messages, unparsedRetry(options));
    }

    return failedResult(upstream.status, `${backendName} request failed (${upstream.status}).`, text.slice(0, 300));
  }

  // Transport trouble while reading the reply, worded the same on both
  // routes: a backend that refused its own reply, a stream that stalled, or
  // one that was cut.
  const readFailure = (error: unknown): UpstreamResult => {
    if (error instanceof BackendRefusal) {
      return { error: Response.json({ error: error.message }, { status: 502 }) };
    }
    if (requestTimeout.stopped()) {
      return stoppedResult();
    }
    const stalled = requestTimeout.timedOut();
    return failedResult(
      stalled ? 504 : 502,
      stalled
        ? `${backendName} stream stalled for ${timeInWords(timeoutMs)}. Retry, or lower that backend's context/output settings.`
        : `The ${isOpenRouter ? "OpenRouter" : "backend"} stream was interrupted. Check the server and retry.`,
    );
  };

  // The ledger's view of this call, once the backend has said what it cost.
  const tagged = (usage: TokenUsage | null): { usage?: UpstreamUsage } =>
    usage
      ? {
          usage: {
            ...usage,
            model: resolvedModel,
            backend: isOpenRouter ? "openrouter" : caps.kind === "openai" ? "openai" : "custom",
            keyed: resolvedKey !== "",
            paid: resolvedKey !== "" && !isPrivateBackendHost(trimmedBase),
          },
        }
      : {};

  if (viaResponses) {
    try {
      const reply = await readResponsesReply(upstream, {
        onDelta: guardedDelta,
        onReasoningDelta: guardedReasoning,
        idleMs: timeoutMs,
        onIdleAbort: requestTimeout.abortNow,
        onChunk: noteJobProgress,
      });
      if ("failure" in reply) {
        return {
          error: Response.json(
            { error: "Backend request failed.", detail: reply.failure.slice(0, 300) },
            { status: 502 },
          ),
        };
      }
      if (speedWanted && !dropped.has("service_tier")) {
        noteSpeed(role, { model: resolvedModel, reported: reply.serviceTier ?? null });
      }
      const result: UpstreamResult = {
        message: reply.message,
        ...(reply.finishReason ? { finishReason: reply.finishReason } : {}),
        ...tagged(reply.usage ?? null),
      };
      return onDelta ? result : cutWholeReply(result, options);
    } catch (error) {
      if (error instanceof ReasoningBudgetError) return decided(await requestCustomMessageNow(baseUrl, model, apiKey, toldToDecide(messages), withoutThinking(options)));
      if (error instanceof ReasoningLoopError) {
        const again = afterReasoningLoop(options);
        return again ? requestCustomMessageNow(baseUrl, model, apiKey, messages, again) : repeatedStreamResult(new StreamRepetitionError(null), options);
      }
      if (error instanceof StreamRepetitionError) return repeatedStreamResult(error, options);
      return readFailure(error);
    }
  }

  if (onDelta && upstream.body) {
    // A Chat Completions stream: server-sent events whose "data:" lines each
    // carry one JSON chunk (a piece of the reply, of a tool call or of the
    // reasoning), up to "data: [DONE]".
    let streamUsage = null as TokenUsage | null;
    // llama-server's timings ride on the last chunk, which need not be the
    // one with the usage; merged in at the end.
    let streamTimings: Partial<TokenUsage> = {};
    let serviceTier = "";
    let said = "";
    const toolCalls: Array<StreamedToolCall | undefined> = [];
    let streamError = "";
    let finishReason = "";

    try {
      await forEachStreamLine(upstream, timeoutMs, requestTimeout.abortNow, (line) => {
        const parsed = eventData(line);
        if (parsed === undefined) {
          return;
        }
        const record = parsed as {
          choices?: Array<{
            delta?: { content?: unknown; tool_calls?: unknown; reasoning_content?: unknown; reasoning?: unknown };
            finish_reason?: unknown;
          }>;
          error?: { message?: string } | string;
          service_tier?: unknown;
          prompt_progress?: { cache?: unknown };
        };
        if (typeof record.prompt_progress?.cache === "number") {
          options.onPromptKept?.(record.prompt_progress.cache);
        }
        if (typeof record.service_tier === "string" && record.service_tier) {
          serviceTier = record.service_tier;
        }
        if (record.error) {
          streamError = typeof record.error === "string" ? record.error : record.error.message || "The backend reported a stream error.";
          return;
        }
        const reason = record.choices?.[0]?.finish_reason;
        if (typeof reason === "string" && reason) {
          finishReason = reason;
        }
        streamUsage = chatUsage(record) ?? streamUsage;
        streamTimings = { ...streamTimings, ...chatTimings(record) };
        const delta = record.choices?.[0]?.delta;
        // llama.cpp and DeepSeek name the reasoning reasoning_content;
        // OpenRouter and newer vLLM name it reasoning. One of them, so a
        // server that sends both is not read twice.
        const thought =
          typeof delta?.reasoning_content === "string"
            ? delta.reasoning_content
            : typeof delta?.reasoning === "string"
              ? delta.reasoning
              : "";
        if (thought) {
          guardedReasoning?.(thought);
        }
        if (typeof delta?.content === "string" && delta.content) {
          said += delta.content;
          guardedDelta?.(delta.content);
        }
        if (Array.isArray(delta?.tool_calls)) {
          const begun = toolCalls.map((call) => Boolean(call?.function.arguments));
          addToolCallPieces(toolCalls, delta.tool_calls);
          toolCalls.forEach((call, index) => {
            if (call?.function.arguments && !begun[index]) {
              options.onToolCall?.(call.function.name);
            }
          });
        }
      }, noteJobProgress);
    } catch (error) {
      if (error instanceof ReasoningBudgetError) return decided(await requestCustomMessageNow(baseUrl, model, apiKey, toldToDecide(messages), withoutThinking(options)));
      if (error instanceof ReasoningLoopError) {
        const again = afterReasoningLoop(options);
        return again ? requestCustomMessageNow(baseUrl, model, apiKey, messages, again) : repeatedStreamResult(new StreamRepetitionError(null), options);
      }
      if (error instanceof StreamRepetitionError) return repeatedStreamResult(error, options);
      return readFailure(error);
    }

    if (streamError) {
      // Asked again only while nothing of it reached the table: the parser
      // refuses at the point it stops following, and story text before that
      // point has already streamed.
      if (!options.unparsedRetried && UNPARSED_REPLY.test(streamError) && !said && !toolCalls.some(Boolean)) {
        return requestCustomMessageNow(baseUrl, model, apiKey, messages, unparsedRetry(options));
      }
      return failedResult(502, `${backendName} stream failed.`, streamError.slice(0, 300));
    }

    if (speedWanted && !dropped.has("service_tier")) {
      noteSpeed(role, { model: resolvedModel, reported: serviceTier || null });
    }
    return {
      message: streamedMessage(said, toolCalls.filter(Boolean)),
      ...(finishReason ? { finishReason } : {}),
      ...tagged(streamUsage ? { ...streamTimings, ...streamUsage } : null),
    };
  }

  let data: { choices?: Array<{ message?: UpstreamChatMessage; finish_reason?: unknown }>; service_tier?: unknown };
  try {
    const body = await readBody(upstream, MAX_BACKEND_BODY_BYTES);
    if (!body.complete) {
      throw new BackendRefusal("The backend's reply was far larger than any reply.");
    }
    data = JSON.parse(body.text) as typeof data;
  } catch {
    return {
      error: Response.json(
        { error: "The backend returned an unreadable response." },
        { status: 502 },
      ),
    };
  }

  const finishReason = data?.choices?.[0]?.finish_reason;
  if (speedWanted && !dropped.has("service_tier")) {
    noteSpeed(role, { model: resolvedModel, reported: typeof data?.service_tier === "string" ? data.service_tier : null });
  }
  return cutWholeReply(
    {
      message: data?.choices?.[0]?.message,
      ...(typeof finishReason === "string" && finishReason ? { finishReason } : {}),
      ...tagged(chatUsage(data)),
    },
    options,
  );
}

export function requestLocalMessage(
  requestedModel: string,
  messages: ChatMessage[],
  options: ChatRequestOptions & { omitThink?: boolean } = {},
): Promise<UpstreamResult> {
  const timeoutMs = resolveTextTimeoutMs(options.timeoutMs, "LOCAL_TEXT_TIMEOUT_MS", TEXT_TIMEOUT_MS.local);
  return withJobStage("waiting_model", timeoutMs + MODEL_STAGE_GRACE_MS, () =>
    requestLocalMessageNow(requestedModel, messages, options),
  );
}

async function requestLocalMessageNow(
  requestedModel: string,
  messages: ChatMessage[],
  options: ChatRequestOptions & { omitThink?: boolean } = {},
): Promise<UpstreamResult> {
  const { temperature, onDelta } = options;
  // A call that may only narrate (toolChoice "none") goes without its
  // tools: Ollama has no tool_choice, so a tool list sent with the forced
  // last call left the model free to call one anyway.
  const tools = options.toolChoice === "none" ? undefined : options.tools;
  // The call's own thinking request wins (the turn asks for it on the calls
  // that choose tools, as it does on every other backend); left unset,
  // thinking stays off: Gemma 4 is a hybrid reasoning model and without
  // this spends most of the token budget on a hidden channel before any
  // story text. A model with no thinking channel refuses the field, and the
  // retry sends none (omitThink).
  const think = options.omitThink ? null : options.thinking === true && !options.thinkingWhereHeld;
  const baseUrl = serverEnv("OLLAMA_BASE_URL", "http://127.0.0.1:11434").replace(/\/$/, "");
  // A blank setting runs the one chat model Ollama has, when it has exactly
  // one; the model's own window is learned before the prompt is packed.
  const model = requestedModel.trim() || (await soleListedModel({ provider: "local", baseUrl }));
  if (!model) {
    return {
      error: Response.json(
        { error: "No local model is set, and Ollama lists more than one. Pick the model in Admin > Text model defaults." },
        { status: 400 },
      ),
    };
  }
  await ollamaModelInfo(model, baseUrl);
  // The admin's per-role sampling, resolved as the custom backend resolves
  // it (src/lib/dm/sampling-logic.ts); Ollama takes every sampler field in
  // its options. A per-call temperature still wins, and an unconfigured
  // install keeps 0.9 where the resolver leaves the temperature unset.
  const globalSampling = getGlobalConfig().sampling;
  const role = options.role ?? "story";
  const sampling = resolveSampling({
    role,
    configured: {
      ...(role === "utility" ? globalSampling.utility : globalSampling.story),
      ...(temperature !== undefined ? { temperature } : {}),
    },
    profile: profileById(globalSampling.profile || "default"),
    allowLocalOnly: true,
    thinking: think === true,
  });
  const requestPayload: Record<string, unknown> = {
    model,
    messages: toOllamaMessages(messages),
    stream: Boolean(onDelta),
    // Thirty minutes loaded after each call, so the next turn finds the
    // model, and the prompt it has already read, still in memory.
    keep_alive: "30m",
    options: {
      ...sampling,
      temperature: sampling.temperature ?? 0.9,
      // Pinned as on the OpenAI-compatible path (requestCustomMessage): a
      // positive presence penalty suppresses tool calls, and Ollama's own
      // qwen3.5:9b ships with 1.5 in its parameters.
      presence_penalty: 0,
      num_predict: callOutputCap(localMaxOutputTokens(), options),
      num_ctx: localContextTokens(model),
    },
  };

  if (think !== null) {
    requestPayload.think = think;
  }

  if (tools?.length) {
    requestPayload.tools = tools;
  } else if (options.jsonSchema) {
    // Ollama's structured outputs: the schema itself is the format.
    requestPayload.format = options.jsonSchema.schema;
  }

  const timeoutMs = resolveTextTimeoutMs(options.timeoutMs, "LOCAL_TEXT_TIMEOUT_MS", TEXT_TIMEOUT_MS.local);
  const requestTimeout = createRequestTimeout(timeoutMs);
  const shown: StreamShown = { any: false };
  const guardedDelta = guardStreamDelta(onDelta, requestTimeout.cancel, shown);
  const guardedReasoning = guardReasoningDelta(Boolean(onDelta), requestTimeout.cancel, shown, reasoningCap(options, true));
  let upstream: Response;
  try {
    upstream = await fetchBackend(`${baseUrl}/api/chat`, jsonPost(requestPayload, requestTimeout.signal));
  } catch (error) {
    if (requestTimeout.stopped()) {
      return stoppedResult();
    }
    if (requestTimeout.timedOut()) {
      return failedResult(
        504,
        `The local model took longer than ${timeInWords(timeoutMs)} to answer. Ollama may still be working in the background; wait a moment, then retry, restart Ollama if your fans stay high, or lower LOCAL_TEXT_CONTEXT / LOCAL_TEXT_MAX_TOKENS.`,
      );
    }
    const failure = describeTransportFailure(error);
    return failedResult(
      502,
      `Could not reach Ollama at ${baseUrl}.${failure.reason ? ` ${failure.reason}` : ""} Start the Ollama app (or \`ollama serve\`), pull the model with \`ollama pull ${model}\`, or switch this chat to a custom backend (LM Studio, llama.cpp, OpenRouter, ...) in Text Model settings.`,
      `transport ${failure.code}`,
    );
  } finally {
    requestTimeout.clear();
  }

  if (!upstream.ok) {
    const text = await upstream.text();

    // Some local models lack a tool-call template; retry the turn without tools.
    if (tools?.length && /does not support tools/i.test(text)) {
      return requestLocalMessage(model, messages, { ...options, tools: undefined });
    }

    // An Ollama from before structured outputs takes only the word "json"
    // there and refuses a schema: the call goes again as it always went.
    if (requestPayload.format !== undefined && /format|schema/i.test(text.slice(0, 4000))) {
      return requestLocalMessage(model, messages, { ...options, jsonSchema: undefined });
    }

    // A model with no thinking channel refuses the think field: asked again
    // without one.
    if (think !== null && /does not support think/i.test(text)) {
      return requestLocalMessage(model, messages, { ...options, omitThink: true });
    }

    const missing = /not found/i.test(text) ? ` The model is not installed: run \`ollama pull ${model}\`.` : "";
    return failedResult(502, `Local model request failed (${upstream.status}).${missing}`, text.slice(0, 300));
  }

  if (onDelta && upstream.body) {
    // Ollama streams one JSON object a line: a piece of the reply's text in
    // each, and a tool call whole on the line that has it.
    let localUsage = null as TokenUsage | null;
    let said = "";
    const toolCalls: unknown[] = [];
    let streamError = "";
    let doneReason = "";

    try {
      await forEachStreamLine(upstream, timeoutMs, requestTimeout.abortNow, (line) => {
        const parsed = jsonOrNothing(line);
        if (parsed === undefined) {
          return;
        }
        const record = parsed as {
          message?: { content?: unknown; tool_calls?: unknown; thinking?: unknown };
          error?: unknown;
          done_reason?: unknown;
        };
        if (typeof record.done_reason === "string" && record.done_reason) {
          doneReason = record.done_reason;
        }
        if (record.error) {
          streamError = String(record.error);
          return;
        }
        if (typeof record.message?.thinking === "string" && record.message.thinking) {
          guardedReasoning?.(record.message.thinking);
        }
        if (typeof record.message?.content === "string" && record.message.content) {
          said += record.message.content;
          guardedDelta?.(record.message.content);
        }
        if (Array.isArray(record.message?.tool_calls)) {
          toolCalls.push(...record.message.tool_calls);
        }
        localUsage = ollamaUsage(record) ?? localUsage;
      }, noteJobProgress);
    } catch (error) {
      if (error instanceof ReasoningBudgetError) return decided(await requestLocalMessageNow(requestedModel, toldToDecide(messages), withoutThinking(options)));
      if (error instanceof ReasoningLoopError) {
        const again = afterReasoningLoop(options);
        return again ? requestLocalMessageNow(requestedModel, messages, again) : repeatedStreamResult(new StreamRepetitionError(null), options);
      }
      if (error instanceof StreamRepetitionError) return repeatedStreamResult(error, options);
      if (requestTimeout.stopped()) {
        return stoppedResult();
      }
      const stalled = requestTimeout.timedOut();
      return failedResult(
        stalled ? 504 : 502,
        stalled
          ? `The local model stalled for ${timeInWords(timeoutMs)} mid-passage. Ollama may still be working; wait a moment, then retry, or lower LOCAL_TEXT_CONTEXT / LOCAL_TEXT_MAX_TOKENS.`
          : "The local model stream was interrupted. Check that Ollama is still running and retry.",
      );
    }

    if (streamError) {
      return failedResult(502, "Local model stream failed.", streamError.slice(0, 300));
    }

    return {
      message: streamedMessage(said, toolCalls),
      ...(doneReason ? { finishReason: ollamaFinish(doneReason, toolCalls.length > 0) } : {}),
      ...(localUsage ? { usage: { ...localUsage, model, backend: "local" as const, keyed: false, paid: false } } : {}),
    };
  }

  let data: { message?: UpstreamChatMessage; done_reason?: unknown };
  try {
    data = (await upstream.json()) as typeof data;
  } catch {
    return {
      error: Response.json(
        { error: "The backend returned an unreadable response." },
        { status: 502 },
      ),
    };
  }
  const usage = ollamaUsage(data);
  const doneReason = typeof data?.done_reason === "string" ? data.done_reason : "";
  const wholeCalls = data?.message?.tool_calls;
  return cutWholeReply(
    {
      message: data?.message,
      ...(doneReason ? { finishReason: ollamaFinish(doneReason, Array.isArray(wholeCalls) && wholeCalls.length > 0) } : {}),
      ...(usage ? { usage: { ...usage, model, backend: "local" as const, keyed: false, paid: false } } : {}),
    },
    options,
  );
}

// Ollama's done_reason in the Chat Completions words the turn reads: a reply
// cut at num_predict is "length" either way (issue #120's empty-reply note).
function ollamaFinish(doneReason: string, calledTools: boolean): string {
  if (doneReason === "stop" && calledTools) {
    return "tool_calls";
  }
  return doneReason;
}
