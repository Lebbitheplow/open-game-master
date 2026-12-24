// A halted turn's banner speaks the player's language (HaltedTurnBanner.tsx):
// its heading, its Retry button, the lead-only hint and the reason a stopped
// loop gives. At a German table the banner read all English (play-test
// 2026-12-18, a turn stopped for repeating itself at ~50K context).
import assert from "node:assert/strict";
import { register } from "node:module";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";

register("./lib/register-alias.mjs", import.meta.url);
register("./lib/register-jsx.mjs", import.meta.url);

await import("../src/lib/i18n/de-catalog.ts");
await import("../src/lib/i18n/fr-catalog.ts");
await import("../src/lib/i18n/es-catalog.ts");
const { LocaleProvider } = await import("../src/lib/locale.tsx");
const { HaltedTurnBanner } = await import("../src/app/campaigns/[campaignId]/HaltedTurnBanner.tsx");
const { DM_HALTED_PREFIX } = await import("../src/lib/campaign-types.ts");

const loop = "The model began repeating the same long passage, so generation was stopped. Retry the turn.";
const render = async (locale, canRetry, reason = loop) => {
  const element = createElement(HaltedTurnBanner, { campaignId: "c", turnId: "t", content: `${DM_HALTED_PREFIX}${reason}`, canRetry });
  const stream = await renderToReadableStream(createElement(LocaleProvider, { initialLocale: locale }, element));
  return new Response(stream).text();
};

const english = await render("en", true);
assert.ok(english.includes("GM halted, context preserved"), english);
assert.ok(english.includes("Retry the turn"), english);
assert.ok(english.includes(loop), english);

for (const locale of ["de", "fr", "es"]) {
  for (const canRetry of [true, false]) {
    const html = await render(locale, canRetry);
    for (const words of ["GM halted, context preserved", "began repeating", "Retry the turn", "The party lead can send"]) {
      assert.ok(!html.includes(words), `${locale}: "${words}" is still English\n${html}`);
    }
  }
}
// A reason no catalog carries is shown as written, never blank.
assert.ok((await render("de", true, "something odd happened")).includes("Something odd happened"));

// Every reason the engine itself stops a turn for, and what the model client
// says of a backend that failed, read in each language the menus have
// (src/lib/halted-reason-logic.ts). Only the three loop reasons were in the
// catalogs, so the lead's Stop, a stalled stage and "Backend request failed
// (500)." still read English under the translated heading.
import fs from "node:fs";

await import("../src/lib/i18n/zh-catalog.ts");
await import("../src/lib/i18n/tr-catalog.ts");
await import("../src/lib/i18n/ru-catalog.ts");
const { hasMessage, translate } = await import("../src/lib/i18n/translate.ts");
const { translateHaltedReason } = await import("../src/lib/halted-reason-logic.ts");
const { DM_JOB_STAGE_LABELS, LEAD_STOPPED_REASON, REWOUND_REASON, stalledReason, unbuiltReason } = await import("../src/lib/dm/job-stage-logic.ts");

const LOCALES = ["de", "fr", "es", "ru", "tr", "zh"];
const tOf = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const source = (file) => fs.readFileSync(new URL(`../src/lib/${file}`, import.meta.url), "utf8");

// The reasons written whole, each where the server writes it: a reason
// reworded there fails here until the catalogs follow.
const WHOLE = [
  ["dm/job-stage-logic.ts", LEAD_STOPPED_REASON],
  ["dm/job-stage-logic.ts", REWOUND_REASON],
  ["dm/turn-halt.ts", "the turn stopped answering."],
  ["model-client.ts", "the turn was stopped."],
  ["dm/turn-open.ts", "the narrator's server is not answering yet (it may still be loading). Press Retry once it is up."],
  ["dm/turn.ts", "The Game Master hit an internal error and had to stop this turn."],
  ["dm/turn.ts", "The Game Master could not reach the model backend."],
  ["dm/turn.ts", "The Game Master repeated an earlier passage instead of narrating this turn, so it was stopped. Retry the turn."],
  ["dm/turn.ts", "The model repeated its narration and this turn was stopped."],
  ["dm/restart-recovery.ts", "The server restarted while the Game Master was working on this turn."],
  ["stream-repetition.ts", "The model began repeating the same long passage, so generation was stopped. Retry the turn."],
  ["model-client.ts", "Backend request failed."],
  ["model-client.ts", "The backend returned an unreadable response."],
  ["model-client.ts", "This world has no AI storyteller configured."],
  ["model-client.ts", "The local model stream was interrupted. Check that Ollama is still running and retry."],
  ["model-client.ts", "Local model stream failed."],
  ["backend-fetch.ts", "Nothing is listening at that address (connection refused)."],
  ["backend-fetch.ts", "The host name could not be resolved (DNS)."],
  ["backend-fetch.ts", "The connection attempt timed out before the server answered."],
  ["backend-fetch.ts", "The connection was closed before the server answered."],
  ["backend-fetch.ts", "The network route to that host is down."],
  ["backend-fetch.ts", "The TLS certificate or handshake was rejected."],
  ["backend-fetch.ts", "The URL is not valid."],
];
for (const [file, reason] of WHOLE) {
  assert.ok(source(file).includes(reason), `${file} no longer writes: ${reason}`);
}
// And the ones the model client builds, by the words it builds them from.
for (const words of [
  "request failed (${upstream.status}).",
  "Local model request failed (${upstream.status}).",
  "request timed out after ${timeInWords(timeoutMs)}. The server may still be generating in the background; wait a moment, then retry or lower that backend's context/output settings.",
  "stream stalled for ${timeInWords(timeoutMs)}. Retry, or lower that backend's context/output settings.",
  "stream was interrupted. Check the server and retry.",
  "stream failed.",
  "Could not reach the backend at ${endpoint}.",
  "to list its models. Check the URL and that your server is running.",
  "Check the URL and that your server is running.",
]) {
  assert.ok(source("model-client.ts").includes(words), `model-client.ts no longer writes: ${words}`);
}

