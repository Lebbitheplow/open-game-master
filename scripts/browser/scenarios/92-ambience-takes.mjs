// Audit 2026-10-26 K01 and F07: sound that follows the table. Issue 539's
// late address was not only narration's: the music player starts every take
// on a new element and calls play() at once, and a sting reuses an element
// from a small pool, so in the apps, where a protected sound reaches its
// element only after a fetch, a cue change or a take's hand-over could
// leave the music paused at zero and a reused sting silent (the client's
// shared/deferred-play.ts now holds play() for the address). Here the Sound
// Table (seed.mjs) starts music, changes cue, skips a take and sounds the
// same sting twice, on the server's pages and, with --app, on the app's
// screens, where the failure lived.
//
// F07: narration volume and "read aloud" changed outside the table's own
// header (the apps' Settings screen, or the account's copy landing late)
// did not reach the passage being read. A long stand-in passage is playing
// when the preference changes, as Settings writes it.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { check, eventually, sleep } from "../lib.mjs";

const LONG_CLIP = path.resolve(import.meta.dirname, "../../../public/ambience/calm.opus");

function speechServer() {
  const clip = fs.readFileSync(LONG_CLIP);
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

// Every media element the page plays, with what it asked for (the app's
// shell keeps the host address in data-odm-src) and how often it started.
export function watchMedia() {
  if (window.__odmMedia) return;
  const seen = [];
  window.__odmMedia = seen;
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...args) {
    if (!this.__odmEntry) {
      const entry = { element: this, playing: 0 };
      this.__odmEntry = entry;
      seen.push(entry);
      this.addEventListener("playing", () => (entry.playing += 1));
    }
    return play.apply(this, args);
  };
}

// What each element is doing now, by the address the page gave it.
export function mediaNow() {
  return window.__odmMedia.map(({ element, playing }, index) => ({
    index,
    asked: element.getAttribute("data-odm-src") || element.currentSrc || element.src,
    paused: element.paused,
    time: element.currentTime,
    volume: element.volume,
    playing,
  }));
}

