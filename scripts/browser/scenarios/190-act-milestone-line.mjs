// An act's end is a milestone, and the table reads it. A short campaign paid
// a third of a level an act and met its finale at the level it began (arc
// run, 2026-12-26); the end of an act now brings every hero to the level the
// story's pace calls for (src/lib/dm/story-xp.ts), and says so in a line
// under the act's close. At the seed's Act's End Tables the line is in the
// chat, whole, inside the window, clean through axe, and legible by night
// and by day; and the hero it names is offered the level.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

export default {
  name: "act-milestone-line",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    const bench = ids.bench2.actMilestone[viewport];
    const setTheme = (mode) => page.evaluate((choice) => {
      window.localStorage.setItem("odm.theme", choice);
      // What applyTheme does: the app's screens do not reload between pages.
      document.documentElement.dataset.theme = choice;
      document.documentElement.style.colorScheme = choice;
    }, mode);
    await t.open(`/campaigns/${bench.id}`);
    if (viewport === "phone") {
      const tab = page.locator(`${root}nav.cine-bottombar`).getByRole("button", { name: "Table", exact: true }).locator("visible=true").first();
      if (await tab.count()) {
        await t.tap(tab);
      }
    }
    const line = page.locator(`${root}.session-sysline`).getByText(bench.line, { exact: false }).locator("visible=true").first();
    await eventually(() => line.isVisible(), { timeoutMs: 30_000, label: "the act's end line in the chat" });
    await line.scrollIntoViewIfNeeded();
    await untilStill(page).catch(() => undefined);
    const text = ((await line.textContent()) ?? "").replace(/\s+/g, " ").trim();
    check(/^The act's end brings Grusha Ashtusk and Pip Tansy the experience for a new level: you can now take level \d+ from your sheet\.$/.test(text), `the line names who and what to do, to its end (${text})`);
    const box = await line.boundingBox();
    const size = page.viewportSize();
    check(box && size && box.x >= 0 && box.x + box.width <= size.width + 1, `the line sits inside the window's width (${JSON.stringify(box)})`);
    // It follows the act's close, which is what it belongs to.
    const order = await page.locator(`${root}.session-sysline`).locator("visible=true").allTextContents();
    const close = order.findIndex((entry) => /Act I, "What the Water Remembered", comes to a close/.test(entry));
    const told = order.findIndex((entry) => entry.includes("The act's end brings"));
    check(close >= 0 && told > close, `the line follows the act's close (${close}, ${told})`);
    await line.evaluate((element) => (element.closest(".session-sysline") ?? element).setAttribute("data-act-milestone-line", ""));
    for (const mode of ["dark", "light"]) {
      await setTheme(mode);
      await untilStill(page).catch(() => undefined);
      const found = await axeViolations(page, "[data-act-milestone-line]");
      check(!found.length, `axe on the line by ${mode === "dark" ? "night" : "day"}: ${found.map((entry) => entry.id).join(", ")}`);
      await t.shot(`line-${mode === "dark" ? "night" : "day"}`);
    }
    await setTheme("dark");
  },
};
