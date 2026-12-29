// Issue 1657: an iPhone ignores the volume a page sets on a sound, so the
// sound and narration sliders moved and everything went on at full. There the
// level goes through a Web Audio gain (src/lib/media-level.ts). The browser
// here is made to behave as WebKit does on that phone: the volume cannot be
// set (and lies about it until the task ends), and says so to the selector.
// What is checked is the sound itself, metered on its way to the speakers.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { check, eventually, sleep } from "../lib.mjs";

const CLIP = path.resolve(import.meta.dirname, "../../../public/ambience/calm.opus");

function speechServer() {
  const clip = fs.readFileSync(CLIP);
  const server = http.createServer((request, response) => {
    request.resume();
    if (request.method === "POST" && request.url === "/v1/audio/speech") {
      response.writeHead(200, { "Content-Type": "audio/ogg" });
      response.end(clip);
      return;
    }
    if (request.url === "/v1/audio/voices") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ voices: ["af_heart"] }));
      return;
    }
    response.writeHead(404).end();
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() }));
  });
}

function lockVolume() {
  if (window.__locked) return;
  const rig = { meters: [], staged: new Set(), played: new Set() };
  window.__locked = rig;
  const written = new WeakMap();
  Object.defineProperty(HTMLMediaElement.prototype, "volume", {
    configurable: true,
    get() {
      return written.get(this) ?? 1;
    },
    set(value) {
      written.set(this, value);
      setTimeout(() => written.delete(this), 0);
    },
  });
  const matches = Element.prototype.matches;
  Element.prototype.matches = function (selector) {
    return selector === ":volume-locked" ? true : matches.call(this, selector);
  };
  Object.defineProperty(navigator, "audioSession", { configurable: true, value: { type: "auto" } });
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    rig.played.add(this);
    return play.call(this);
  };
  const stage = AudioContext.prototype.createMediaElementSource;
  AudioContext.prototype.createMediaElementSource = function (element) {
    rig.staged.add(element);
    return stage.call(this, element);
  };
  // Everything on its way to the speakers passes a meter.
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (target, ...rest) {
    if (!(target instanceof AudioDestinationNode)) return connect.call(this, target, ...rest);
    let meter = rig.meters.find((entry) => entry.context === target.context);
    if (!meter) {
      meter = target.context.createAnalyser();
      meter.fftSize = 32768;
      connect.call(meter, target);
      rig.meters.push(meter);
    }
    connect.call(this, meter);
    return target;
  };
}

// The loudest stretch heard over the next second and a half.
async function loudness() {
  let peak = 0;
  for (let look = 0; look < 6; look += 1) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    for (const meter of window.__locked.meters) {
      const samples = new Float32Array(meter.fftSize);
      meter.getFloatTimeDomainData(samples);
      peak = Math.max(peak, Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length));
    }
  }
  return peak;
}

