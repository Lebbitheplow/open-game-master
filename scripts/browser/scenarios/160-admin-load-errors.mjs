// Audit F9: Admin > Server settings whose first read fails (a proxy's 502
// while the server restarts) drew its loading skeleton for good. It now says
// the settings did not load, and Try again draws them.
import { check, eventually } from "../lib.mjs";

const scenario = {
  name: "admin-load-errors",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root } = t;
    const SETTINGS = /\/api\/admin\/settings$/;
    let failing = true;
    await page.route(SETTINGS, async (route) => {
      if (failing && route.request().method() === "GET") {
        await route.fulfill({ status: 502, contentType: "text/html", body: "<html>Bad gateway</html>" });
      } else {
        await route.continue();
      }
    });
    try {
      await t.open("/admin");
      const alert = page.locator(`${root}[role="alert"]`).filter({ hasText: /did not load/ }).locator("visible=true");
      await eventually(() => alert.count(), { timeoutMs: 30_000, label: "Admin saying the settings did not load" });
      check(/The server answered 502\./.test(await alert.first().innerText()), "the line says what the server answered");
      check((await page.locator(`${root}#admin-speech`).count()) === 0, "no half-drawn settings under the error");
      await t.shot("failed");
      failing = false;
      await t.tap(alert.first().locator("button").filter({ hasText: /Try again/ }).first());
      await eventually(() => page.locator(`${root}#admin-speech`).count(), { timeoutMs: 30_000, label: "the settings after Try again" });
      check((await alert.count()) === 0, "the error leaves once the settings load");
      // The injected 502 is the point; every other 5xx is still reported.
      for (let index = t.fails.length - 1; index >= 0; index -= 1) {
        if (t.fails[index] === "status 502 /api/admin/settings") t.fails.splice(index, 1);
      }
    } finally {
      await page.unroute(SETTINGS);
    }
  },
};

export default scenario;
