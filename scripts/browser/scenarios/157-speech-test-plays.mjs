// Issue 1194: Admin > Speech's "Test narration" said "Spoken by tts-1 in the
// voice alloy" while the desktop app stayed silent. The route hands the line
// back as a data: URL, and the desktop app's page policy allows blob: audio
// but not data:, so the clip was refused and the refusal dropped. The page
// here is held to that same policy (media-src without data:), on the website
// and in the app's shell, and the test must really play the line; a clip the
// device cannot play must say so instead of reading as success. The speech
// server is a stand-in on a loopback port, so the rig never leaves the box.
import http from "node:http";
import { check, eventually } from "../lib.mjs";

// A 0.3 s tone: a real MP3 the browser decodes.
const CLIP = Buffer.from("//MgxAAIAD7FGUMAAqEpLhwHd3f4ju4GBuHyigQdB8HwfP5QMZcH//BN+JwQcJiXvj8yYf/zIsQHCrh6lAGaOADDBbHKDKBGOGC/BHJIYjDQgHIqUIQcgt/HhsNuCoS8GhKd+DT944yR//MgxAQI6FZYAd0AAECC4bGAoSAITjBcXjJMeD7dUTJobygQGvISnnf2NV7N/96uvUY68f/zIMQHCdBKIADn9ECnqw5BYwBoARNdiHcAmKPCmgwqithYW1fv/6P/v///+tXdx6TARwf/8yDEBgmgSiAAB/QIeUqYagBMAbAFjXOSGEHxhoSzaEz1gI///6Dn/vd///611VgoxtZ2//MixAYIAEYoAAc+BALWlBjADgA80bocgDAIlIJ5ZFeHs/9H//+T3cgkx/ZGBNZUFMAPAEj/8yDEDgeYSigABz4E0ZEfLCAIZIF5pDfwFf//8ir1CxjqYspcpYxgEAHn587IEA2qSgWe//MgxBYG4EYsAD88ILw9n//++t5QSZdxymTDUVTAEwCA05EpRAwE8ga20Vnrwr///p/+6v/zIMQhCCBKJAAHPgTW48ZGlLDXKVMYAwCp9tQ5A4GlPp+Z6yP/////0f/W60AmbcEoEw3/8yLEJwc4RiwABzwEQCmAJgExpgpdGc0Aga20Vnhjf//63f+Q/8MIxJQsDJIAZguCJhMHgf/zIMQyCIBGJADn9ECDicyLEJDmYJAgW8Wo7dHdt4IgQQggiu2BPku1WutBMnQeUxjepiL/8yDENwhoVmABXQAAYxxzcE1VtXSXQgEsG2FQ6eXB5kor8olI1Lv/MjpiYGf4OB8Nnv6x//MgxDwPyOqQUZpoAEEiTFUsCQabCoIksCIKgiGWAsCRMVBFpVnFkRUGCkoqFkNBSQz+m//zIsQjCOBhtAHJGAHFTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV", "base64");
const DESKTOP_MEDIA_POLICY = "media-src 'self' blob: https: http:";

function standIn() {
  const state = { garbage: false };
  const server = http.createServer((request, response) => {
    if (request.method === "POST" && request.url === "/v1/audio/speech") {
      request.resume();
      request.on("end", () => {
        response.writeHead(200, { "Content-Type": "audio/mpeg" });
        response.end(state.garbage ? Buffer.from("this is not audio at all") : CLIP);
      });
      return;
    }
    response.writeHead(404, { "Content-Type": "application/json" });
    response.end("{}");
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ state, port: server.address().port, stop: () => new Promise((done) => server.close(done)) }));
  });
}

export default {
  name: "speech-test-plays",
  viewports: ["desktop"],
  async run(t) {
    const { page, root, api, base } = t;
    const speech = await standIn();
    const blank = { speech: { ttsProvider: "", ttsBaseUrl: "", ttsModel: "", ttsVoice: "" } };
    try {
      const pointed = await api.patch(`${base}/api/admin/settings`, {
        data: { speech: { ttsProvider: "openai", ttsBaseUrl: `http://127.0.0.1:${speech.port}/v1`, ttsModel: "tts-1", ttsVoice: "alloy" } },
      });
      check(pointed.ok(), `pointing narration at the stand-in answered ${pointed.status()}`);
      await t.open("/admin");
      const section = page.locator(`${root}#admin-speech`).first();
      await eventually(() => section.count(), { timeoutMs: 30_000, label: "Admin > Speech" });

      // The desktop app's policy, and a record of every play() and refusal.
      await page.evaluate((policy) => {
        const w = window;
        w.__odmPlays = [];
        w.__odmMediaRefused = [];
        document.addEventListener("securitypolicyviolation", (event) => {
          if (event.effectiveDirective === "media-src") w.__odmMediaRefused.push(String(event.blockedURI).slice(0, 5));
        });
        const meta = document.createElement("meta");
        meta.httpEquiv = "Content-Security-Policy";
        meta.content = policy;
        document.head.append(meta);
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
          const record = { src: String(this.src).slice(0, 5), outcome: "pending" };
          w.__odmPlays.push(record);
          const result = play.call(this);
          result.then(
            () => (record.outcome = "played"),
            (error) => (record.outcome = error?.name ?? "failed"),
          );
          return result;
        };
        // The policy holds on this page: a data: clip is refused.
        new Audio("data:audio/mpeg;base64,//MgxA==").load();
      }, DESKTOP_MEDIA_POLICY);
      await eventually(async () => (await page.evaluate(() => window.__odmMediaRefused.length)) > 0, {
        label: "the desktop media policy refusing a data: clip on this page",
      });
      await page.evaluate(() => (window.__odmMediaRefused = []));

      const button = section.locator("button").filter({ hasText: /Test narration/ }).locator("visible=true").first();
      await button.scrollIntoViewIfNeeded();
      await t.tap(button);
      const spoken = section.locator('[role="status"]').filter({ hasText: /Spoken by tts-1 in the voice alloy/ }).first();
      await eventually(() => spoken.count(), { timeoutMs: 30_000, label: "the test saying the line was spoken" });
      await eventually(async () => (await page.evaluate(() => window.__odmPlays)).some((play) => play.outcome !== "pending"), {
        label: "the clip's play() settled",
      });
      const plays = await page.evaluate(() => window.__odmPlays);
      check(plays.some((play) => play.outcome === "played"), `the line played under the desktop policy (plays: ${JSON.stringify(plays)})`);
      check((await page.evaluate(() => window.__odmMediaRefused)).length === 0, "no clip was refused by the media policy");
      check((await section.locator("[data-sample-unheard]").count()) === 0, "nothing says the line went unheard");
      await t.shot("played");

      // A clip the device cannot decode is said, not passed off as spoken.
      speech.state.garbage = true;
      await page.evaluate(() => (window.__odmPlays = []));
      await t.tap(button);
      const unheard = section.locator("[data-sample-unheard]").first();
      await eventually(() => unheard.count(), { timeoutMs: 30_000, label: "the test saying the line could not be played" });
      check(/could not be played here/.test(await unheard.innerText()), "it says the line could not be played here");
      await t.shot("unheard");
    } finally {
      const back = await api.patch(`${base}/api/admin/settings`, { data: blank });
      check(back.ok(), `putting the settings back answered ${back.status()}`);
      await speech.stop();
    }
  },
};
