// The token estimate (characters / 4, src/lib/dm/context-budget.ts) runs
// low on some payloads: JSON heavy with ids, a table that plays in another
// language, a tokenizer with a small vocabulary. A request sized by a low
// estimate overflows the window it was fitted to. So each backend's reported
// input is compared with the estimate for the same request, and the fitter
// (src/lib/dm/request-fit.ts) scales its estimate by the ratio it learned.
//
// The ratio learns both ways. It rises toward what a backend reports when
// that is more than the estimate, and it drops to the latest report when
// that is less, so it never stays above what the newest real usage shows
// (a spike from one odd call used to stick, and every later request was
// sized up to 1.6 times too big: a turn of about 50,000 real tokens was
// refused as 65,830 on a 65,536 window). What it learns from:
//   - only requests big enough that the template's fixed overhead is a small
//     part of them: a 300-token utility call that the server counts as 600
//     says nothing of the ratio for an 18,000-token transcript, yet shares
//     the route's one ratio (MIN_SAMPLE_ESTIMATE);
//   - never from a refusal our own estimate produced: only the backend's
//     own refusals (noteRefusedInput) and answered calls teach it, and the
//     next big answered call corrects a refusal's step at once;
//   - a ratio nobody has confirmed for a while is forgotten (STALE_MS).
// Ollama reports only the prompt it evaluated, which is shorter when its
// cache was reused, so its reports may raise the ratio but never lower it
// (the staleness forgetting is what lets that ratio go).
// The ratio is capped, so one odd report cannot inflate every prompt.
//
// Dependency-free so scripts/test-request-fit.mjs can drive it.

export const MAX_CALIBRATION = 1.6;
const WEIGHT = 0.3;
// A report this far under the estimate says nothing about the tokenizer:
// a cached prompt, or a backend that counts only part of it.
const IGNORE_BELOW = 0.5;
// Requests estimated under this many tokens teach nothing: the chat
// template's own header and tool preamble are a large part of them.
export const MIN_SAMPLE_ESTIMATE = 1_000;
const STALE_MS = 30 * 60_000;

type Entry = { value: number; at: number };

declare global {
  var __odmTokenCalibration: Map<string, Entry> | undefined;
}

function ratios(): Map<string, Entry> {
  return (globalThis.__odmTokenCalibration ??= new Map<string, Entry>());
}

export function calibrationFor(key: string): number {
  const entry = ratios().get(key);
  if (!entry) {
    return 1;
  }
  if (Date.now() - entry.at > STALE_MS) {
    ratios().delete(key);
    return 1;
  }
  return entry.value;
}

function remember(key: string, value: number): number {
  ratios().set(key, { value, at: Date.now() });
  return value;
}

export function noteReportedInput(
  key: string,
  estimatedTokens: number,
  reportedTokens: number,
  options: { partialReport?: boolean } = {},
): number {
  if (!(estimatedTokens >= MIN_SAMPLE_ESTIMATE) || !(reportedTokens > 0)) {
    return calibrationFor(key);
  }
  const ratio = reportedTokens / estimatedTokens;
  const current = calibrationFor(key);
  if (ratio < IGNORE_BELOW || (options.partialReport && ratio <= current)) {
    return current;
  }
  if (ratio < current) {
    // The latest real usage is under the learned ratio: take it, never above.
    return remember(key, Math.max(1, ratio));
  }
  return remember(key, Math.min(MAX_CALIBRATION, Math.max(1, current * (1 - WEIGHT) + ratio * WEIGHT)));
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
// another. Never lowered here, and capped as the reports are; the next big
// answered call lowers it again if the refusal over-stated it.
export function noteRefusedInput(key: string, estimatedTokens: number, countedTokens: number | null): number {
  const current = calibrationFor(key);
  const wanted = countedTokens && countedTokens > 0 && estimatedTokens > 0 ? countedTokens / estimatedTokens : current * REFUSAL_STEP;
  return remember(key, Math.min(MAX_CALIBRATION, Math.max(current, wanted)));
}

export function resetCalibration(): void {
  ratios().clear();
}
