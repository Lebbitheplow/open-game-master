// The last step before any model call: does the whole request fit the
// window the model actually has? Messages, tool definitions and the framing a
// chat template adds are all counted, and the reply keeps the room it needs.
// What does not fit is fitted here, in a fixed order, or the call is refused
// with the numbers that say why, before the backend truncates the prompt in
// silence (docs/agent-context-efficiency-audit-2026-10-17.md F01, F04).
//
// The order, least loss first:
// 1. drop the oldest history lines (a summary or recall_story covers them).
//    Lines an earlier call of the same turn dropped are dropped again first,
//    and a call that has to drop more drops down to a lower mark, so the
//    transcript starts on one line for the whole turn (alreadyDropped,
//    dropHeadroomTokens);
// 2. clip the newest history line at its middle, keeping both ends, so a
//    long move keeps the question it ends on;
// 3. shrink the long fields of tool results older than the latest call (the
//    numbers stay, the prose around them is cut);
// 4. clip the longest message that is not the system prompt (utility work,
//    where one message carries the whole input).
// The system prompt is never cut: it holds the rules, the safety lines and
// the engine boundary, and a request that cannot carry them whole is refused.
//
// Dependency-free apart from pure helpers, so scripts/test-request-fit.mjs
// can drive it directly.

import { estimateTokens } from "./context-budget.ts";
import { clipKeepingEnds } from "./ask-logic.ts";

export type FitMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: unknown;
  tool_calls?: unknown;
  tool_call_id?: string;
  provider_items?: unknown;
};

// Role markers and separators a chat template wraps around each message,
// which the character count cannot see.
export const MESSAGE_FRAMING_TOKENS = 6;
// The template's own header and the tool section's preamble.
export const REQUEST_FRAMING_TOKENS = 64;
// The least a clipped history line keeps, in characters: under this a move
// says nothing usable.
const MIN_CLIPPED_LINE_CHARS = 1_200;
// A tool result's string fields past this are cut to their ends.
const TOOL_FIELD_MAX_CHARS = 400;
const TOOL_ARRAY_MAX_ITEMS = 12;

export function contentText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part === "object" && (part as { type?: string }).type === "text" ? String((part as { text?: unknown }).text ?? "") : ""))
      .join("\n\n");
  }
  return "";
}

// An image part costs the backend far more than its URL; a flat charge
// keeps a portrait from passing as a few hundred characters of base64.
const IMAGE_PART_TOKENS = 800;

function imageParts(content: unknown): number {
  return Array.isArray(content)
    ? content.filter((part) => part && typeof part === "object" && (part as { type?: string }).type === "image_url").length
    : 0;
}

export function messageTokens(message: FitMessage): number {
  return (
    estimateTokens(contentText(message.content)) +
    imageParts(message.content) * IMAGE_PART_TOKENS +
    (message.tool_calls ? estimateTokens(JSON.stringify(message.tool_calls)) : 0) +
    (message.provider_items ? estimateTokens(JSON.stringify(message.provider_items)) : 0) +
    MESSAGE_FRAMING_TOKENS
  );
}

export function toolDefinitionTokens(tools: readonly unknown[] | undefined): number {
  return tools?.length ? estimateTokens(JSON.stringify(tools)) : 0;
}

// `toolTokens`: what the tools cost when the backend itself counted them
// (src/lib/dm/tool-cost.ts), in place of the estimate of their JSON.
export function requestTokens(messages: readonly FitMessage[], tools?: readonly unknown[], toolTokens?: number): number {
  return messages.reduce((sum, message) => sum + messageTokens(message), 0) + (toolTokens ?? toolDefinitionTokens(tools)) + REQUEST_FRAMING_TOKENS;
}

