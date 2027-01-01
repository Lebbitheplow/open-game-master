import {
  customBackendIsPaid,
  localContextTokens,
  requestCustomMessage,
  requestLocalMessage,
  storyContextTokens,
  storyWindowAssumed,
  utilityEndpoint,
  utilityModelContextTokens,
  utilityWindowAssumed,
  type ChatMessage,
  type ChatRequestOptions,
  type UpstreamResult,
  probeCustomContextWindow,
  resolveCustomModel,
  endpointUnreachable,
  knownCustomModel,
} from "@/lib/model-client";
import { requestHarnessMessage } from "@/lib/harness/bridge";
import { harnessConfig, harnessContextTokens } from "@/lib/harness/status";
import { raceJobStop, withJobStage } from "@/lib/dm/job-control";
import { MODEL_STAGE_GRACE_MS } from "@/lib/dm/job-stage-logic";
import { paidAiAllowedForCampaign, paidAiAllowedNow, paidAiRefusalResponse } from "@/lib/shared-host";
import { storyConfigured } from "@/lib/capabilities";
import { recordUsage } from "@/lib/usage/ledger";
import { recordModelCall, type ModelCallOutcome } from "@/lib/usage/model-calls";
import { fitRequest, requestTokens, toolDefinitionTokens, type FitMessage } from "@/lib/dm/request-fit";
import { calibrationFor, noteRefusedInput, noteReportedInput } from "@/lib/dm/token-calibration";
import { measureRequestTokens, measureToolTokens, measuredToolTokens } from "@/lib/dm/tool-cost";
import { slotForOtherCall } from "@/lib/dm/prompt-snapshot";
import { sideOfWork } from "@/lib/dm/side-by-side";
import { asInteractive, waitForInteractive } from "@/lib/dm/inference-gate";
import { duringStorytellerCall, storytellerHost, waitForPictures } from "@/lib/gpu-share";
import { currentModelTask } from "@/lib/usage/task-scope";
import { afterFailure, afterSuccess, breakerOpen, CLOSED, type BreakerState } from "@/lib/dm/utility-breaker-logic";
import { endpointKind } from "@/lib/dm/sampling-logic";
import { STORY_WINDOW_NEEDS } from "@/lib/story-window";
import { extractReplyText } from "@/lib/story-prompt";
import type { StorySettings } from "@/lib/types";

// Every DM-side model call passes through here, which makes it the one place
// for what every call needs whatever it is for:
// - the shared-host bookkeeping (src/lib/shared-host.ts): the usage ledger,
//   written from what the backend reported, and the paid AI policy, which
//   refuses a keyed backend for a table that may not spend the host's key;
// - the request's size (src/lib/dm/request-fit.ts): fitted to the window the
//   model really has, with the reply capped to what the window leaves, or
//   refused before it is sent with the numbers that say why;
// - the measurements (src/lib/usage/model-calls.ts): one row per attempt;
// - interactive work ahead of upkeep on a shared backend
//   (src/lib/dm/inference-gate.ts);
// - the machine a storyteller shares with ComfyUI (src/lib/gpu-share.ts):
//   each call is counted while it runs, so a picture waits for it, and
//   upkeep waits for a picture being painted there. A turn's call never
//   waits.

// Options this module reads and the transports never see.
export type DmCallOptions = ChatRequestOptions & {
  // The least room the reply must keep; the call is refused under it.
  minOutputTokens?: number;
  // How the request may be fitted (src/lib/dm/request-fit.ts FitOptions):
  // the transcript lines inside it, where the call's own work begins, the
  // lines the turn's earlier calls left out, and the room a new drop leaves.
  fit?: { history?: { start: number; end: number }; protectFrom?: number; dropped?: number; headroomTokens?: number };
  // Upkeep that waits while a table's turn is calling the same backend.
  background?: boolean;
  // A helper call that never falls back to a paid storyteller: work a table
  // gets by itself on its own machine must not move to the host's bill when
  // that machine's helper stops answering (src/lib/dm/story-translation.ts).
  freeOnly?: boolean;
  // The next turn's own first call, sent ahead (src/lib/dm/turn-warmup.ts):
  // upkeep to another table's turn, but to a picture it is the turn, which
  // may be waiting on it. It does not wait for a picture, and a picture on a
  // card too small for both stops for it.
  turnAhead?: boolean;
};

