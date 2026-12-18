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

console.log("test-halted-turn-banner-language: the halted-turn banner speaks German, French and Spanish");
