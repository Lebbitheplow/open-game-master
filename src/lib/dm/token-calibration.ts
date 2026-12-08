// The token estimate (characters / 4, src/lib/dm/context-budget.ts) runs
// low on some payloads: JSON heavy with ids, a table that plays in another
// language, a tokenizer with a small vocabulary. A request sized by a low
// estimate overflows the window it was fitted to. So each backend's reported
// input is compared with the estimate for the same request, and the fitter
// (src/lib/dm/request-fit.ts) scales its estimate by the ratio it learned.
//
// The ratio only ever raises the estimate (a tokenizer that does better than
// four characters a token is simply left a little room), and it is capped,
// so one odd report cannot shrink every prompt. Ollama reports only the
// prompt it evaluated, which is shorter when its cache was reused, so its
// reports may raise the ratio but never lower it.
//
// Dependency-free so scripts/test-request-fit.mjs can drive it.

export const MAX_CALIBRATION = 1.6;
const WEIGHT = 0.3;
// A report this far under the estimate says nothing about the tokenizer:
// a cached prompt, or a backend that counts only part of it.
const IGNORE_BELOW = 0.5;

declare global {
  var __odmTokenCalibration: Map<string, number> | undefined;
}

function ratios(): Map<string, number> {
  return (globalThis.__odmTokenCalibration ??= new Map<string, number>());
}

export function calibrationFor(key: string): number {
  return ratios().get(key) ?? 1;
}

export function noteReportedInput(
  key: string,
  estimatedTokens: number,
  reportedTokens: number,
  options: { partialReport?: boolean } = {},
): number {
  if (!(estimatedTokens > 0) || !(reportedTokens > 0)) {
    return calibrationFor(key);
  }
  const ratio = reportedTokens / estimatedTokens;
  const current = calibrationFor(key);
  if (ratio < IGNORE_BELOW || (options.partialReport && ratio <= current)) {
    return current;
  }
  const next = Math.min(MAX_CALIBRATION, Math.max(1, current * (1 - WEIGHT) + ratio * WEIGHT));
  ratios().set(key, next);
  return next;
}

// What a refusal for size that carries no count raises the estimate by.
const REFUSAL_STEP = 1.15;

// A backend refused a request as larger than its window: the estimate the
// request was fitted by ran under the server's own count. Reports only come
// from calls that were answered, so a turn that overflowed taught nothing
// and every Retry was fitted, and refused, the same way (audit 2026-12-06,
// D3). The server's count of the refused request (llama-server's
// n_prompt_tokens) is the ratio itself and is taken whole, so the refit
// fits; without one the ratio rises a step, and each refusal after it
// another. Never lowered here, and capped as the reports are.
export function noteRefusedInput(key: string, estimatedTokens: number, countedTokens: number | null): number {
  const current = calibrationFor(key);
  const wanted = countedTokens && countedTokens > 0 && estimatedTokens > 0 ? countedTokens / estimatedTokens : current * REFUSAL_STEP;
  const next = Math.min(MAX_CALIBRATION, Math.max(current, wanted));
  ratios().set(key, next);
  return next;
}

export function resetCalibration(): void {
  ratios().clear();
}