// What the call was sized to, for the turn's Context panel.
export type CallSizing = {
  windowTokens: number;
  promptTokens: number;
  toolTokens: number;
  outputTokens: number;
  dropped: number;
  clipped: number;
  // The window is only assumed (the endpoint reports none) and the request
  // outgrew it: it went out uncapped, and outputTokens is 0.
  windowAssumed?: true;
};

export type DmCallResult = UpstreamResult & {
  sizing?: CallSizing;
  durationMs?: number;
  firstTokenMs?: number;
  // The reply is the second ask: the first came back empty with the tools
  // closed, and was asked again told so (TOOLS_CLOSED_NOTE).
  toolsClosedRetried?: true;
  // The backend refused the request as larger than its window, and that
  // raised the token estimate (token-calibration.ts noteRefusedInput): the
  // same request fitted again comes out smaller.
  recalibrated?: true;
};

// Sent after a call that may only write prose (toolChoice "none") came back
// with neither text nor a call. gpt-oss writes a tool call anyway when its
// rules ask for one, even with no tools offered, and llama-server drops it
// unseen: the reply is empty with finish "stop" (issue 1188, llama.cpp
// b12110, 0 of 8 narrated). Told the tools were closed, the same call
// narrated 20 of 20. Plain enough for every such call: a turn's last call and
// its rescue, a reroll, a continued scene, an expanded beat, an
// out-of-character answer, a recap.
export const TOOLS_CLOSED_NOTE =
  "[System] Tools are closed for this reply: nothing you call now will run, and a call you write is dropped unseen. Do not call anything; write your reply to the table in prose.";

// Whether a reply is that empty prose-only one. A reply cut at its cap is
// not: it ran out of room, and the same ask would again.
function emptyClosedReply(result: UpstreamResult, toolChoice: DmCallOptions["toolChoice"]): boolean {
  return (
    toolChoice === "none" &&
    !result.error &&
    result.finishReason !== "length" &&
    !extractReplyText(result.message?.content) &&
    !(Array.isArray(result.message?.tool_calls) && result.message.tool_calls.length)
  );
}

type Route = {
  provider: "harness" | "local" | "custom";
  // Who the backend is configured for: a utility call with no utility model
  // of its own runs on the story route.
  backendRole: "story" | "utility";
  model: string;
  baseUrl: string;
  apiKey: string;
  windowTokens: number;
  // The window is the stand-in for an endpoint that says nothing of its
  // own (model-client.ts storyWindowAssumed): fitted to as advice, never a
  // reason to refuse a call the server may well have room for.
  windowAssumed: boolean;
  // One backend, for calibration and the interactive gate.
  key: string;
};

const DEFAULT_MIN_OUTPUT = { story: 1_024, utility: 512 } as const;

function storyRoute(settings: StorySettings): Route {
  if (settings.textProvider === "harness") {
    return { provider: "harness", backendRole: "story", model: harnessConfig().model, baseUrl: "", apiKey: "", windowTokens: harnessContextTokens(), windowAssumed: false, key: "harness" };
  }
  if (settings.textProvider === "local") {
    return {
      provider: "local",
      backendRole: "story",
      model: settings.localTextModel,
      baseUrl: "",
      apiKey: "",
      windowTokens: storyContextTokens(settings),
      windowAssumed: false,
      key: `local|${settings.localTextModel}`,
    };
  }
  return {
    provider: "custom",
    backendRole: "story",
    model: settings.customModel,
    baseUrl: settings.customBaseUrl,
    apiKey: settings.customApiKey,
    windowTokens: storyContextTokens(settings),
    windowAssumed: storyWindowAssumed(settings),
    key: `custom|${(settings.customBaseUrl || "").trim()}|${settings.customModel}`,
  };
}

// The key the story route's calls are counted under (the inference gate,
// src/lib/dm/inference-gate.ts): background work on the same narrator reads
// it to give way to a turn.
export function storyRouteKey(settings: StorySettings): string {
  return storyRoute(settings).key;
}

// The utility model's own route, or null when the table has none and its
// utility work runs on the story route.
// Whether a table's utility calls go to an agent program: one named for
// them, or the storyteller's when the table names no utility model.
export function utilityOnAgentProgram(settings: StorySettings): boolean {
  return settings.utilityProvider === "harness" || (settings.textProvider === "harness" && !(settings.utilityModel ?? "").trim());
}

