// A temporary failure must not look like a missing character; retry opens it.
import { check, eventually } from "../lib.mjs";

const scenario = {
  name: "character-editor-load-errors",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids } = t;
    const path = new RegExp(`/api/characters/${ids.library}$`);
    let failure = 503;
    await page.route(path, async (route) => {
      if (failure) {
        const status = failure;
        failure = 0;
        await route.fulfill({ status, json: { error: "unavailable" } });
      } else await route.continue();
    });
    try {
      await t.open(`/characters/${ids.library}/edit`);
      const alert = page.locator(`${root}[role="alert"]`).locator("visible=true");
      await eventually(() => alert.count(), { timeoutMs: 30000, label: "the loading error" });
      check(/server could not load/i.test(await alert.first().innerText()), "a server failure is explained");
      // This response is deliberately injected; keep reporting every other 5xx.
      const expected = `status 503 /api/characters/${ids.library}`;
      const index = t.fails.indexOf(expected);
      check(index !== -1, "the injected 503 was observed");
      t.fails.splice(index, 1);
      await t.tap(page.locator(`${root}button`).filter({ hasText: /^Try again$/ }).locator("visible=true").first());
      const builder = page.locator(`${root}[data-builder-root]`).locator("visible=true");
      await eventually(() => builder.count(), { timeoutMs: 30000, label: "the editor after retry" });
      failure = 404;
      await t.reload();
      await eventually(() => alert.count(), { timeoutMs: 30000, label: "the missing or inaccessible character" });
      check(/not found or you do not have access/i.test(await alert.first().innerText()), "a 404 does not reveal ownership");
      await t.tap(page.locator(`${root}button`).filter({ hasText: /^Try again$/ }).locator("visible=true").first());
      await eventually(() => builder.count(), { timeoutMs: 30000, label: "the editor after retrying a 404" });
    } finally {
      await page.unroute(path);
    }
  },
};

export default scenario;