export type FitOptions = {
  // The model's whole context window.
  windowTokens: number;
  tools?: readonly unknown[];
  // The least room the reply must keep; under this the call is refused.
  minOutputTokens: number;
  // The most the call asks for; the reply cap sent is the smaller of this
  // and what the window leaves.
  maxOutputTokens: number;
  // The transcript lines inside the messages, [start, end): the oldest may be
  // dropped, the newest is clipped instead. Absent for a request with no
  // transcript of its own (utility work).
  history?: { start: number; end: number };
  // Messages at or after this index are this call's own work (the turn's tool
  // calls and their results): never dropped, and only the results before the
  // latest call are shrunk.
  protectFrom?: number;
  // Above 1 when the backend has reported more tokens than the estimate
  // counted (src/lib/dm/token-calibration.ts); the estimate is scaled by it.
  calibration?: number;
  // The calibration is the backend's own exact count of this very request,
  // not a learned ratio: it may be under 1 (the estimate ran high).
  calibrationIsExact?: boolean;
  // What `tools` cost by the backend's own count (src/lib/dm/tool-cost.ts):
  // taken as it stands, never scaled, since it is no estimate. Absent, the
  // tools are estimated from their JSON and scaled like the messages.
  toolTokens?: number;
  // The transcript lines an earlier call of the same turn left out: left out
  // again whatever the request now costs. A turn's calls each grow the
  // conversation, and a cut that moved by a line on each one had the server
  // read the whole kept transcript again every call (audit 2026-12-06, D7).
  alreadyDropped?: number;
  // The room a call that has to drop more leaves under the reply's reserve,
  // so the turn's later calls fit behind the same cut. Room to spare, never
  // a requirement: no call is refused or clipped for it.
  dropHeadroomTokens?: number;
};

export type FitReport = {
  promptTokens: number;
  // Transcript lines left out to fit.
  dropped: number;
  // Messages cut short to fit.
  clipped: number;
};

export type FitResult =
  | (FitReport & { ok: true; messages: FitMessage[]; outputTokens: number })
  | (FitReport & {
      ok: false;
      // As far as fitting got: what a caller sends when the window is only
      // an assumption (src/lib/dm/model.ts).
      messages: FitMessage[];
      needTokens: number;
      windowTokens: number;
      reason: string;
    });

function scaled(tokens: number, calibration: number): number {
  return Math.ceil(tokens * calibration);
}

// A tool result read by the model: the long strings cut to their ends, long
// lists to their first entries. Numbers, booleans and ids are untouched, so
// what the engine resolved is still exactly what the model reads.
export function shrinkToolResult(content: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return clipKeepingEnds(content, TOOL_FIELD_MAX_CHARS * 3, TOOL_FIELD_MAX_CHARS, gap);
  }
  const shrink = (value: unknown): unknown => {
    if (typeof value === "string") {
      return value.length > TOOL_FIELD_MAX_CHARS
        ? clipKeepingEnds(value, TOOL_FIELD_MAX_CHARS - GAP_MARKER_CHARS, Math.round(TOOL_FIELD_MAX_CHARS * 0.4), gap)
        : value;
    }
    if (Array.isArray(value)) {
      const kept = value.slice(0, TOOL_ARRAY_MAX_ITEMS).map(shrink);
      return value.length > TOOL_ARRAY_MAX_ITEMS ? [...kept, `(${value.length - TOOL_ARRAY_MAX_ITEMS} more left out to fit the window)`] : kept;
    }
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, field]) => [key, shrink(field)]));
    }
    return value;
  };
  return JSON.stringify(shrink(parsed));
}

const gap = (skipped: number) => `[... ${skipped.toLocaleString("en-US")} characters left out to fit the model's window ...]`;

function withContent(message: FitMessage, text: string): FitMessage {
  return { ...message, content: text };
}

// Clips a message's text so it costs at most `tokens`, keeping both ends;
// the head is the smaller part (what a line ends on is what it asks).
// Room for the gap marker clipKeepingEnds writes between the two ends.
const GAP_MARKER_CHARS = 90;