async function utilityRoute(settings: StorySettings): Promise<Route | null> {
  const model = (settings.utilityModel ?? "").trim();
  if (utilityOnAgentProgram(settings)) {
    const config = harnessConfig();
    return {
      provider: "harness",
      backendRole: "utility",
      model: config.utilityModel || config.model,
      baseUrl: "",
      apiKey: "",
      windowTokens: harnessContextTokens({ ...config, model: config.utilityModel || config.model }),
      windowAssumed: false,
      key: "harness|utility",
    };
  }
  if (!model) {
    return null;
  }
  if (settings.utilityProvider === "local") {
    return { provider: "local", backendRole: "utility", model, baseUrl: "", apiKey: "", windowTokens: localContextTokens(model), windowAssumed: false, key: `local|${model}` };
  }
  // Sized to the utility model's own window; a fallback to the story model
  // is fitted again to that one. With no address of its own it is on the
  // storyteller's server (utilityEndpoint).
  const { baseUrl, apiKey } = utilityEndpoint(settings);
  return {
    provider: "custom",
    backendRole: "utility",
    model,
    baseUrl,
    apiKey,
    windowTokens: await utilityModelContextTokens(settings),
    windowAssumed: utilityWindowAssumed(settings),
    key: `custom|${baseUrl}|${model}`,
  };
}

// Whether a table's helper calls land on the storyteller's own server on this
// machine or the LAN: no utility model named, or one served from the same
// address. Such a server answers one request at a time and keeps one prompt,
// so a helper call a player asks for by hand (src/lib/dm/suggest.ts) goes as
// upkeep there: counted as interactive it stopped the next turn's warm-up
// (src/lib/dm/turn-warmup.ts), and the turn read its whole prompt again.
export async function helperSharesLocalNarrator(settings: StorySettings): Promise<boolean> {
  const story = storyRoute(settings);
  if (story.provider === "harness") {
    return false;
  }
  const helper = await utilityRoute(settings);
  const shared = !helper || (helper.provider === story.provider && helper.baseUrl === story.baseUrl);
  return shared && (story.provider === "local" || endpointKind(story.baseUrl) === "local");
}

// What a table's helper calls cost its host: nothing on a server of their own
// (this machine, the LAN, an address that takes no key), money on a keyed
// public one or on the agent program, which runs on the admin's plan. "none"
// when nothing would answer: no model is set up, or the host keeps the paid
// ones from this table (src/lib/shared-host.ts).
export type HelperCost = "none" | "free" | "paid";

function routeIsPaid(route: Pick<Route, "provider" | "baseUrl" | "apiKey">): boolean {
  return route.provider === "harness" || (route.provider === "custom" && customBackendIsPaid(route.baseUrl, route.apiKey));
}

// Read without a pause, from the settings alone (utilityRoute also asks the
// model's window of its server): a page load reads the table around it.
export function helperCost(campaignId: string, settings: StorySettings): HelperCost {
  const own = Boolean((settings.utilityModel ?? "").trim());
  // A blank model is the server's (knownCustomModel), so a table that names
  // none has a storyteller all the same.
  const story = { ...settings, customModel: knownCustomModel(settings.customBaseUrl, settings.customModel) };
  if (!own && !utilityOnAgentProgram(settings) && !storyConfigured(story)) {
    return "none";
  }
  const paid = utilityOnAgentProgram(settings)
    ? true
    : own
      ? routeIsPaid({ provider: settings.utilityProvider === "local" ? "local" : "custom", ...utilityEndpoint(settings) })
      : routeIsPaid(storyRoute(settings));
  if (!paid) {
    return "free";
  }
  return paidAiAllowedForCampaign(campaignId) ? "paid" : "none";
}

function capacityResponse(route: Route, reason: string): Response {
  const where =
    route.provider === "local"
      ? "LOCAL_TEXT_CONTEXT, or the model's own context length in Ollama"
      : "OPENAI_COMPAT_CONTEXT and the server's own context setting (llama-server -c)";
  return Response.json(
    {
      error: `The ${route.backendRole === "utility" ? "utility" : "story"} model's context window is too small for this request. ${reason} Raise the window (${where}) or choose a model with a larger one.${route.backendRole === "utility" ? "" : ` ${STORY_WINDOW_NEEDS}`}`,
      code: "context_capacity",
    },
    { status: 413 },
  );
}

