// Selecting built-in speech should never download the model by itself.
// This works with or without an installed pack and leaves saved settings alone.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

const builtinKokoro = {
  name: "builtin-kokoro",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root } = t;
    const section = page.locator(root + "#admin-speech").first();
    let downloads = 0;
    const watch = (request) => {
      if (request.method() === "POST" && request.url().includes("/api/admin/kokoro")) downloads++;
    };
    page.on("request", watch);
    try {
      await t.open("/admin");
      const select = section.getByRole("button", { name: "Narration server", exact: true });
      await select.waitFor({ timeout: 30_000 });
      await select.scrollIntoViewIfNeeded();
      await select.press("Enter");
      await t.tap(page.getByRole("menuitemradio", { name: "Built-in Kokoro (English)" }).first());
      const card = section.locator("[data-builtin-kokoro]");
      await eventually(async () => /Download Kokoro|Kokoro is installed/i.test(await card.innerText()), { label: "built-in Kokoro status", timeoutMs: 20_000 });
      for (const theme of ["dark", "light"]) {
        await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
        await card.evaluate((el) => el.scrollIntoView({ block: "center" }));
        await untilStill(page);
        await t.shot("kokoro-" + theme);
        check(await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), "the download fits the screen");
        const found = await axeViolations(page, "[data-builtin-kokoro]");
        check(!found.length, JSON.stringify(found).slice(0, 800));
      }
      check(downloads === 0, "choosing the provider did not download a model");
      check(!(await section.getByText("Kokoro server URL", { exact: true }).count()), "no address is needed");
    } finally {
      page.off("request", watch);
    }
  },
};

export default builtinKokoro;
