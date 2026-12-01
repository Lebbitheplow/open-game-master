// A check that fails with no dice says so at the table. A human in the dark
// asked for a Perception check by sight fails it outright (SRD 5.1, Vision
// and Light), and no dice are thrown, so no roll card is drawn: a table that
// had asked for the roll saw nothing and took it for the GM refusing to roll
// (a player's report, 2026-11-28). The engine now posts a line where the
// card would have been. At the seed's Dark Peek Tables the line is on the
// chronicle, whole, clean through axe, and legible by night and by day.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

export default {
  name: "autofail-line",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    const bench = ids.bench2.autofail[viewport];
    const setTheme = (mode) => page.evaluate((choice) => {
      window.localStorage.setItem("odm.theme", choice);
      // What applyTheme does: the app's screens do not reload between pages.
      document.documentElement.dataset.theme = choice;
      document.documentElement.style.colorScheme = choice;
    }, mode);
    await t.open(`/campaigns/${bench.id}`);
    // The fight's title card plays as the table opens; the shots wait it out.
    const title = page.getByText("Roll initiative", { exact: true }).locator("visible=true");
    await eventually(async () => (await title.count()) === 0, { timeoutMs: 30_000, label: "the title card gone" });
    const hide = page.locator(`${root}button`, { hasText: /^Hide$/i }).locator("visible=true").first();
    if (await hide.count()) {
      await t.tap(hide);
    }
    if (viewport === "phone") {
      const tab = page.locator(`${root}nav.cine-bottombar`).getByRole("button", { name: "Table", exact: true }).locator("visible=true").first();
      if (await tab.count()) {
        await t.tap(tab);
      }
    }
    const said = `${bench.name}'s Perception check fails automatically, with no dice to roll`;
    // The desk's Chronicle beside the board draws it in its own log; a phone's
    // table tab draws it as a system line.
    const shownIn = viewport === "phone" ? ".session-sysline" : ".cine-chronicle-log";
    const line = page.locator(`${root}${shownIn}`).getByText(said, { exact: false }).locator("visible=true").first();
    await eventually(() => line.isVisible(), { timeoutMs: 30_000, label: "the line where the card would have been" });
    await line.scrollIntoViewIfNeeded();
    await untilStill(page).catch(() => undefined);
    const text = ((await line.textContent()) ?? "").replace(/\s+/g, " ");
    check(/darkness: sees nothing without a light or darkvision\.$/.test(text.trim()), `the line says why, to its end (${text})`);
    const box = await line.boundingBox();
    const size = page.viewportSize();
    check(box && size && box.x >= 0 && box.x + box.width <= size.width + 1, `the line sits inside the window's width (${JSON.stringify(box)})`);
    // axe reads the first match of a selector, and the page holds more than
    // one log: what holds the line the scenario found is measured (on a
    // desk the Chronicle panel, whose painted ground leaves one entry's
    // contrast for a person to judge, which the shots are for).
    await line.evaluate((element) => (element.closest(".cine-chronicle-log")?.parentElement ?? element.parentElement ?? element).setAttribute("data-autofail-line", ""));
    for (const mode of ["dark", "light"]) {
      await setTheme(mode);
      await untilStill(page).catch(() => undefined);
      const found = await axeViolations(page, "[data-autofail-line]");
      check(!found.length, `axe on the line by ${mode === "dark" ? "night" : "day"}: ${found.map((entry) => entry.id).join(", ")}`);
      await t.shot(`line-${mode === "dark" ? "night" : "day"}`);
    }
    await setTheme("dark");
  },
};