// The host's own paid-AI refusal (src/lib/shared-host.ts), told apart from
// a backend's 403 (a wrong key), which is an ordinary failure.
const POLICY_REFUSAL = Symbol("policyRefusal");

function outcomeOf(result: UpstreamResult): ModelCallOutcome {
  if (!result.error) {
    return "ok";
  }
  if ((result as { [POLICY_REFUSAL]?: boolean })[POLICY_REFUSAL]) {
    return "refused";
  }
  if (result.error.status === 499) {
    return "stopped";
  }
  if (result.error.status === 413) {
    return "capacity";
  }
  return "error";
}

// An agent program's reply, as a stage of the DM job it runs in. The program
// cannot be aborted mid-reply, so a stopped job stops waiting on it; the
// turn's own cleanup ends the program (releaseHarnessConversation).
function harnessCall(
  messages: ChatMessage[],
  options: ChatRequestOptions,
  context: Parameters<typeof requestHarnessMessage>[2],
): Promise<UpstreamResult> {
  const timeoutMs = options.timeoutMs ?? harnessConfig().turnTimeoutSec * 1_000;
  return withJobStage("waiting_model", timeoutMs + MODEL_STAGE_GRACE_MS, () =>
    raceJobStop(requestHarnessMessage(messages, options, context), (reason) => ({
      error: Response.json({ error: reason, code: "stopped" }, { status: 499 }),
    })),
  );
}

function paidAndRefused(baseUrl: string, apiKey: string): boolean {
  return customBackendIsPaid(baseUrl, apiKey) && !paidAiAllowedNow();
}

function send(route: Route, messages: ChatMessage[], options: ChatRequestOptions): Promise<UpstreamResult> {
  if (route.provider === "harness") {
    return harnessCall(
      messages,
      options,
      route.backendRole === "utility"
        ? { role: "utility" }
        : {
            role: "story",
            campaignId: options.harness?.campaignId,
            catalogue: options.harness?.catalogue,
            turn: options.harness?.turn,
            conversation: options.harness?.conversation,
          },
    );
  }
  if (route.provider === "local") {
    return requestLocalMessage(route.model, messages, { ...options, role: route.backendRole });
  }
  if (paidAndRefused(route.baseUrl, route.apiKey)) {
    return Promise.resolve({ error: paidAiRefusalResponse(route.backendRole), [POLICY_REFUSAL]: true } as UpstreamResult);
  }
  return requestCustomMessage(route.baseUrl, route.model, route.apiKey, messages, { ...options, role: route.backendRole });
}

// A request estimated at this share of its budget or more is counted by the
// server itself before it is fitted (when the server can).
const NEAR_BUDGET = 0.9;

