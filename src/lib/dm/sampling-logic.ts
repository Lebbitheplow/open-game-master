// Per-role sampling: the story model and the utility model want different
// settings, and today both get one hardcoded default.
//
// The profile idea and the cloud-safe/local-only split come from
// NarrativeEngine-P's SamplingPanel and samplingProfiles
// (src/components/SamplingPanel.tsx, src/utils/samplingProfiles.ts, MIT,
// Copyright (c) 2026 Sagesheep). Most operators want a starting point rather
// than eight sliders, and sending a local-only parameter to a strict endpoint
// is an error rather than a no-op.
//
// One deliberate omission, and it is the important one. presence_penalty is
// NOT configurable here. model-client.ts pins it to 0 with a measured reason:
// a positive presence penalty over the long DM prompt suppresses the
// tool-call token sequence (2/5 versus 4/5 request_roll on llama-server with
// a preset of 1.5). Exposing it would let an operator silently break dice
// rolling while the prompt still looks fine, so the pin stays and this module
// does not offer it at any profile.
//
// Dependency-free so scripts/test-sampling.mjs can import it directly; the
// one import is the tool-route reader the backend probe shares.

import { toolRouteFromError } from "../../../scripts/lib/openai-tool-route.mjs";

export type SamplingRole = "story" | "utility";

// Parameters every OpenAI-compatible endpoint accepts.
export const CLOUD_SAFE_PARAMS = ["temperature", "top_p"] as const;
// Parameters local inference servers understand and strict cloud APIs reject.
export const LOCAL_ONLY_PARAMS = ["top_k", "min_p", "repeat_penalty"] as const;

// What a backend will actually accept in the request body.
//
// "OpenAI-compatible" covers two very different things: a local server that
// ignores fields it does not know, and OpenAI itself, which answers 400 for
// any unrecognised argument. ODM's payload grew around the former (llama.cpp
// with a Qwen preset), so the fields that make Qwen behave are exactly the
// fields that make OpenAI reject the turn.
//
// The values below are chosen so "local" and "openrouter" reproduce the
// hardcoded behaviour those two backends already had, byte for byte. Only the
// "openai" row is new. Keep it that way: a change to the local row changes
// what the default llama-server install receives.
export type EndpointKind = "openai" | "openrouter" | "trustedrouter" | "martllm" | "local";

export type EndpointCaps = {
  kind: EndpointKind;
  // top_k / min_p / repeat_penalty. Strict cloud APIs 400 on them.
  allowLocalOnlySamplers: boolean;
  // chat_template_kwargs, how ODM asks llama.cpp and vLLM for thinking mode.
  // A vendor API has no chat template to pass kwargs to.
  allowTemplateKwargs: boolean;
  // OpenAI's reasoning models removed max_tokens in favour of this one.
  maxTokensField: "max_tokens" | "max_completion_tokens";
  // ODM pins presence_penalty to 0 so a server-side preset cannot raise it
  // (a positive value suppresses tool calls over the long DM prompt). A
  // vendor API has no preset to override and 0 is already its default, so
  // sending it there buys nothing and costs a 400 on reasoning models.
  sendZeroPresencePenalty: boolean;
};

