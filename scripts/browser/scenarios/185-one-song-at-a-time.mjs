// Issue 1685: a table that swapped the room sound Night for a song of its own
// heard it and the scene's Tension at the same time. A room sound that is
// music now goes silent while any music plays, says so in the Sound panel and
// comes back when the music ends; an ordinary room tone plays on under it.
// The library endpoint is told here that Night's file is the table's own, as
// it says itself of a file that is not the shipped one (test-sound-panel.mjs).
import { check, eventually, sleep } from "../lib.mjs";

function watchMedia() {
  if (window.__odmMedia) return;
  const seen = [];
  window.__odmMedia = seen;
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...args) {
    if (!seen.includes(this)) seen.push(this);
    return play.apply(this, args);
  };
}

export default {
  name: "one-song-at-a-time",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, api, base, ids, root } = t;
    const table = ids.soundTableId;
    const steer = async (body) => {
      const response = await api.post(`${base}/api/campaigns/${table}/ambience`, { data: body });
      check(response.ok(), `${JSON.stringify(body)} answered ${response.status()}`);
    };
    // How loud the newest running element of a cue is, or null.
    const level = (cue) =>
      page.evaluate((name) => {
        const playing = window.__odmMedia.filter((element) => {
          const asked = element.getAttribute("data-odm-src") || element.currentSrc || element.src;
          return new RegExp(`/ambience/${name}(-\\d+)?\\.opus`).test(asked) && !element.paused && element.currentTime > 0.1;
        });
        return playing.length ? playing[playing.length - 1].volume : null;
      }, cue);
    const heard = (cue, label) => eventually(async () => (await level(cue)) > 0.05, { timeoutMs: 20_000, label });
    const silent = (cue, label) => eventually(async () => (await level(cue)) === 0, { timeoutMs: 20_000, label });

    const plant = () => {
      window.localStorage.setItem("odm_ambience_muted", "0");
      window.localStorage.setItem("odm_ambience_volume", "0.8");
    };
    await page.context().addInitScript(plant);
    await page.context().addInitScript(watchMedia);
    await page.route("**/api/ambience", async (route) => {
      const response = await route.fetch();
      const library = await response.json();
      for (const take of library.tracks?.night ?? []) take.tune = true;
      await route.fulfill({ response, json: library });
    });
    if (t.app) {
      await page.evaluate(plant);
      await page.evaluate(watchMedia);
    }
    try {
      await steer({ bed: "night", music: "none" });
      await t.open(`/campaigns/${table}`);
      await page.keyboard.press("Escape");
      await heard("night", "the table's own Night playing alone");

      await steer({ music: "tension" });
      await heard("tension", "the scene's Tension playing");
      await silent("night", "Night giving way to it");
      // A phone keeps the panel in the table's menu.
      if (t.viewport === "phone") {
        await t.tap(page.locator(`${root}button[aria-label="Table menu"]`).locator("visible=true").first());
        await t.tap(page.getByRole("menuitem", { name: /^Sound:/ }).first());
      } else {
        await t.tap(page.locator(`${root}button[aria-label="Sound"]`).locator("visible=true").first());
      }
      await eventually(() => page.getByText("Silent while the music plays").locator("visible=true").count(), { label: "the panel saying why the room is silent" });
      // Past the dialog's fade, then the theme's.
      await sleep(800);
      await t.shot("room-waits");
      const theme = (choice) => page.evaluate((mode) => {
        document.documentElement.dataset.theme = mode;
        document.documentElement.style.colorScheme = mode;
      }, choice);
      await theme("light");
      await sleep(800);
      await t.shot("room-waits-day");
      await theme("dark");

      await steer({ bed: "rain" });
      await heard("rain", "rain playing on under the music");
      check((await level("tension")) > 0.05, "and the music with it");

      await steer({ bed: "night" });
      await silent("night", "Night silent from its first moment");
      await steer({ music: "none" });
      await heard("night", "Night back once the music ends");
      check((await page.getByText("Silent while the music plays").locator("visible=true").count()) === 0, "the panel no longer says the room waits");
    } finally {
      await steer({ bed: "none", music: "none" });
    }
  },
};