// One attempt on one route: sized, gated, sent, measured.
async function attempt(
  route: Route,
  ledgerRole: "story" | "utility",
  messages: ChatMessage[],
  options: DmCallOptions,
  fallback: string | null,
): Promise<DmCallResult> {
  const scope = currentModelTask();
  const task = options.meta?.task ?? scope?.task ?? ledgerRole;
  const calibration = calibrationFor(route.key);
  // The backend's /props, once per route (cached in model-client): the
  // first calls of a process (a campaign's setup, the first turn after a
  // restart) otherwise go out before the template's reasoning knob is
  // known, without the effort the later calls carry, and on a local
  // narrator that is a different prompt start and a whole prompt read again.
  // Asked under the name the server runs the model by, which is where the
  // call reads the knob: a table that names no model had it filed under the
  // blank name and never got the effort (resolveCustomModel).
  // Only a server on this machine or the LAN has a /props to ask.
  let served = route.model;
  if (route.provider === "custom" && endpointKind(route.baseUrl) === "local") {
    served = (await resolveCustomModel(route.baseUrl, route.model, route.apiKey)).id || route.model;
    await probeCustomContextWindow(route.baseUrl, route.apiKey, served);
  }
  // The tools as the server itself counts them, where it can
  // (src/lib/dm/tool-cost.ts): its template decides their size, and the
  // estimate of their JSON ran 8,000 tokens high on the full set. Null keeps
  // the estimate, as every backend that cannot be asked does.
  const countedTools = route.provider === "custom" ? await measureToolTokens({ baseUrl: route.baseUrl, apiKey: route.apiKey, model: served }, options.tools) : null;
  const toolTokens = countedTools ?? toolDefinitionTokens(options.tools);
  // The tools in a sizing shown to the table: counted, or the estimate as
  // the fit scales it.
  const sizedToolTokens = countedTools ?? Math.ceil(toolTokens * calibration);
  let sent = messages;
  let sizing: CallSizing | undefined;
  // A request that comes near its budget, on a server that counts, is
  // counted exactly before anything is dropped or refused for size: the
  // learned ratio is only an estimate, and a request cut or refused by a
  // wrong one loses story for nothing. One render and one count, and none for
  // a request clearly under budget. What the server then counts is the
  // ratio this request is fitted by; if it is wrong anyway the server's own
  // refusal is handled below as ever.
  let exactCalibration: number | undefined;
  if (route.provider === "custom") {
    const minOutput = Math.min(options.minOutputTokens ?? DEFAULT_MIN_OUTPUT[ledgerRole], Math.floor(route.windowTokens / 2));
    const budget = route.windowTokens - minOutput;
    const plain = requestTokens(messages as FitMessage[], countedTools === null ? options.tools : undefined);
    const estimated = Math.ceil(plain * calibration) + (countedTools ?? 0);
    if (estimated >= budget * NEAR_BUDGET) {
      const exact = await measureRequestTokens({ baseUrl: route.baseUrl, apiKey: route.apiKey, model: served }, messages, options.tools);
      const exactMessages = exact === null ? null : exact - (countedTools ?? 0);
      if (exactMessages !== null && exactMessages > 0) {
        exactCalibration = exactMessages / plain;
        // What the server counted is a real report, for the next requests too.
        noteReportedInput(route.key, plain, exactMessages);
      }
    }
  }
  // An agent program keeps its own context (its CLI compacts it), so it is
  // measured but not fitted.
  if (route.provider !== "harness") {
    const fitFor = (minOutputTokens: number) => fitRequest(messages as FitMessage[], {
      windowTokens: route.windowTokens,
      tools: options.tools,
      minOutputTokens: Math.min(minOutputTokens, Math.floor(route.windowTokens / 2)),
      maxOutputTokens: options.maxOutputTokens ?? Number.MAX_SAFE_INTEGER,
      history: options.fit?.history,
      protectFrom: options.fit?.protectFrom,
      alreadyDropped: options.fit?.dropped,
      dropHeadroomTokens: options.fit?.headroomTokens,
      calibration: exactCalibration ?? calibration,
      ...(exactCalibration !== undefined ? { calibrationIsExact: true } : {}),
      ...(countedTools !== null ? { toolTokens: countedTools } : {}),
    });
    // The room a turn asks for its reply is what it would like to keep
    // (turn-fit.ts turnMinOutputTokens). A busy fight whose prompt alone goes
    // past it still has room to be answered in, and a shorter reply beats
    // none: it is refused only under the least any call of its role keeps.
    const wished = options.minOutputTokens ?? DEFAULT_MIN_OUTPUT[ledgerRole];
    const first = fitFor(wished);
    const fit = first.ok || wished <= DEFAULT_MIN_OUTPUT[ledgerRole] ? first : fitFor(DEFAULT_MIN_OUTPUT[ledgerRole]);
    if (!fit.ok && route.windowAssumed) {
      // Only a guess at the window: send what fitting made of it, uncapped,
      // as before any of this was measured. A server that really is this
      // small refuses it, and that refusal teaches the real window
      // (model-client.ts contextOverflowWindow).
      // A server that did not answer the probe at all has a window nobody
      // asked yet: telling the operator to set one by hand was the wrong
      // advice for an app whose own llama-server was still starting (#925).
      const why = route.provider === "custom" && endpointUnreachable(route.baseUrl, route.model)
        ? "The window is assumed because the server did not answer when asked for it (it may still be starting), so the request goes out anyway."
        : "The window is assumed (the endpoint reports none), so the request goes out anyway; set OPENAI_COMPAT_CONTEXT to the server's real window.";
      console.warn(`[model] ${task}: ${fit.reason} ${why}`);
      sent = fit.messages as ChatMessage[];
      sizing = {
        windowTokens: route.windowTokens,
        promptTokens: fit.promptTokens,
        toolTokens: sizedToolTokens,
        outputTokens: 0,
        dropped: fit.dropped,
        clipped: fit.clipped,
        windowAssumed: true,
      };
    } else if (!fit.ok) {
      console.warn(`[model] ${task}: ${fit.reason}`);
      recordModelCall({
        task,
        role: ledgerRole,
        backend: route.provider,
        model: route.model,
        turnId: options.meta?.turnId,
        callIndex: options.meta?.callIndex,
        windowTokens: route.windowTokens,
        plannedInputTokens: fit.promptTokens,
        toolCount: options.tools?.length ?? 0,
        toolTokens,
        fitDropped: fit.dropped,
        fitClipped: fit.clipped,
        durationMs: 0,
        outcome: "capacity",
        fallback,
      });
      return { error: capacityResponse(route, fit.reason) };
    }
    if (fit.ok && (fit.dropped || fit.clipped)) {
      console.warn(
        `[model] ${task}: fitted to the ${route.windowTokens}-token window (${fit.dropped} older line(s) left out, ${fit.clipped} cut short); the reply may run to ${fit.outputTokens} tokens`,
      );
    }
    if (fit.ok) {
      sent = fit.messages as ChatMessage[];
      sizing = {
        windowTokens: route.windowTokens,
        promptTokens: fit.promptTokens,
        toolTokens: sizedToolTokens,
        outputTokens: fit.outputTokens,
        dropped: fit.dropped,
        clipped: fit.clipped,
      };
    }
  }

  const started = Date.now();
  let firstTokenAt = 0;
  const onDelta = options.onDelta
    ? (text: string) => {
        if (!firstTokenAt && text) firstTokenAt = Date.now();
        options.onDelta?.(text);
      }
    : undefined;
  const { minOutputTokens: _min, fit: _fit, background: asked, turnAhead, ...transport } = options;
  const background = asked ?? scope?.background ?? false;
  const upkeep = background && !turnAhead;
  const host = storytellerHost(route);
  void _min;
  void _fit;
  // A model whose template thinks by effort and has no thinking switch
  // (gpt-oss) is asked for "low" on every call, story and utility alike
  // (model-client's reasoningEffort). One value for every call keeps the
  // prompt's first tokens the same, so the narrator's cache holds across a
  // turn; the server's own budget still caps what "low" writes. Measured on
  // a BC-250 (2026-10-25): the default effort thought up to the 1,024-token
  // budget on calls that only narrate, about 12 seconds each.
  const leastThought = { reasoningEffort: "low" as const };
  // A narrator that keeps prompt snapshots gives its tables' turns a slot of
  // their own (src/lib/dm/prompt-snapshot.ts). A call that names none goes
  // to the slot holding its first message (a turn's rescue, the guard's
  // rewrite), or to the helper slot: the claims reader landing on the turn's
  // slot threw the turn's prompt away.
  const slot =
    route.provider !== "custom" || options.slot !== undefined
      ? options.slot
      : slotForOtherCall({ baseUrl: route.baseUrl, model: served, apiKey: route.apiKey }, messages[0]?.content, options.tools, sideOfWork());
  const call = () =>
    send(route, sent, {
      ...transport,
      ...leastThought,
      ...(slot !== undefined ? { slot } : {}),
      onDelta,
      ...(sizing && !sizing.windowAssumed ? { maxOutputTokens: sizing.outputTokens } : {}),
    });
  let waited = 0;
  if (background) {
    waited = await waitForInteractive(route.key);
  }
  if (upkeep) {
    waited += await waitForPictures(host);
  }
  const counted = () => duringStorytellerCall(host, !upkeep, call);
  const result = background ? await counted() : await asInteractive(route.key, counted);
  const durationMs = Date.now() - started - waited;
  const firstTokenMs = firstTokenAt ? firstTokenAt - started - waited : undefined;

  if (result.usage) {
    recordUsage({
      kind: result.usage.backend === "harness" ? "agent" : "text",
      role: ledgerRole,
      backend: result.usage.backend,
      model: result.usage.model,
      paid: result.usage.paid,
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      cachedInputTokens: result.usage.cachedInputTokens,
      reasoningTokens: result.usage.reasoningTokens,
      durationMs,
    });
    // What the backend counted against what was estimated for the same
    // request, before calibration scaled it. Tools the server counted are
    // no estimate: they come off both sides, and what is compared is the
    // messages alone, which is all the calibration then scales.
    if (route.provider !== "harness" && result.usage.inputTokens) {
      noteReportedInput(route.key, requestTokens(sent as FitMessage[], countedTools === null ? options.tools : undefined), result.usage.inputTokens - (countedTools ?? 0), {
        partialReport: route.provider === "local",
      });
    }
  }
  // A request the backend refused as larger than the window it was fitted
  // to: the estimate ran under the server's own count. Taught from that
  // count when the refusal carries one, else a step, and only when the
  // refusal did not name a smaller window (then the window was wrong, not
  // the estimate, and the refit to it is the answer).
  const refused = route.provider === "harness" ? undefined : result.overflow;
  const recalibrated =
    refused !== undefined &&
    (refused.promptTokens !== null || (refused.window !== null && refused.window >= route.windowTokens)) &&
    noteRefusedInput(
      route.key,
      requestTokens(sent as FitMessage[], countedTools === null ? options.tools : undefined),
      refused.promptTokens === null ? null : refused.promptTokens - (countedTools ?? 0),
    ) > calibration;
  recordModelCall({
    task,
    role: ledgerRole,
    backend: result.usage?.backend ?? route.provider,
    model: result.usage?.model ?? route.model,
    turnId: options.meta?.turnId,
    callIndex: options.meta?.callIndex,
    windowTokens: route.windowTokens,
    plannedInputTokens: sizing?.promptTokens ?? requestTokens(sent as FitMessage[], options.tools, countedTools ?? undefined),
    inputTokens: result.usage?.inputTokens,
    cachedInputTokens: result.usage?.cachedInputTokens,
    cacheWriteTokens: result.usage?.cacheWriteTokens,
    outputTokens: result.usage?.outputTokens,
    reasoningTokens: result.usage?.reasoningTokens,
    maxOutputTokens: sizing?.windowAssumed ? undefined : sizing?.outputTokens,
    toolCount: options.tools?.length ?? 0,
    toolTokens,
    fitDropped: sizing?.dropped,
    fitClipped: sizing?.clipped,
    durationMs,
    firstTokenMs,
    promptMs: result.usage?.promptMs,
    generateMs: result.usage?.generateMs,
    loadMs: result.usage?.loadMs,
    finishReason: result.finishReason,
    outcome: outcomeOf(result),
    fallback,
  });
  return { ...result, ...(sizing ? { sizing } : {}), durationMs, ...(firstTokenMs !== undefined ? { firstTokenMs } : {}), ...(recalibrated ? { recalibrated: true } : {}) };
}

