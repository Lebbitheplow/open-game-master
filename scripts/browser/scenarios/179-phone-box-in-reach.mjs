// On a phone's Table tab in a fight the message box lay under the tab bar
// while nothing was typed: at 360 by 640 with an offer over the box Send and
// the X-card were half behind it, and with Text size at 150% the whole box was
// below the window on any phone, so a tap on it changed tabs instead. With
// large text the tab bar's paintings stood on one another as well. The round
// and the other notices now scroll in what is left, and the box is in reach;
// the smallest phone at 150% scrolls the column to it.
import { check, eventually, openPanelTab, untilStill } from "../lib.mjs";

const SIZES = [
  { width: 360, height: 640, keyboard: 260 },
  { width: 412, height: 892, keyboard: 300 },
];

export default {
  name: "phone-box-in-reach",
  viewports: ["phone"],
  async run(t) {
    const { page, root, ids } = t;
    const well = page.locator(`${root}[data-tour="composer-input"]`).first();
    const box = well.locator("textarea").first();
    const send = well.locator('button[type="submit"]').first();
    const bar = page.locator(`${root}nav.cine-bottombar`).first();
    const onTop = (locator) => locator.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return Boolean(hit && (hit === node || node.contains(hit)));
    });
    const found = [];
    // A page of the site first: there is no storage to write to before one.
    await t.open("/characters");
    try {
      for (const scale of ["", "1.5"]) {
        await page.evaluate((value) => (value ? localStorage.setItem("odm.ui-scale", value) : localStorage.removeItem("odm.ui-scale")), scale);
        await t.open("/characters");
        await t.open(`/campaigns/${ids.campaignId}`);
        for (const { width, height, keyboard } of SIZES) {
          const where = `${width}x${height} at ${scale ? "150%" : "100%"}`;
          await page.setViewportSize({ width, height });

          // The Hand's heading takes two lines, so the cards are in view under
          // the board: its last button had a third line to itself.
          await openPanelTab(t, "battle");
          const head = page.locator(`${root}.board-hand-dock .hand-head`).first();
          await eventually(() => head.isVisible(), { timeoutMs: 30_000, label: `the Hand under the board at ${where}` });
          await untilStill(page);
          if (!scale) {
            const tall = await head.evaluate((node) => node.getBoundingClientRect().height);
            if (tall > 60) found.push(`${where}: the Hand's heading is ${Math.round(tall)} px tall`);
          }

          await t.tap(bar.getByRole("button", { name: "Table", exact: true }).first());
          await eventually(() => box.count(), { timeoutMs: 30_000, label: `the message box at ${where}` });
          await untilStill(page);
          // Playwright scrolls to what it measures only when asked; a reader
          // needs to on the smallest phone at 150% alone.
          if (scale && height < 700) await send.evaluate((node) => node.scrollIntoView({ block: "nearest" }));
          for (const [name, locator] of [["the box", box], ["Send", send]]) {
            if (!(await onTop(locator))) found.push(`${where}: ${name} is out of reach (${JSON.stringify(await locator.boundingBox())}, the bar ${JSON.stringify(await bar.boundingBox())})`);
          }
          const crowded = await bar.evaluate((node) => {
            const glyphs = [...node.querySelectorAll(".rail-glyph")].map((glyph) => glyph.getBoundingClientRect());
            return glyphs.some((glyph, index) => index && glyph.left < glyphs[index - 1].right - 1);
          });
          if (crowded) found.push(`${where}: the tab bar's paintings stand on one another`);
          await t.shot(`${width}-${scale || "1"}`);

          await t.tap(box);
          await page.setViewportSize({ width, height: height - keyboard });
          await eventually(async () => !(await bar.isVisible()), { label: `the bar standing down at ${where}` });
          await untilStill(page);
          for (const [name, locator] of [["the box", box], ["Send", send]]) {
            if (!(await onTop(locator))) found.push(`${where}, keyboard up: ${name} is out of reach (${JSON.stringify(await locator.boundingBox())})`);
          }
          await t.shot(`${width}-${scale || "1"}-keyboard`);
          await page.evaluate(() => document.activeElement?.blur?.());
          await page.setViewportSize({ width, height });
          await eventually(() => bar.isVisible(), { label: `the bar back at ${where}` });
        }
      }
      check(!found.length, found.join("\n"));
    } finally {
      await page.evaluate(() => localStorage.removeItem("odm.ui-scale")).catch(() => {});
    }
  },
};