const endpoint = "http://127.0.0.1:8080/v1/chat/completions";
const stages = Object.keys(DM_JOB_STAGE_LABELS);
// [the reason as the server writes it, what the reader must still see of it]
const BUILT = [
  ...stages.map((stage) => [stalledReason(stage, 360_000), ["6"], stage]),
  [stalledReason("searching_lore", 60_000), ["60"], "searching_lore"],
  ...stages.map((stage) => [unbuiltReason(stage), [], stage]),
  ["Backend request failed (500).", ["500"]],
  ["OpenRouter request failed (429).", ["429", "OpenRouter"]],
  ["Local model request failed (404).", ["404"]],
  ["Backend request timed out after 5 minutes. The server may still be generating in the background; wait a moment, then retry or lower that backend's context/output settings.", ["5"]],
  ["OpenRouter request timed out after 45 seconds. The server may still be generating in the background; wait a moment, then retry or lower that backend's context/output settings.", ["45", "OpenRouter"]],
  ["Backend stream stalled for 1 minute. Retry, or lower that backend's context/output settings.", ["1"]],
  ["OpenRouter stream stalled for 3 minutes. Retry, or lower that backend's context/output settings.", ["3", "OpenRouter"]],
  ["The backend stream was interrupted. Check the server and retry.", []],
  ["The OpenRouter stream was interrupted. Check the server and retry.", ["OpenRouter"]],
  ["Backend stream failed.", []],
  ["OpenRouter stream failed.", ["OpenRouter"]],
  [`Could not reach the backend at ${endpoint}. Check the URL and that your server is running.`, [endpoint]],
  [`Could not reach the backend at ${endpoint}. Nothing is listening at that address (connection refused). Check the URL and that your server is running.`, [endpoint]],
  [`Could not reach the backend at http://10.0.0.2:8080/v1 to list its models. Check the URL and that your server is running.`, ["http://10.0.0.2:8080/v1"]],
];
const ENGLISH = /\b(?:Retry|retry|stopped|failed|Could not|timed out|stalled|interrupted|without progress|internal error|running|listening|answering|the lead|rewound)\b/;
for (const locale of LOCALES) {
  const t = tOf(locale);
  for (const [, reason] of WHOLE) {
    assert.ok(hasMessage(locale, reason), `${locale}.json lacks the halted reason: ${reason}`);
    assert.doesNotMatch(translateHaltedReason(t, reason), ENGLISH, `${locale}: ${reason}`);
  }
  for (const [reason, kept, stage] of BUILT) {
    const said = translateHaltedReason(t, reason);
    assert.notEqual(said, reason, `${locale} reads in English: ${reason}`);
    assert.doesNotMatch(said, ENGLISH, `${locale}: ${said}`);
    assert.doesNotMatch(said, /[{}]/, `${locale} leaves a slot open: ${said}`);
    for (const part of kept) {
      assert.ok(said.includes(part), `${locale} drops "${part}": ${said}`);
    }
    if (stage) {
      assert.ok(said.includes(translate(locale, DM_JOB_STAGE_LABELS[stage])), `${locale} names the stage in its own words: ${said}`);
    }
  }
  // Never half of each: a reason whose inner line this language lacks, a
  // stage it does not know and a reason nobody listed show as written.
  for (const odd of [
    `Could not reach the backend at ${endpoint}. The moon is in the way. Check the URL and that your server is running.`,
    "it went 3 minutes without progress while juggling, so the turn was stopped. Retry it, or send a new action.",
    "something odd happened",
  ]) {
    assert.equal(translateHaltedReason(t, odd), odd);
  }
}
// An English reader reads every one as the server wrote it.
for (const reason of [...WHOLE.map(([, text]) => text), ...BUILT.map(([text]) => text)]) {
  assert.equal(translateHaltedReason(tOf("en"), reason), reason);
}
assert.equal(translateHaltedReason(tOf("de"), stalledReason("waiting_model", 360_000)), "seit 6 Minuten gab es keinen Fortschritt bei „Warten auf das Modell“, deshalb wurde der Zug gestoppt. Wiederhole ihn oder sende eine neue Aktion.");
assert.equal(translateHaltedReason(tOf("ru"), "Backend stream stalled for 3 minutes. Retry, or lower that backend's context/output settings."), "Поток от бэкенда замер (3 минуты). Повторите или уменьшите настройки контекста и вывода этого бэкенда.");
// The banner itself, in the three languages it was not shown in above.
for (const locale of ["ru", "tr", "zh"]) {
  const html = await render(locale, true, LEAD_STOPPED_REASON);
  for (const words of ["GM halted, context preserved", "the lead stopped", "The lead stopped", "Retry the turn"]) {
    assert.ok(!html.includes(words), `${locale}: "${words}" is still English\n${html}`);
  }
}

console.log("test-halted-turn-banner-language: the halted-turn banner and every reason the engine and the model client give speak German, French, Spanish, Russian, Turkish and Chinese");