// Whether a story call would fit its window as it stands, without sending
// it: the compact profile asks before choosing how many tools to offer
// (src/lib/dm/turn.ts). An agent program, or a window only assumed, always
// answers yes, as the call itself would go.
export function fitsStoryWindow(settings: StorySettings, messages: ChatMessage[], options: DmCallOptions): boolean {
  const route = storyRoute(settings);
  if (route.provider === "harness" || route.windowAssumed) {
    return true;
  }
  const counted =
    route.provider === "custom"
      ? measuredToolTokens({ baseUrl: route.baseUrl, apiKey: route.apiKey, model: knownCustomModel(route.baseUrl, route.model) }, options.tools)
      : null;
  return fitRequest(messages as FitMessage[], {
    windowTokens: route.windowTokens,
    tools: options.tools,
    minOutputTokens: Math.min(options.minOutputTokens ?? DEFAULT_MIN_OUTPUT.story, Math.floor(route.windowTokens / 2)),
    maxOutputTokens: options.maxOutputTokens ?? Number.MAX_SAFE_INTEGER,
    history: options.fit?.history,
    protectFrom: options.fit?.protectFrom,
    alreadyDropped: options.fit?.dropped,
    dropHeadroomTokens: options.fit?.headroomTokens,
    calibration: calibrationFor(route.key),
    // As the call itself would be sized: by the server's count of the tools
    // where it has given one.
    ...(counted !== null ? { toolTokens: counted } : {}),
  }).ok;
}