export default {
  name: "locked-volume",
  viewports: ["phone", "desktop"],
  // The apps run on Android and the desktop, where a volume can be set.
  app: false,
  async run(t) {
    const { page, api, base, ids } = t;
    const table = ids.soundTableId;
    const steer = async (body) => {
      const response = await api.post(`${base}/api/campaigns/${table}/ambience`, { data: body });
      check(response.ok(), `${JSON.stringify(body)} answered ${response.status()}`);
    };
    const setPref = (key, value) =>
      page.evaluate(
        ([name, stored]) => {
          window.localStorage.setItem(name, stored);
          window.dispatchEvent(new Event(name.startsWith("odm_tts") ? "odm-tts-prefs" : "odm-ambience-prefs"));
        },
        [key, value],
      );
    // Half the window of sound the meter keeps is older than the change.
    const heard = async () => {
      await sleep(900);
      return page.evaluate(loudness);
    };
    const follows = async (what, key) => {
      const full = await heard();
      check(full > 0.002, `${what} is heard at full (${full.toFixed(4)})`);
      await setPref(key, "0.1");
      const low = await heard();
      check(low > 0 && low < full * 0.35, `${what} at a tenth is far quieter (${low.toFixed(4)} after ${full.toFixed(4)})`);
      await setPref(key, "0");
      const none = await heard();
      check(none < 0.00001, `${what} at zero is silent (${none.toFixed(6)})`);
      await setPref(key, "1");
      const back = await heard();
      check(back > low * 2, `${what} comes back (${back.toFixed(4)})`);
    };

    const speech = await speechServer();
    const before = await (await api.get(`${base}/api/admin/settings`)).json();
    const previous = { ttsProvider: before.speech?.ttsProvider ?? "", kokoroUrl: before.speech?.kokoroUrl ?? "" };
    const live = [];
    page.on("request", (request) => {
      if (/\/generated-audio\/.*live=1/.test(request.url())) live.push(request.url());
    });
    try {
      await steer({ music: "calm", bed: "none" });
      await page.context().addInitScript(lockVolume);
      await page.context().addInitScript(() => {
        for (const [key, value] of [["odm_ambience_muted", "0"], ["odm_ambience_volume", "1"], ["odm_tts_muted", "0"], ["odm_tts_volume", "1"]]) {
          window.localStorage.setItem(key, value);
        }
      });
      await t.open(`/campaigns/${table}`);
      await page.keyboard.press("Escape");
      await eventually(() => page.evaluate(() => [...window.__locked.played].some((element) => element.currentTime > 3)), { timeoutMs: 30_000, label: "the music playing" });
      await follows("the music", "odm_ambience_volume");
      await setPref("odm_ambience_muted", "1");
      const muted = await heard();
      check(muted < 0.00001, `the sound switched off is silent (${muted.toFixed(6)})`);
      await setPref("odm_ambience_muted", "0");
      check((await page.evaluate(() => navigator.audioSession.type)) === "playback", "the page says it plays media, so a locked screen keeps it");
      await steer({ music: "none" });

      // A passage narrated while the table listens: read from the finished
      // file, since a gain cannot hold one still being written.
      const pointed = await api.patch(`${base}/api/admin/settings`, { data: { speech: { ttsProvider: "kokoro", kokoroUrl: speech.url } } });
      check(pointed.ok(), `pointing narration at the stand-in answered ${pointed.status()}`);
      const narrated = await api.patch(`${base}/api/campaigns/${table}/settings`, { data: { ttsEnabled: true } });
      check(narrated.ok(), `turning narration on answered ${narrated.status()}`);
      const listed = await (await api.get(`${base}/api/campaigns/${table}/messages?limit=5`)).json();
      const passage = (listed.messages ?? []).find((message) => message.authorType === "dm");
      check(passage, "the table has a passage to read");
      const voiced = await api.post(`${base}/api/campaigns/${table}/messages/${passage.id}/narrate`);
      check(voiced.ok(), `voicing the passage answered ${voiced.status()}`);
      const reading = () => page.evaluate(() => [...window.__locked.played].some((element) => /generated-audio/.test(element.src) && !element.paused && element.currentTime > 2));
      if (!(await eventually(reading, { timeoutMs: 8_000, label: "the passage" }).catch(() => false))) {
        // Already voiced by an earlier scenario on this server: replayed.
        const read = page.locator('button[aria-label="Read this passage aloud"]').locator("visible=true").first();
        await t.tap(read);
        await eventually(reading, { timeoutMs: 20_000, label: "the passage being read" });
      }
      await follows("the narration", "odm_tts_volume");
      check(live.length === 0, `no half-written passage is played (${live.join(", ")})`);
      const loose = await page.evaluate(() => [...window.__locked.played].filter((element) => !window.__locked.staged.has(element)).map((element) => element.src));
      check(loose.length === 0, `every sound goes through the gain (${loose.join(", ")})`);
    } finally {
      await api.patch(`${base}/api/admin/settings`, { data: { speech: previous } }).catch(() => {});
      await api.post(`${base}/api/campaigns/${table}/ambience`, { data: { music: "none", bed: "none" } }).catch(() => {});
      speech.close();
    }
  },
};
