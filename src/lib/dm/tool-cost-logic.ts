// What a tool list really costs a model, as the model's own server counts it.
//
// The estimate charges the tool definitions as their JSON at four characters
// a token (request-fit.ts toolDefinitionTokens). A server does not read that
// JSON: it renders the tools through the model's chat template, and the
// template decides the size. gpt-oss's writes them as a compact TypeScript-like
// namespace, about 0.7 of the JSON: on a live table of 2026-12-12 the full
// set was charged 28,116 tokens and cost 20,304, and in a fight 28,761 for
// 19,911. On a 64K window that left a fight's transcript 2,000 to 3,000
// tokens of a possible 8,192 and sent a few lines to the summariser after
// most turns, while a seventh of the window stood empty. The prose around the
// tools was within a tenth either way (rules high, lines carrying ids low),
// so the tool list was the whole of the error worth having back.
//
// A llama-server renders any request by the model's template (/apply-template)
// and counts any text (/tokenize), so it is asked: the same request with and
// without the tools, and the difference is the tools. Measured against the
// server's own count of a real request, the two agreed to the token. Nothing
// is learned or guessed: a server that cannot be asked, or whose answer does
// not hold up below, keeps the estimate exactly as before.
//
// Pure; src/lib/dm/tool-cost.ts asks the server.

// The one message the tools are rendered beside. What it says does not
// matter: it is in both renders and cancels out.
export const TOOL_PROBE_MESSAGES = [{ role: "user", content: "Hello." }] as const;

// A measured cost this far from the estimate is not believed. A template
// that cut the JSON to a quarter, or tripled it, is more likely a server that
// rendered something else than a real one, and the estimate is the safe side.
export const TOOL_COST_MIN_SHARE = 0.25;
export const TOOL_COST_MAX_SHARE = 3;

export function toolNames(tools: readonly unknown[]): string[] {
  return tools.flatMap((tool) => {
    const name = (tool as { function?: { name?: unknown } } | null)?.function?.name;
    return typeof name === "string" && name ? [name] : [];
  });
}

// The tools' cost from the two counts, or null when the answer cannot be
// trusted: the render must hold every tool by name (a server that ignores the
// tools would price them at nothing, and the prompt would then be packed past
// the window), the tools must add tokens, and the result must be a size a
// template could plausibly make of this list.
export function trustedToolCost(input: {
  // The estimate of the same tools (request-fit.ts toolDefinitionTokens).
  estimate: number;
  // The server's count of the request rendered with the tools, and without.
  withTools: number;
  without: number;
  // The request as rendered with the tools.
  rendered: string;
  names: readonly string[];
}): number | null {
  if (!input.names.length || !input.names.every((name) => input.rendered.includes(name))) {
    return null;
  }
  if (!Number.isFinite(input.withTools) || !Number.isFinite(input.without)) {
    return null;
  }
  const cost = Math.round(input.withTools - input.without);
  if (cost <= 0 || !(input.estimate > 0)) {
    return null;
  }
  const share = cost / input.estimate;
  return share >= TOOL_COST_MIN_SHARE && share <= TOOL_COST_MAX_SHARE ? cost : null;
}