// Routes a DM-side model call through the campaign's configured provider.
export async function requestDmMessage(
  settings: StorySettings,
  messages: ChatMessage[],
  options: DmCallOptions,
): Promise<DmCallResult> {
  const result = await requestStoryOnce(settings, messages, options);
  // An agent program is not a template a server parses, so nothing of its
  // reply is dropped; its empty reply is its answer.
  if (!emptyClosedReply(result, options.toolChoice) || storyRoute(settings).provider === "harness") {
    return result;
  }
  // Asked once more with the note last, so the prompt's cache holds. The
  // first reply streamed nothing, so nothing of it reached the table.
  console.warn(`[model] ${options.meta?.task ?? "story"}: an empty reply with the tools closed; asked again, told they are closed`);
  const again = await requestStoryOnce(settings, [...messages, { role: "user", content: TOOLS_CLOSED_NOTE }], options);
  return again.error ? again : { ...again, toolsClosedRetried: true };
}

async function requestStoryOnce(
  settings: StorySettings,
  messages: ChatMessage[],
  options: DmCallOptions,
): Promise<DmCallResult> {
  // The agent policy (src/lib/harness/policy.ts) answers for the agent
  // program, inside the bridge.
  const route = storyRoute(settings);
  const result = await attempt(route, "story", messages, options, null);
  // A server that refused the request as too big for it and named its real
  // window (model-client.ts contextOverflowWindow) gets the request once
  // more, fitted to that window.
  if (result.error?.status === 413 && route.provider !== "harness") {
    const learned = storyRoute(settings);
    if (learned.windowTokens < route.windowTokens || (route.windowAssumed && !learned.windowAssumed)) {
      return attempt(learned, "story", messages, options, `refitted to the ${learned.windowTokens}-token window the backend reported`);
    }
    // The window was right and the estimate was not: fitted once more by
    // what the refusal taught. A second refusal is the answer, and the
    // table's Retry starts from what both taught.
    if (result.recalibrated) {
      return attempt(learned, "story", messages, options, "refitted to the backend's own count of the request");
    }
  }
  return result;
}

