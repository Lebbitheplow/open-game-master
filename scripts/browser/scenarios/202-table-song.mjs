// Issue 1683: a table shares the song it is on. Two seats at the Sound Table
// (seed.mjs) listen at once, the lead and a player, each in a browser of
// their own. Both open on the same song; the lead's Next moves both; the
// player's own Next is theirs alone, says so, and ends with their song; a
// song that ends on one device takes the other along; and the lead's Repeat
// holds both, with nothing left for the player to repeat.
import path from "node:path";
import { axeViolations, check, enterApp, eventually, newContext, pageHarness, seeAllTours, signIn, sleep, untilStill } from "../lib.mjs";
import { mediaNow, watchMedia } from "./92-ambience-takes.mjs";

const BATTLE = /\/ambience\/(battle(-\d+)?\.opus)/;

export default {
  name: "table-song",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, api, base, ids, root } = t;
    const table = ids.soundTableId;
    const steer = async (body) => {
      const response = await api.post(`${base}/api/campaigns/${table}/ambience`, { data: body });
      check(response.ok(), `${JSON.stringify(body)} answered ${response.status()}`);
    };
    const plant = () => {
      window.localStorage.setItem("odm_ambience_muted", "0");
      window.localStorage.setItem("odm_tts_muted", "1");
    };
    const other = await newContext(page.context().browser(), t.viewport, { app: t.app });
    try {
      await steer({ music: "none", bed: "none" });
      await steer({ repeat: { layer: "music", on: false } });
      await steer({ music: "battle" });
      for (const context of [page.context(), other]) {
        await context.addInitScript(plant);
        await context.addInitScript(watchMedia);
      }
      if (t.app) {
        await page.evaluate(plant);
        await page.evaluate(watchMedia);
      }
      await t.open(`/campaigns/${table}`);
      const theirs = await other.newPage();
      const seat = pageHarness({ page: theirs, base, ids: { ...ids, lead: ids.player }, app: t.app, viewport: t.viewport, outDir: path.dirname(t.shotPath("x")), tag: `table-song-${t.viewport}-player`, api: other.request });
      if (t.app) {
        await enterApp(theirs, new URL(page.url()).origin, base, { ...ids, lead: ids.player }, t.touch);
      } else {
        await signIn(other, base, ids.player, ids.password);
        await seeAllTours(other.request, base);
      }
      await seat.open(`/campaigns/${table}`);

      // The song a page is on: the last battle music it started that runs.
      const playing = async (seat) => {
        const entry = (await seat.evaluate(mediaNow)).findLast((one) => BATTLE.test(one.asked) && !one.paused && one.time > 0.1);
        return entry ? { song: BATTLE.exec(entry.asked)[1], index: entry.index } : null;
      };
      const together = (label, unlike) =>
        eventually(
          async () => {
            const [mine, yours] = [await playing(page), await playing(theirs)];
            return mine && yours && mine.song === yours.song && mine.song !== unlike ? mine.song : null;
          },
          { timeoutMs: 30_000, label },
        );
      // A second from the song's end, where the next one is started.
      const nearEnd = async (seat) => {
        const { index } = await playing(seat);
        await seat.evaluate((at) => {
          const element = window.__odmMedia[at].element;
          element.currentTime = Math.max(0, element.duration - 1);
        }, index);
      };
      const press = (locator) => (t.touch ? locator.tap() : locator.click());
      const open = async (seat) => {
        // On a phone the header folds the sound into the table's menu.
        const speaker = seat.locator(`${root}button[aria-label="Sound"]`).locator("visible=true").first();
        if (!(await speaker.count())) {
          await press(seat.locator(`${root}button[aria-label="Table menu"]`).locator("visible=true").first());
          await press(seat.getByRole("menuitem", { name: /^Sound/ }).first());
        } else {
          await press(speaker);
        }
        const dialog = seat.getByRole("dialog", { name: "Sound" });
        await eventually(() => dialog.isVisible(), { label: "the Sound panel" });
        return dialog;
      };
      // The gesture each browser wants before sound.
      await page.keyboard.press("Escape");
      await theirs.keyboard.press("Escape");
      const first = await together("both seats on one song");

      const mine = await open(page);
      const yours = await open(theirs);
      const next = (dialog) => dialog.getByRole("button", { name: "Next music take" });
      await press(next(mine));
      const second = await together("the lead's Next moving both", first);

      await press(next(yours));
      await eventually(async () => (await playing(theirs))?.song !== second, { label: "the player on a song of their own" });
      await eventually(() => yours.getByText("just for you").isVisible(), { label: "the panel saying so" });
      check(await yours.getByText("just for you").evaluate((line) => line.scrollWidth <= line.clientWidth), "and all of it can be read");
      await sleep(500);
      check((await playing(page)).song === second, "the lead's music stays");
      check(!(await mine.getByText("just for you").count()), "the lead's panel says nothing of it");
      await theirs.screenshot({ path: t.shotPath("player") });
      await nearEnd(theirs);
      await together("the player back with the table at their song's end");
      check((await playing(theirs)).song === second, "on the song the table is still on");

      // The table takes a song as ended only once it has played a while.
      await sleep(5_000);
      await nearEnd(theirs);
      const third = await together("one device's song ending and both going on", second);
      check(!(await yours.getByText("just for you").count()), "and nobody is apart");

      const repeat = mine.getByRole("button", { name: "Repeat the song" });
      await press(repeat);
      await eventually(async () => (await repeat.getAttribute("aria-pressed")) === "true", { label: "Repeat pressed" });
      await eventually(() => yours.getByText("on repeat").isVisible(), { label: "the player told it repeats" });
      check(!(await yours.getByRole("button", { name: "Repeat the song" }).count()), "a player has nothing left to repeat");
      await sleep(5_000);
      await nearEnd(theirs);
      await sleep(2_500);
      check((await playing(theirs)).song === third && (await playing(page)).song === third, "the song comes back for both");
      const wore = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
      for (const theme of ["dark", "light"]) {
        await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
        await untilStill(page);
        await t.shot(theme === "dark" ? "lead" : "lead-day");
        const violations = await axeViolations(page, '[role="dialog"]');
        check(!violations.length, `axe, ${theme}: ${JSON.stringify(violations)}`);
      }
      await page.evaluate((value) => (document.documentElement.dataset.theme = value), wore);
      await press(repeat);
      await eventually(async () => (await repeat.getAttribute("aria-pressed")) === "false", { label: "Repeat released" });
    } finally {
      await steer({ repeat: { layer: "music", on: false } }).catch(() => {});
      await steer({ music: "none", bed: "none" }).catch(() => {});
      await other.close().catch(() => {});
    }
  },
};
