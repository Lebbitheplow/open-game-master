// Why a turn halted, in the reader's language (HaltedTurnBanner.tsx, and
// the notice left in the chronicle once the Retry is taken: MessageParts.tsx
// translateSystemNote).
//
// The server writes the reason once, in English, into the notice every
// reader of the table is sent, so it is read here, where the reader's
// language is known. A reason the catalog carries whole is that line. One
// the server builds around a number or an address (how long a stage went
// quiet, the status a backend answered, where it could not be reached) is
// read back into its parts and said as the catalog's sentence with them. Any
// other reason, and any reason in a language whose catalog lacks the
// sentence, shows as the server wrote it: never blank, never half of each.
//
// Only the three stopped-loop reasons were in the catalogs at first, so a
// German table still read "the lead stopped this turn" and "Backend request
// failed (500)." under a German heading. Pure.

import { DM_JOB_STAGE_LABELS, describeStageT, type DmJobStage } from "./dm/job-stage-logic.ts";
import { hasMessage, translatePlural, type Locale } from "./i18n/translate.ts";

type T = ((key: string, vars?: Record<string, string | number>) => string) & { locale?: Locale };

// A stage as stalledReason and unbuiltReason name it (job-stage-logic.ts):
// its label, in lower case.
function stageNamed(words: string): DmJobStage | null {
  const stage = (Object.keys(DM_JOB_STAGE_LABELS) as DmJobStage[]).find((key) => DM_JOB_STAGE_LABELS[key].toLowerCase() === words);
  return stage ?? null;
}

// "45 seconds", "1 minute", "6 minutes", as job-stage-logic.ts and
// model-client.ts timeInWords write a span, in the reader's own plural.
const SPAN = "\\d+ (?:seconds?|minutes?)";
function spanSaid(locale: Locale, span: string): string {
  const [count, unit] = span.split(" ");
  return unit.startsWith("second")
    ? translatePlural(locale, "{count} second", "{count} seconds", { count: Number(count) })
    : translatePlural(locale, "{count} minute", "{count} minutes", { count: Number(count) });
}

const STALLED_STAGE = new RegExp(`^it went (${SPAN}) without progress while ([a-z ]+), so the turn was stopped\\. Retry it, or send a new action\\.$`);
const UNBUILT = /^an internal error stopped the turn while ([a-z ]+), before the model was asked\. Retry it, or send a new action\.$/;
const REQUEST_FAILED = /^(Backend|OpenRouter|Local model) request failed \((\d{3})\)\.$/;
const TIMED_OUT = new RegExp(
  `^(Backend|OpenRouter) request timed out after (${SPAN})\\. The server may still be generating in the background; wait a moment, then retry or lower that backend's context/output settings\\.$`,
);
const STREAM_STALLED = new RegExp(`^(Backend|OpenRouter) stream stalled for (${SPAN})\\. Retry, or lower that backend's context/output settings\\.$`);
const UNREACHED = /^Could not reach the backend at (\S+?)( to list its models)?\.(?: (.+))? Check the URL and that your server is running\.$/;

export function translateHaltedReason(t: T, reason: string): string {
  const locale = t.locale;
  if (!locale || locale === "en") {
    return t(reason);
  }
  if (hasMessage(locale, reason)) {
    return t(reason);
  }
  // The catalog's sentence with these parts, or the reason as written when
  // this language has no such sentence yet.
  const said = (english: string, vars: Record<string, string | number>) => (hasMessage(locale, english) ? t(english, vars) : reason);

  let m = STALLED_STAGE.exec(reason);
  if (m) {
    const stage = stageNamed(m[2]);
    return stage
      ? said("it went {time} without progress while {stage}, so the turn was stopped. Retry it, or send a new action.", { time: spanSaid(locale, m[1]), stage: describeStageT(t, stage) })
      : reason;
  }
  m = UNBUILT.exec(reason);
  if (m) {
    const stage = stageNamed(m[1]);
    return stage ? said("an internal error stopped the turn while {stage}, before the model was asked. Retry it, or send a new action.", { stage: describeStageT(t, stage) }) : reason;
  }
  m = REQUEST_FAILED.exec(reason);
  if (m) {
    return said(`${m[1]} request failed ({status}).`, { status: m[2] });
  }
  m = TIMED_OUT.exec(reason);
  if (m) {
    return said(
      `${m[1]} request timed out after {time}. The server may still be generating in the background; wait a moment, then retry or lower that backend's context/output settings.`,
      { time: spanSaid(locale, m[2]) },
    );
  }
  m = STREAM_STALLED.exec(reason);
  if (m) {
    return said(`${m[1]} stream stalled for {time}. Retry, or lower that backend's context/output settings.`, { time: spanSaid(locale, m[2]) });
  }
  m = UNREACHED.exec(reason);
  if (m) {
    if (m[2]) {
      return m[3] ? reason : said("Could not reach the backend at {endpoint} to list its models. Check the URL and that your server is running.", { endpoint: m[1] });
    }
    // Why it could not be reached (backend-fetch.ts TRANSPORT_REASONS) is a
    // line of its own; one this language lacks keeps the whole reason as
    // written, not a sentence in two languages.
    if (m[3]) {
      return hasMessage(locale, m[3])
        ? said("Could not reach the backend at {endpoint}. {reason} Check the URL and that your server is running.", { endpoint: m[1], reason: t(m[3]) })
        : reason;
    }
    return said("Could not reach the backend at {endpoint}. Check the URL and that your server is running.", { endpoint: m[1] });
  }
  return reason;
}