export default {
  name: "ambience-takes",
  viewports: ["desktop"],
  async run(t) {
    const { page, api, base, ids, root } = t;
    const table = ids.soundTableId;
    const steer = async (body) => {
      const response = await api.post(`${base}/api/campaigns/${table}/ambience`, { data: body });
      check(response.ok(), `${JSON.stringify(body)} answered ${response.status()}`);
    };
    const media = () => page.evaluate(mediaNow);
    // An element on this address that is running: started, not paused, and
    // past its first moment.
    const running = (pattern, label) =>
      eventually(
        async () => (await media()).find((entry) => pattern.test(entry.asked) && !entry.paused && entry.time > 0.2 && entry.playing > 0),
        { timeoutMs: 20_000, label },
      );

    const speech = await speechServer();
    const before = await (await api.get(`${base}/api/admin/settings`)).json();
    const previous = { ttsProvider: before.speech?.ttsProvider ?? "", kokoroUrl: before.speech?.kokoroUrl ?? "" };
    try {
      await steer({ music: "calm", bed: "none" });
      const plant = () => {
        window.localStorage.setItem("odm_ambience_muted", "0");
        window.localStorage.setItem("odm_tts_muted", "0");
        window.localStorage.setItem("odm_tts_volume", "0.8");
      };
      await page.context().addInitScript(plant);
      await page.context().addInitScript(watchMedia);
      // Loop points for the calm takes, as a file's LOOPSTART and LOOPLENGTH
      // tags would give them (issue 1262): the shipped files carry none. And
      // a second take for the tavern, as a table that adds room takes has:
      // it ships with one, which loops without a Repeat.
      await page.route("**/api/ambience", async (route) => {
        const response = await route.fetch();
        const library = await response.json();
        for (const take of library.tracks?.calm ?? []) {
          take.loopStart = 2;
          take.loopEnd = 6;
        }
        if (library.tracks?.tavern?.length === 1 && library.tracks.cave?.length) {
          library.tracks.tavern.push({ ...library.tracks.cave[0], title: "A second tavern" });
        }
        await route.fulfill({ response, json: library });
      });
      if (t.app) {
        await page.evaluate(plant);
        await page.evaluate(watchMedia);
      }
      await t.open(`/campaigns/${table}`);
      // The gesture the browser wants before sound.
      await page.keyboard.press("Escape");

      const calm = await running(/\/ambience\/calm(-\d+)?\.opus/, "the calm music playing");
      await steer({ music: "tension" });
      const tension = await running(/\/ambience\/tension(-\d+)?\.opus/, "the music changed to tension, playing");
      check(tension.index !== calm.index, "the new cue plays on its own element");

      // The next take, from the Sound panel, as a DM skips one.
      await t.tap(page.locator(`${root}button[aria-label="Sound"]`).locator("visible=true").first());
      const next = page.getByRole("button", { name: "Next music take" }).locator("visible=true").first();
      await eventually(() => next.count(), { label: "the Next music take button" });
      const takes = (await media()).length;
      await t.tap(next);
      await eventually(
        async () => (await media()).slice(takes).find((entry) => /\/ambience\/tension(-\d+)?\.opus/.test(entry.asked) && !entry.paused && entry.time > 0.2),
        { timeoutMs: 20_000, label: "the next take playing" },
      );

      // Issue 1262: Repeat keeps the song that is playing. Near its end the
      // next lap is the same file, where without Repeat it was the other take.
      const repeat = page.getByRole("button", { name: "Repeat the song" }).locator("visible=true").first();
      await t.tap(repeat);
      await eventually(async () => (await repeat.getAttribute("aria-pressed")) === "true", { label: "Repeat pressed" });
      check((await page.evaluate(() => window.localStorage.getItem("odm_ambience_music_repeat"))) === "1", "Repeat is kept for this listener");
      // The button is drawn pressed a moment before the player is told
      // (useAmbienceAudio.ts, an effect), and no listener presses it in the
      // song's last quarter of a second.
      await sleep(1_000);
      const song = await eventually(
        async () => (await media()).findLast((entry) => /\/ambience\/tension(-\d+)?\.opus/.test(entry.asked) && !entry.paused && entry.time > 0.2),
        { timeoutMs: 20_000, label: "the song on repeat playing" },
      );
      const laps = (await media()).length;
      await page.evaluate((index) => {
        const element = window.__odmMedia[index].element;
        element.currentTime = Math.max(0, element.duration - 1);
      }, song.index);
      const lap = await eventually(
        async () => (await media()).slice(laps).find((entry) => /\/ambience\/tension(-\d+)?\.opus/.test(entry.asked) && !entry.paused && entry.time > 0.2),
        { timeoutMs: 20_000, label: "the next lap playing" },
      );
      check(lap.asked === song.asked, `the next lap is the same song (${lap.asked} after ${song.asked})`);

      // A take whose file marks loop points (the library endpoint is told
      // here that calm's do, from 2 s to 6 s) jumps back on its own element
      // once past the loop's end, instead of crossfading to a new one.
      await steer({ music: "calm" });
      const looped = await running(/\/ambience\/calm(-\d+)?\.opus/, "the calm music on repeat");
      const elements = (await media()).length;
      await page.evaluate((index) => {
        window.__odmMedia[index].element.currentTime = 5.6;
      }, looped.index);
      await eventually(async () => (await media())[looped.index].time >= 5.5, { label: "the song near its loop's end" });
      await eventually(
        async () => {
          const entry = (await media())[looped.index];
          return !entry.paused && entry.time > 1.9 && entry.time < 5;
        },
        { timeoutMs: 10_000, label: "the song back at its loop's start on the same element" },
      );
      check(!(await media()).slice(elements).some((entry) => /\/ambience\/calm/.test(entry.asked)), "no new element for the loop");
      await t.tap(repeat);
      await eventually(async () => (await repeat.getAttribute("aria-pressed")) === "false", { label: "Repeat released" });

      // The room has its own Repeat once its cue has more than one take
      // (the commenter on issue 1262 looked for it there too).
      const tavernTake = /\/ambience\/(tavern|cave)\.opus/;
      await steer({ bed: "tavern" });
      const roomRepeat = page.getByRole("button", { name: "Repeat the room sound" }).locator("visible=true").first();
      await eventually(() => roomRepeat.count(), { label: "the room's Repeat button" });
      await t.shot("room-repeat");
      await t.tap(roomRepeat);
      await eventually(async () => (await roomRepeat.getAttribute("aria-pressed")) === "true", { label: "room Repeat pressed" });
      check((await repeat.getAttribute("aria-pressed")) === "false", "the music's Repeat stays as it was");
      check((await page.evaluate(() => window.localStorage.getItem("odm_ambience_bed_repeat"))) === "1", "room Repeat is kept for this listener");
      // As above: the player is told a moment after the button is drawn.
      await sleep(1_000);
      const room = await running(tavernTake, "the tavern playing");
      const roomLaps = (await media()).length;
      await page.evaluate((index) => {
        const element = window.__odmMedia[index].element;
        element.currentTime = Math.max(0, element.duration - 1);
      }, room.index);
      const roomLap = await eventually(
        async () => (await media()).slice(roomLaps).find((entry) => tavernTake.test(entry.asked) && !entry.paused && entry.time > 0.2),
        { timeoutMs: 20_000, label: "the room's next lap playing" },
      );
      check(roomLap.asked === room.asked, `the room's next lap is the same take (${roomLap.asked} after ${room.asked})`);
      await t.tap(roomRepeat);
      await eventually(async () => (await roomRepeat.getAttribute("aria-pressed")) === "false", { label: "room Repeat released" });
      await steer({ bed: "none" });
      await page.keyboard.press("Escape");

      // A sting, then the same sting again on an element from the pool.
      await steer({ sting: "bell" });
      const bell = await running(/\/ambience\/bell\.opus/, "the bell sounding");
      await eventually(async () => (await media())[bell.index].paused, { timeoutMs: 30_000, label: "the bell finished" });
      await steer({ sting: "bell" });
      await eventually(
        async () => (await media()).some((entry) => /\/ambience\/bell\.opus/.test(entry.asked) && entry.playing > (entry.index === bell.index ? bell.playing : 0) && !entry.paused),
        { timeoutMs: 20_000, label: "the bell sounding a second time" },
      );

      // Two sounds in one instant, as a potion is drunk and heals: both are
      // heard. The second used to take the first one's place.
      // An element is used again for the next sound, so each is looked for by
      // the address it is on while it runs.
      await Promise.all([steer({ sting: "drink" }), steer({ sting: "heal" })]);
      const both = new Set();
      await eventually(
        async () => {
          for (const entry of await media()) {
            const name = /\/ambience\/(drink|heal)(-\d+)?\.opus/.exec(entry.asked)?.[1];
            if (name && entry.playing > 0 && entry.time > 0) both.add(name);
          }
          return both.size === 2;
        },
        { timeoutMs: 20_000, label: "the drink and the healing both heard" },
      );

      // A sound with several recordings does not repeat the same one: the
      // server's time picks, so a few shots in a row draw at least two.
      const shots = new Set();
      await eventually(
        async () => {
          await steer({ sting: "gunshot" });
          await sleep(700);
          for (const entry of await media()) {
            if (/\/ambience\/gunshot(-\d+)?\.opus/.test(entry.asked) && entry.playing > 0) shots.add(entry.asked);
          }
          return shots.size > 1;
        },
        { timeoutMs: 20_000, label: "two different gunshots" },
      );

      // A room of the 2027-01 set plays like any other.
      await steer({ bed: "starship" });
      await running(/\/ambience\/starship(-\d+)?\.opus/, "the starship's hum playing");
      await t.tap(page.locator(`${root}button[aria-label="Sound"]`).locator("visible=true").first());
      await eventually(() => page.getByText("Starship").locator("visible=true").count(), { label: "the room's name in the Sound panel" });
      await t.shot("new-room");
      await page.keyboard.press("Escape");
      await steer({ bed: "none" });
      await t.shot("sound");

      // ---- F07: Settings reach the passage being read ----
      const pointed = await api.patch(`${base}/api/admin/settings`, { data: { speech: { ttsProvider: "kokoro", kokoroUrl: speech.url } } });
      check(pointed.ok(), `pointing narration at the stand-in answered ${pointed.status()}`);
      const narrated = await api.patch(`${base}/api/campaigns/${table}/settings`, { data: { ttsEnabled: true } });
      check(narrated.ok(), `turning narration on answered ${narrated.status()}`);
      await steer({ music: "none" });
      const listed = await (await api.get(`${base}/api/campaigns/${table}/messages?limit=5`)).json();
      const passage = (listed.messages ?? []).find((message) => message.authorType === "dm");
      check(passage, "the table has a passage to read");
      const voiced = await api.post(`${base}/api/campaigns/${table}/messages/${passage.id}/narrate`);
      check(voiced.ok(), `voicing the passage answered ${voiced.status()}`);
      await t.reload();
      if (t.app) await page.evaluate(watchMedia);
      await page.keyboard.press("Escape");
      const read = page.locator(`${root}button[aria-label="Read this passage aloud"]`).locator("visible=true").first();
      await eventually(() => read.count(), { timeoutMs: 30_000, label: "the Read aloud button" });
      await t.tap(read);
      const reading = await running(/\/generated-audio\//, "the passage being read");
      check(Math.abs(reading.volume - 0.8) < 0.01, `the passage starts at the saved level (${reading.volume})`);
      // As the apps' Settings write them (src/lib/audio-prefs.ts writeAudioPref).
      const setPref = (key, value) =>
        page.evaluate(
          ([name, stored]) => {
            window.localStorage.setItem(name, stored);
            window.dispatchEvent(new Event("odm-tts-prefs"));
          },
          [key, value],
        );
      await setPref("odm_tts_volume", "0.1");
      await eventually(async () => Math.abs((await media())[reading.index].volume - 0.1) < 0.01, { label: "the new level reaching the passage being read" });
      await setPref("odm_tts_muted", "1");
      await eventually(async () => (await media())[reading.index].paused, { label: "read aloud turned off stopping the passage" });
      await sleep(500);
      check((await media())[reading.index].paused, "the passage stays stopped");
    } finally {
      await api.patch(`${base}/api/admin/settings`, { data: { speech: previous } }).catch(() => {});
      await api.post(`${base}/api/campaigns/${table}/ambience`, { data: { music: "none", bed: "none" } }).catch(() => {});
      speech.close();
    }
  },
};