// Host, lowercased, or "" when the URL will not parse. Compared as a whole
// host rather than a substring so a path or query mentioning a vendor cannot
// be mistaken for that vendor's endpoint.
function hostOf(baseUrl: string): string {
  const raw = (baseUrl || "").trim();
  if (!raw) return "";
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

export function endpointKind(baseUrl: string): EndpointKind {
  const host = hostOf(baseUrl);
  if (hostMatches(host, "openai.com")) return "openai";
  if (hostMatches(host, "openrouter.ai")) return "openrouter";
  if (hostMatches(host, "trustedrouter.com")) return "trustedrouter";
  if (hostMatches(host, "martllm.com")) return "martllm";
  // Everything else is treated as a permissive server. That is the right
  // default for llama.cpp, LM Studio, vLLM, TabbyAPI, KoboldCpp and Ollama,
  // and a strict host ODM does not know by name is caught after the fact by
  // the unsupported-parameter retry in model-client.ts.
  return "local";
}

export function describeEndpoint(baseUrl: string): EndpointCaps {
  const kind = endpointKind(baseUrl);
  if (kind === "openai") {
    return {
      kind,
      allowLocalOnlySamplers: false,
      allowTemplateKwargs: false,
      maxTokensField: "max_completion_tokens",
      sendZeroPresencePenalty: false,
    };
  }
  if (kind === "openrouter" || kind === "trustedrouter" || kind === "martllm") {
    // Unchanged from the hardcoded `allowLocalOnly: !isOpenRouter`. All
    // three pass a call on to vendors that refuse the local-only samplers.
    return {
      kind,
      allowLocalOnlySamplers: false,
      allowTemplateKwargs: true,
      maxTokensField: "max_tokens",
      sendZeroPresencePenalty: true,
    };
  }
  return {
    kind,
    allowLocalOnlySamplers: true,
    allowTemplateKwargs: true,
    maxTokensField: "max_tokens",
    sendZeroPresencePenalty: true,
  };
}

// How OpenAI runs function tools for a model: on Chat Completions as ever,
// on Chat Completions with reasoning_effort "none", or on the Responses API,
// as the model's refusal says (issue #129). The reader lives in
// scripts/lib/openai-tool-route.mjs so the backend probe shares it.
export type OpenAiToolRoute = "chat" | "chat-no-reasoning" | "responses";
export { toolRouteFromError };

// Whether a 4xx with tools attached means "this server has no function
// calling", the one case the retry without tools in model-client.ts is for.
// OpenAI implements tools on every chat model, so a tool error there is
// never that; and any body naming reasoning_effort or /v1/responses is the
// GPT-6 refusal (issue #129), which a retry without tools would turn into a
// narrator running with no request_roll and no engines, in silence. Such a
// turn fails loudly instead. So does a chat template that threw while
// rendering the tools (llama.cpp's "While executing ...", vLLM's jinja2
// errors): the server has tools, and one of ours broke its template. heal's
// targets shipped with no items in 0.32.0, the gpt-oss template answered
// "Function is not a bool value", and this read it as no tools at all.
//
// So the reader names the texts that mean "no function calling" and nothing
// else. It used to match any "tool" or "function" in any error at any
// status, and nine refusals with other causes were read as no tools: Groq's
// tool_use_failed (one bad call), a description over OpenAI's 1,024
// characters, Gemini refusing a schema key or the order of the history's
// turns, an unanswered call in the history (OpenAI, Anthropic), Mistral's
// call-id rule, llama-server failing to parse an earlier call. Each was
// played as a turn with no tools that the table took for a normal one (gap
// sweep 2026-11-09). A server that answers some other way for no tools
// fails loudly, which is the safe direction. `status`, when known, keeps
// the read to the statuses a refusal of the request is sent with.
const NO_FUNCTION_CALLING = [
  // Ollama: "registry.ollama.ai/library/gemma3:12b does not support tools".
  /does not support (?:tools|tool use|tool calling|function calling|function tools)\b/i,
  // A model card's own wording: "tools are not supported", "function calling
  // is not enabled for this model".
  /\b(?:tools|tool use|tool calling|function calling)\s+(?:is|are)\s+not\s+(?:supported|enabled|available)\b/i,
  // OpenRouter, no provider of the model takes tools.
  /No endpoints found that support tool use/i,
  // vLLM started without a tool-call parser.
  /requires --enable-auto-tool-choice/i,
];
const TOOL_REFUSAL_STATUSES = new Set([400, 404, 422, 501]);

export function toolsUnsupportedByServer(kind: EndpointKind, body: string, status?: number): boolean {
  const text = (body || "").slice(0, 4000);
  if (kind === "openai") return false;
  if (status !== undefined && !TOOL_REFUSAL_STATUSES.has(status)) return false;
  if (toolRouteFromError(text) || /reasoning_effort/i.test(text)) return false;
  return NO_FUNCTION_CALLING.some((pattern) => pattern.test(text));
}

// llama-server started without --jinja answers a call with tools "tools
// param requires --jinja flag". The server can call tools; it was started
// without the switch that turns them on (docs/text-backends.md: '--jinja
// enables tool calling'). Retried without tools it would narrate with no
// request_roll and no engines, so the turn fails loudly with a line that
// names the flag for whoever runs the server (maintainer decision R13,
// /tmp/odm-gapstudy/WAVE1.md: "modelio-no-jinja-not-retried: fail loudly,
// with a message that names the --jinja flag").
export function toolsNeedJinjaFlag(body: string): boolean {
  return /requires --jinja\b/i.test((body || "").slice(0, 4000));
}

export const NO_JINJA_MESSAGE =
  "The llama.cpp server was started without --jinja, so it cannot call the GM's tools. Restart llama-server with --jinja added to its command line.";

// Body fields the unsupported-parameter retry may drop. Deliberately excludes
// tools and tool_choice: a backend that cannot do function calling is already
// handled by the retry-without-tools path, and dropping tool_choice alone
// would leave a tool-less model still holding 60 tool definitions.
const DROPPABLE_PARAMS = new Set([
  // The Fast tier (issue 255): a model or account without it answers 400
  // naming the field, and the call goes out again at standard speed, which
  // the admin panel then shows (src/lib/speed-status.ts).
  "service_tier",
  "temperature",
  "top_p",
  "top_k",
  "min_p",
  "repeat_penalty",
  "presence_penalty",
  "frequency_penalty",
  "max_tokens",
  "max_completion_tokens",
  "max_output_tokens",
  "chat_template_kwargs",
  // The cap on a call's thinking and the words that end it
  // (src/lib/model-client.ts): a server that knows neither ignores them,
  // one that validates its body names them.
  "reasoning_budget_tokens",
  "reasoning_budget_message",
  "stream_options",
  // Sent as "none" on the GPT-6 models whose tools need it; a model the
  // table is wrong about names it in its 400 and loses it here.
  "reasoning_effort",
  // The Responses API's encrypted reasoning, asked for on every call there
  // (src/lib/openai-responses.ts); a model without it names the field.
  "include",
  // Who the call is for (src/lib/usage/attribution-logic.ts): a strict
  // host that knows neither field still answers the turn.
  "user",
  "metadata",
  // The reply's JSON Schema (model-client.ts jsonSchema), on Chat
  // Completions and on the Responses route: a host or model without
  // structured outputs, or one that will not take this schema, answers the
  // call without it, and the caller's own parser still reads the reply.
  "response_format",
  "text",
]);

// Pulls the offending field name out of a 4xx body so the caller can drop it
// and retry. OpenAI names it in `error.param` for unsupported_parameter and
// unsupported_value, but leaves it null for an unrecognised argument and puts
// the name in the message instead, so both are read. An API that validates
// its body with zod (Venice) rejects every field it does not know in one
// issue, `{"issues":[{"code":"unrecognized_keys","keys":[...],"path":[]}]}`,
// and that is read too, for the request's own top level only: a key nested
// in a message is no body field to drop. Returns null unless the name is one
// ODM is willing to give up, which keeps a message that merely mentions
// "model" or "messages" from stripping the request.
export function unsupportedParamFromError(body: string): string | null {
  const text = (body || "").slice(0, 4000);
  if (!text) return null;

  const candidates: string[] = [];
  try {
    const parsed = JSON.parse(text) as { error?: { param?: unknown }; issues?: unknown; detail?: unknown; message?: unknown };
    if (typeof parsed?.error?.param === "string") {
      candidates.push(parsed.error.param);
    }
    // pydantic with extra fields forbidden (FastAPI servers, Mistral's API)
    // names each refused field in a detail entry of type extra_forbidden,
    // loc ["body", "<field>"]; Mistral wraps the list in message. Only a
    // body field of the request's own top level: a longer loc is a key
    // inside a message.
    const detail = Array.isArray(parsed?.detail)
      ? parsed.detail
      : parsed?.message && typeof parsed.message === "object" && Array.isArray((parsed.message as { detail?: unknown }).detail)
        ? ((parsed.message as { detail: unknown[] }).detail)
        : [];
    for (const entry of detail as Array<{ type?: unknown; loc?: unknown }>) {
      if (entry?.type !== "extra_forbidden" || !Array.isArray(entry.loc)) continue;
      if (entry.loc.length === 2 && entry.loc[0] === "body" && typeof entry.loc[1] === "string") {
        candidates.push(entry.loc[1]);
      }
    }
    if (Array.isArray(parsed?.issues)) {
      for (const issue of parsed.issues as Array<{ code?: unknown; keys?: unknown; path?: unknown }>) {
        if (issue?.code !== "unrecognized_keys" || !Array.isArray(issue.keys)) continue;
        if (Array.isArray(issue.path) && issue.path.length > 0) continue;
        for (const key of issue.keys) {
          if (typeof key === "string") candidates.push(key);
        }
      }
    }
  } catch {
    // Not JSON, or not the shape we expect. The message patterns still apply.
  }

  const patterns = [
    /Unrecognized request argument supplied:\s*([A-Za-z_][\w.]*)/i,
    /Unsupported parameter:\s*'([^']+)'/i,
    /Unsupported value:\s*'([^']+)'/i,
    /unknown field\s*[`'"]?([A-Za-z_][\w.]*)/i,
    /unexpected keyword argument\s*'([^']+)'/i,
    /Unrecognized key\(s\) in object:\s*'([^']+)'/i,
    // Gemini's OpenAI-compatible endpoint: 'Unknown name "presence_penalty":
    // Cannot find field.' A name followed by " at '...'" is a key inside a
    // tool's schema, no body field, and is left alone.
    /Unknown name \\?"([A-Za-z_][\w]*)\\?":\s*Cannot find field/i,
  ];
  for (const pattern of patterns) {
    const hit = text.match(pattern);
    if (hit?.[1]) candidates.push(hit[1]);
  }

  for (const candidate of candidates) {
    // A refusal that names a place inside the schema
    // ("response_format.json_schema.schema", "text.format.schema") gives up
    // the whole field: its leaf is no field of the request.
    if (candidate.startsWith("response_format.")) return "response_format";
    if (candidate.startsWith("text.format")) return "text";
    // Nested paths ("body.temperature") reduce to their leaf.
    const name = candidate.split(".").pop() ?? candidate;
    if (DROPPABLE_PARAMS.has(name)) return name;
    // A host that checks metadata as OpenAI defines it (string values
    // only) names the key inside it, "metadata.tags": the whole field goes.
    if (candidate.startsWith("metadata.")) return "metadata";
  }
  return null;
}

export type SamplingConfig = {
  temperature?: number;
  top_p?: number;
  top_k?: number;
  min_p?: number;
  repeat_penalty?: number;
};

// ODM's current behaviour, reproduced exactly so an unconfigured install
// changes nothing: model-client.ts uses 0.7 when thinking is on and 0.9 when
// it is off, per Qwen's guidance that thinking runs cooler.
export const STORY_TEMP_THINKING = 0.7;
export const STORY_TEMP_DEFAULT = 0.9;

export type ProfileId = "default" | "balanced" | "creative" | "precise";

export type Profile = {
  id: ProfileId;
  label: string;
  description: string;
  // Absent means "leave ODM's built-in behaviour alone", which is what keeps
  // the default a genuine no-op rather than a re-statement of the defaults.
  story?: SamplingConfig;
  utility?: SamplingConfig;
};

export const PROFILES: readonly Profile[] = [
  {
    id: "default",
    label: "ODM default",
    description:
      "Whatever the build ships with: 0.9 for narration, 0.7 when the model is thinking. Nothing is sent that is not already sent.",
  },
  {
    id: "balanced",
    label: "Balanced",
    description: "Slightly tighter narration, near-deterministic mechanical work.",
    story: { temperature: 0.85, top_p: 0.95 },
    utility: { temperature: 0.3, top_p: 0.9 },
  },
  {
    id: "creative",
    label: "Creative",
    description:
      "Looser, more surprising narration. Mechanical work stays tight, because JSON extraction does not benefit from imagination.",
    story: { temperature: 1.0, top_p: 0.98 },
    utility: { temperature: 0.3, top_p: 0.9 },
  },
  {
    id: "precise",
    label: "Precise",
    description:
      "Consistent, low-variance prose. Useful when a model wanders or repeats itself between turns.",
    story: { temperature: 0.6, top_p: 0.9 },
    utility: { temperature: 0.1, top_p: 0.85 },
  },
] as const;

export function profileById(id: string): Profile | undefined {
  return PROFILES.find((profile) => profile.id === id);
}

// Ranges are enforced here rather than at the boundary alone, so a value that
// slipped through an older config cannot reach a backend that would reject
// the whole request over it.
const LIMITS: Record<keyof SamplingConfig, { min: number; max: number }> = {
  temperature: { min: 0, max: 2 },
  top_p: { min: 0, max: 1 },
  top_k: { min: 0, max: 200 },
  min_p: { min: 0, max: 1 },
  repeat_penalty: { min: 0, max: 2 },
};

export function clampSampling(config: SamplingConfig): SamplingConfig {
  const out: SamplingConfig = {};
  for (const [key, value] of Object.entries(config) as Array<
    [keyof SamplingConfig, number | undefined]
  >) {
    const limit = LIMITS[key];
    // An unrecognised key is dropped rather than forwarded or thrown on. This
    // is the path presence_penalty takes when a stale config or a crafted
    // request tries to set it: it simply never reaches the payload.
    if (!limit || typeof value !== "number" || !Number.isFinite(value)) {
      continue;
    }
    out[key] = Math.max(limit.min, Math.min(limit.max, value));
  }
  return out;
}

// Strict endpoints reject unknown fields outright, so a local-only parameter
// must never be spread into a cloud request. `local` covers ODM's own local
// provider and any self-hosted OpenAI-compatible server the operator marks as
// such; everything else gets the cloud-safe set only.
export function filterForProvider(
  config: SamplingConfig,
  allowLocalOnly: boolean,
): SamplingConfig {
  const allowed = new Set<string>([
    ...CLOUD_SAFE_PARAMS,
    ...(allowLocalOnly ? LOCAL_ONLY_PARAMS : []),
  ]);
  const out: SamplingConfig = {};
  for (const [key, value] of Object.entries(config)) {
    if (allowed.has(key) && typeof value === "number") {
      out[key as keyof SamplingConfig] = value;
    }
  }
  return out;
}

export type ResolveInput = {
  role: SamplingRole;
  // The operator's saved per-role overrides, if any.
  configured?: SamplingConfig;
  // A named profile's contribution, applied under the overrides.
  profile?: Profile;
  allowLocalOnly: boolean;
  // Only meaningful for the story role: ODM runs thinking calls cooler.
  thinking?: boolean;
};

// Resolution order, narrowest first: an explicit per-role override beats the
// profile, which beats ODM's built-in default. The built-in default is only
// materialised for the story role, because that is the only one model-client
// currently special-cases.
export function resolveSampling(input: ResolveInput): SamplingConfig {
  const fromProfile = input.profile?.[input.role] ?? {};
  const merged: SamplingConfig = { ...fromProfile, ...(input.configured ?? {}) };
  const clamped = clampSampling(merged);

  if (clamped.temperature === undefined && input.role === "story") {
    clamped.temperature = input.thinking ? STORY_TEMP_THINKING : STORY_TEMP_DEFAULT;
  }
  return filterForProvider(clamped, input.allowLocalOnly);
}

// True when resolving would send exactly what ODM sends today, so callers can
// prove an unconfigured install is untouched.
export function isDefaultOnly(config: SamplingConfig | undefined): boolean {
  return !config || Object.keys(clampSampling(config)).length === 0;
}