function clipTo(message: FitMessage, tokens: number, floorChars: number): FitMessage | null {
  if (Array.isArray(message.content)) {
    const parts = message.content;
    let longest = -1;
    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index];
      if (part?.type === "text" && typeof part.text === "string" && (longest < 0 || part.text.length > parts[longest].text.length)) {
        longest = index;
      }
    }
    if (longest < 0) return null;
    const text = parts[longest].text as string;
    const chars = Math.max(floorChars, text.length - Math.max(0, messageTokens(message) - tokens) * 4 - GAP_MARKER_CHARS);
    if (chars >= text.length) return null;
    const content = [...parts];
    content[longest] = { ...content[longest], text: clipKeepingEnds(text, chars, Math.round(chars * 0.3), gap) };
    return { ...message, content };
  }
  const text = contentText(message.content);
  const chars = Math.max(floorChars, (tokens - MESSAGE_FRAMING_TOKENS) * 4 - GAP_MARKER_CHARS);
  if (chars >= text.length) {
    return null;
  }
  return withContent(message, clipKeepingEnds(text, chars, Math.round(chars * 0.3), gap));
}

export function fitRequest(input: readonly FitMessage[], options: FitOptions): FitResult {
  const calibration = Math.max(options.calibrationIsExact ? 0.5 : 1, options.calibration ?? 1);
  const window = Math.max(0, Math.floor(options.windowTokens));
  // A call that asks for a short reply needs no more room than it asks for.
  const maxOutput = Math.max(0, Math.floor(options.maxOutputTokens));
  const minOutput = Math.min(maxOutput, Math.max(0, Math.floor(options.minOutputTokens)));
  const messages = [...input];
  let dropped = 0;
  let clipped = 0;
  const counted = typeof options.toolTokens === "number" && Number.isFinite(options.toolTokens) && options.toolTokens >= 0 && options.tools?.length ? Math.ceil(options.toolTokens) : null;
  const cost = () => (counted === null ? scaled(requestTokens(messages, options.tools), calibration) : scaled(requestTokens(messages), calibration) + counted);
  const room = () => window - minOutput;
  const done = (): FitResult | null => {
    const promptTokens = cost();
    if (promptTokens > room()) {
      return null;
    }
    return { ok: true, messages, outputTokens: Math.min(maxOutput, window - promptTokens), promptTokens, dropped, clipped };
  };

  let end = options.history ? Math.min(options.history.end, options.protectFrom ?? messages.length, messages.length) : 0;
  const start = options.history ? Math.max(1, options.history.start) : 0;
  // Drops the oldest transcript line, as a whole exchange unit: an
  // assistant's tool calls go with their results, so no call is ever left
  // unanswered. False when nothing more may go: the newest line stays.
  const dropOldest = (): boolean => {
    if (end - start <= 1) return false;
    let unit = 1;
    if (messages[start]?.role === "system" || messages[start]?.role === "tool") return false;
    if (messages[start]?.tool_calls) {
      while (start + unit < messages.length && messages[start + unit]?.role === "tool") unit += 1;
    }
    if (end - start - unit < 1) return false;
    messages.splice(start, unit);
    end -= unit;
    dropped += unit;
    return true;
  };
  // What an earlier call of the turn left out stays out, before anything is
  // measured: the same units from the same end, so the same first line.
  const carried = options.history ? Math.max(0, Math.floor(options.alreadyDropped ?? 0)) : 0;
  while (dropped < carried && dropOldest()) {
    // Each pass drops one unit.
  }

  const early = done();
  if (early) {
    return early;
  }

  // 1. The oldest transcript lines, keeping the newest.
  if (options.history) {
    const before = dropped;
    while (cost() > room() && dropOldest()) {
      // Each pass drops one unit.
    }
    // A cut that had to move moves once, far enough for the calls after it.
    const mark = room() - Math.max(0, Math.floor(options.dropHeadroomTokens ?? 0));
    while (dropped > before && cost() > mark && dropOldest()) {
      // Each pass drops one unit.
    }
    const fitted = done();
    if (fitted) return fitted;
    // 2. The newest line itself, at its middle.
    const newest = end - 1;
    while (cost() > room() && newest >= start && messages[newest] && messages[newest].role !== "system" && messages[newest].role !== "tool" && !messages[newest].tool_calls) {
      const over = cost() - room();
      const target = scaled(messageTokens(messages[newest]), calibration) - over;
      const cut = clipTo(messages[newest], Math.floor(target / calibration), MIN_CLIPPED_LINE_CHARS);
      if (!cut || messageTokens(cut) >= messageTokens(messages[newest])) break;
      messages[newest] = cut;
      clipped += 1;
    }
    const afterClip = done();
    if (afterClip) return afterClip;
  }

  // 3. Tool results before the latest call: their long fields shrink.
  // History was removed from a copy, so the turn's boundary moves with it.
  const protectFrom = options.protectFrom === undefined ? messages.length : Math.max(0, options.protectFrom - dropped);
  let lastCall = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === "assistant" && messages[index].tool_calls) {
      lastCall = index;
      break;
    }
  }
  for (let index = protectFrom; lastCall >= 0 && index < lastCall && cost() > room(); index += 1) {
    const message = messages[index];
    if (message.role !== "tool") continue;
    const text = contentText(message.content);
    const shrunk = shrinkToolResult(text);
    if (shrunk.length < text.length) {
      messages[index] = withContent(message, shrunk);
      clipped += 1;
    }
  }
  const afterTools = done();
  if (afterTools) return afterTools;

  // 4. Work with no transcript of its own: clip the most expensive
  // message that can be shortened without losing non-text parts. A tool
  // result stays a candidate: utility work carries no dice, and an Ask's
  // archive search result is often the bulk of its second call (ask.ts).
  // One message a pass, until the request fits or nothing more shrinks. It
  // stopped after four passes, so a request of eight long passages was
  // refused with half of them whole (audit 2026-12-06, D12). A message is
  // clipped to its floor in one pass and can give a little more only as its
  // gap marker shortens, so three passes a message bound the loop.
  if (!options.history && options.protectFrom === undefined) {
    for (let pass = 0; pass < messages.length * 3 && cost() > room(); pass += 1) {
      const candidates: { index: number; tokens: number }[] = [];
      for (let index = 0; index < messages.length; index += 1) {
        const message = messages[index];
        if (message.role === "system" || message.tool_calls || contentText(message.content).length <= 400) {
          continue;
        }
        candidates.push({ index, tokens: messageTokens(message) });
      }
      candidates.sort((a, b) => b.tokens - a.tokens);
      const over = cost() - room();
      let reduced = false;
      for (const { index, tokens } of candidates) {
        const target = scaled(tokens, calibration) - over;
        const cut = clipTo(messages[index], Math.floor(target / calibration), 400);
        // An image can make a message the most expensive even when no
        // text part can be shortened. Try the next candidate instead.
        if (!cut || messageTokens(cut) >= tokens) continue;
        messages[index] = cut;
        clipped += 1;
        reduced = true;
        break;
      }
      if (!reduced) break;
    }
    const afterLongest = done();
    if (afterLongest) return afterLongest;
  }

  const promptTokens = cost();
  const needTokens = promptTokens + minOutput;
  const tools = counted ?? scaled(toolDefinitionTokens(options.tools), calibration);
  return {
    ok: false,
    messages,
    promptTokens,
    dropped,
    clipped,
    needTokens,
    windowTokens: window,
    reason:
      `The request needs about ${needTokens.toLocaleString("en-US")} tokens (` +
      `${(promptTokens - tools).toLocaleString("en-US")} of instructions and messages, ` +
      (tools ? `${tools.toLocaleString("en-US")} of tool definitions, ` : "") +
      `${minOutput.toLocaleString("en-US")} kept for the reply) and the model's window is ${window.toLocaleString("en-US")}.`,
  };
}

// How much of one request's start another shares, by the same estimate: the
// most a server's prompt cache could reuse from the previous turn (the
// context audit's F08). A diagnostic, never a sizing input.
export function sharedPrefixTokens(previous: readonly FitMessage[], current: readonly FitMessage[]): number {
  const flatten = (messages: readonly FitMessage[]) =>
    messages.map((message) => `${message.role}\u0000${contentText(message.content)}`).join("\u0001");
  const a = flatten(previous);
  const b = flatten(current);
  const limit = Math.min(a.length, b.length);
  let at = 0;
  while (at < limit && a.charCodeAt(at) === b.charCodeAt(at)) {
    at += 1;
  }
  return estimateTokens(b.slice(0, at));
}
