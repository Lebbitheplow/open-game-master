// Audit F8: a raised X-card that never reached the table left no trace. The
// press was sent and forgotten, so a player who used the safety tool while
// the server was failing believed the table had been paused. A refused or
// failed raise now says so in the composer's error line, by the button.
import { check, eventually } from "../lib.mjs";

const scenario = {
  name: "xcard-refused",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids } = t;
    const XCARD = /\/api\/campaigns\/[^/]+\/safety\/x-card$/;
    let asked = 0;
    await page.route(XCARD, async (route) => {
      asked += 1;
      await route.fulfill({ status: 503, contentType: "text/html", body: "<html>Service unavailable</html>" });
    });
    try {
      await t.open(`/campaigns/${ids.quietId}`);
      const button = page.locator(`${root}button[aria-label="Raise the X-card"]`).locator("visible=true").first();
      await button.waitFor({ state: "visible", timeout: 30_000 });
      await t.tap(button);
      const line = page.locator(`${root}p`).filter({ hasText: /The X-card was not raised\./ }).locator("visible=true");
      await eventually(() => line.count(), { timeoutMs: 15_000, label: "the table saying the X-card was not raised" });
      check(asked === 1, `the press was sent once (${asked})`);
      check(/The server answered 503\./.test(await line.first().innerText()), "the line says what the server answered");
      await t.shot("refused");
      // The injected 503 is the point; every other 5xx is still reported.
      const index = t.fails.findIndex((fail) => /^status 503 \/api\/campaigns\/[^/]+\/safety\/x-card$/.test(fail));
      check(index !== -1, "the injected 503 was observed");
      t.fails.splice(index, 1);
    } finally {
      await page.unroute(XCARD);
    }
  },
};

export default scenario;
