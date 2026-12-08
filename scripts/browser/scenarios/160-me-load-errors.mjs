// Audit F1: a reload while the server restarts (a proxy's 502 for
// /api/auth/me) is not a sign-out. The home page drew the sign-in door and
// the admin panel said "Admins only." to an admin who was signed in all
// along; each now says the server did not answer, and Try again opens it.
import { check, eventually } from "../lib.mjs";

const scenario = {
  name: "me-load-errors",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root } = t;
    let failing = true;
    await page.route(/\/api\/auth\/me$/, async (route) => {
      if (failing) {
        await route.fulfill({ status: 502, contentType: "text/html", body: "<html>Bad gateway</html>" });
      } else {
        await route.continue();
      }
    });
    // The injected 502s are the point of the scenario; every other 5xx is
    // still reported.
    const forgive = () => {
      for (let index = t.fails.length - 1; index >= 0; index -= 1) {
        if (t.fails[index] === "status 502 /api/auth/me") t.fails.splice(index, 1);
      }
    };
    // This page's own line: the admin panel has alerts of its own once it draws.
    const alert = page.locator(`${root}[role="alert"]`).filter({ hasText: /did not answer as it should/ }).locator("visible=true");
    const again = page.locator(`${root}button`).filter({ hasText: /^Try again$/ }).locator("visible=true");
    try {
      for (const [path, wrong, right] of [
        ["/admin", /Admins only/, `${root}#admin-speech`],
        ["/settings", /to manage your account|session at this server ended/, `${root}#settings-profile`],
      ]) {
        failing = true;
        await t.open(path);
        await eventually(() => alert.count(), { timeoutMs: 30_000, label: `${path} saying the server did not answer` });
        const body = await page.locator(root || "body").first().innerText();
        check(!wrong.test(body), `${path} does not claim the viewer is signed out or no admin`);
        failing = false;
        await t.tap(again.first());
        await eventually(() => page.locator(right).count(), { timeoutMs: 30_000, label: `${path} after Try again` });
        check((await alert.count()) === 0, `${path} drops the error once the server answers`);
        forgive();
      }
      // The home page has its own frame: no sign-in form over a failed answer.
      if (!t.app) {
        failing = true;
        await t.open("/");
        await eventually(() => alert.count(), { timeoutMs: 30_000, label: "the home page saying the server did not answer" });
        check((await page.locator('input[type="password"]').count()) === 0, "the home page draws no sign-in form");
        failing = false;
        await t.tap(again.first());
        await eventually(async () => (await alert.count()) === 0, { timeoutMs: 30_000, label: "the home page after Try again" });
        check((await page.locator('input[type="password"]').count()) === 0, "the signed-in home, not the door");
        forgive();
      }
    } finally {
      forgive();
      await page.unroute(/\/api\/auth\/me$/);
    }
  },
};

export default scenario;
