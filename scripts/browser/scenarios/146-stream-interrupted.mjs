// PR #1256: a table whose live connection has stayed down says so above the
// table, keeps what it was showing, and takes the notice away once the
// connection is back. A drop that comes back in a moment says nothing: the
// notice waits out an ordinary reconnect (useCampaignStream's snapshot probe
// and streamWatchdog.ts's notice), so it never flashes over a blip.
// Only the live stream is taken away: its requests are refused, and the page
// is told it came back from the back-forward cache, which makes it drop the
// stream it had and open another (useCampaignStream's onPageShow). The
// snapshot route still answers, so the table itself has nothing to show for
// the dead stream but this notice.
import { check, eventually, sleep } from "../lib.mjs";

export default {
  name: "stream-interrupted",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids } = t;
    const STREAM = "**/api/campaigns/*/events*";
    const refuse = (route) => route.abort("connectionfailed");
    const drop = async () => {
      await page.route(STREAM, refuse);
      await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    };
    const restore = () => page.unroute(STREAM, refuse);
    const setTheme = (mode) => page.evaluate((choice) => {
      window.localStorage.setItem("odm.theme", choice);
      // What applyTheme does: the app's screens do not reload between pages.
      document.documentElement.dataset.theme = choice;
      document.documentElement.style.colorScheme = choice;
    }, mode);
    await t.open(`/campaigns/${ids.quietId}`);
    const log = page.locator(`${root}.session-transcript`).locator("visible=true").first();
    await log.waitFor({ state: "visible", timeout: 30_000 });
    const notice = page.getByRole("status").filter({ hasText: "Live connection interrupted" }).locator("visible=true");
    // The stream's first beat arrives as it opens.
    await sleep(2_000);
    check((await notice.count()) === 0, "a table that has just connected says nothing");
    try {
      // A blip: gone for a second, back well inside the wait.
      await drop();
      await sleep(1_000);
      await restore();
      for (let waited = 0; waited < 6_000; waited += 250) {
        check((await notice.count()) === 0, `a connection back within a moment showed the notice (${waited} ms after it returned)`);
        await sleep(250);
      }

      // Down for good: the notice arrives, and the table stays on screen.
      await drop();
      await eventually(() => notice.count(), { timeoutMs: 30_000, label: "the notice that the live connection is interrupted" });
      const said = (await notice.first().innerText()).replace(/\s+/g, " ");
      check(/The table may be out of date until the connection returns\./.test(said), `the notice says what it means for the table (${said})`);
      check(await log.isVisible(), "the table keeps what it was showing");
      check((await notice.count()) === 1, "one notice, not one for each failed retry");
      const box = await notice.first().boundingBox();
      const view = page.viewportSize();
      check(box && box.x >= 0 && box.x + box.width <= view.width + 1, "the notice fits the width of the screen");
      // The banner's entrance has finished before the picture is taken.
      await sleep(800);
      await t.shot("interrupted");
      await setTheme("light");
      await t.shot("interrupted-day");
      await setTheme("dark");

      await restore();
      await eventually(() => notice.count().then((count) => count === 0), { timeoutMs: 45_000, label: "the notice gone once the connection is back" });
      check(await log.isVisible(), "the table is still there after the connection returns");
      await t.shot("restored");
    } finally {
      await restore().catch(() => undefined);
      await page.evaluate(() => {
        window.localStorage.removeItem("odm.theme");
        delete document.documentElement.dataset.theme;
        document.documentElement.style.colorScheme = "";
      }).catch(() => undefined);
    }
  },
};