// Per utility backend: whether it has been failing (utility-breaker-logic.ts).
declare global {
  var __odmUtilityBreakers: Map<string, BreakerState> | undefined;
}
function breakers(): Map<string, BreakerState> {
  return (globalThis.__odmUtilityBreakers ??= new Map<string, BreakerState>());
}

// Mechanical, non-narration work: history compaction, chapter summaries and
// fact extraction, world-arc ticks, lore checks, Ask answers. None of it is
// read as prose, so it runs happily on a small model while the story model
// keeps its weights and prompt cache resident.
//
// Entirely optional. With no utilityModel configured this runs on the story
// route (recorded as utility work), and a configured-but-unreachable utility
// model falls back to the story model rather than failing the job: a wrong
// model name in settings must never cost a table its chapter summary. A
// utility model that keeps failing is skipped for a while, and work too big
// for its window goes to the story model when that one has room.
export async function requestUtilityMessage(
  settings: StorySettings,
  messages: ChatMessage[],
  { freeOnly, ...options }: DmCallOptions,
): Promise<DmCallResult> {
  const route = await utilityRoute(settings);
  const story = storyRoute(settings);
  if (!route) {
    return attempt(story, "utility", messages, options, null);
  }
  if (route.provider === "harness") {
    return attempt(route, "utility", messages, options, null);
  }
  if (freeOnly && routeIsPaid(story)) {
    return attempt(route, "utility", messages, options, null);
  }
  const state = breakers().get(route.key) ?? CLOSED;
  if (breakerOpen(state, Date.now())) {
    return attempt(story, "utility", messages, options, `utility model "${route.model}" skipped after repeated failures`);
  }
  const result = await attempt(route, "utility", messages, options, null);
  if (!result.error) {
    breakers().set(route.key, afterSuccess());
    return result;
  }
  const outcome = outcomeOf(result);
  if (outcome === "stopped") {
    return result;
  }
  if (outcome === "capacity") {
    return attempt(story, "utility", messages, options, `too big for the utility model "${route.model}"'s window`);
  }
  if (outcome === "refused") {
    return attempt(story, "utility", messages, options, `the host's paid AI policy refused the utility model "${route.model}"`);
  }
  breakers().set(route.key, afterFailure(state, Date.now()));
  console.error(`[model] utility model "${route.model}" failed; retrying on the story model`, result.error);
  return attempt(story, "utility", messages, options, `utility model "${route.model}" failed (${result.error.status})`);
}
