// Ask the GM on a phone. The open panel never gave way to the screen: on a
// short phone the question box and Ask lay under the tab bar, and with the
// keyboard up they were covered on every phone, where a table without a fight
// could not even scroll to them (reported in #1635). A keyboard cannot be
// raised here, so the window loses its height, as in 177-phone-keyboard.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

const SIZES = [
  { width: 320, height: 568, keyboard: 230 },
  { width: 360, height: 640, keyboard: 260 },
  { width: 360, height: 740, keyboard: 270 },
  { width: 412, height: 892, keyboard: 300 },
];
// About three lines of the story (hand.css, 4.5rem).
const STORY_FLOOR = 72;

export default {
  name: "phone-ask-panel",
  viewports: ["phone"],
  async run(t) {
    const { page, root, ids } = t;
    const dock = page.locator(`${root}[data-ask-dock]`).first();
    const row = dock.locator('button[data-tour="ask-dm"]').first();
    const field = dock.locator("textarea").first();
    const send = dock.locator('button[type="submit"]').first();
    const story = page.locator(`${root}.cine-chat > .session-transcript`).first();
    const box = page.locator(`${root}[data-tour="composer-input"] textarea`).first();
    const bar = page.locator(`${root}nav.cine-bottombar`).first();
    const cards = page.locator(`${root}.session-compose-hand .hand`).first();
    const endTurn = page.locator(`${root}.session-banner[data-tone="blood"] .session-banner-actions button`).first();
    const answers = dock.locator("[data-ask-list]").first();

    // Whole on the screen and under nothing, read at its top, middle and foot.
    const inReach = (locator) =>
      locator.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        if (rect.height <= 0 || rect.top < -1 || rect.bottom > window.innerHeight + 1) return false;
        return [rect.top + 4, (rect.top + rect.bottom) / 2, rect.bottom - 4].every((y) => {
          const hit = document.elementFromPoint((rect.left + rect.right) / 2, y);
          return Boolean(hit && (hit === node || node.contains(hit)));
        });
      });
    const shown = (locator) => locator.evaluate((node) => node.checkVisibility());
    const isOpen = async () => (await row.getAttribute("aria-expanded")) === "true";

    try {
      for (const [table, id] of [["the fight", ids.campaignId], ["a quiet table", ids.quietId]]) {
        await t.open(`/campaigns/${id}`);
        const tab = page.locator(`${root}nav.cine-bottombar`).getByRole("button", { name: "Table", exact: true }).first();
        await eventually(() => tab.count(), { timeoutMs: 30_000, label: "the Table tab" });
        await t.tap(tab);
        await eventually(async () => (await dock.count()) > 0 && (await box.count()) > 0, { timeoutMs: 30_000, label: "the Table view" });
        await untilStill(page);
        if (await isOpen()) await t.tap(row);

        for (const { width, height, keyboard } of SIZES) {
          const where = `${width}x${height} at ${table}`;
          await page.setViewportSize({ width, height });
          await box.fill("I hold the lantern high.");
          await untilStill(page);
          check(/ask the gm/i.test((await row.innerText()).trim()), `the row says Ask the GM at ${where}`);
          await t.tap(row);
          await eventually(isOpen, { label: `Ask open at ${where}` });
          await untilStill(page);
          check(await inReach(row), `the row that closes Ask is in reach at ${where}`);
          check(await inReach(field), `the question box is in reach at ${where} (${JSON.stringify(await field.boundingBox())})`);
          check(await inReach(send), `Ask is in reach at ${where} (${JSON.stringify(await send.boundingBox())})`);
          if (height > 568) {
            check(await shown(bar), `the tab bar stays without a keyboard at ${where}`);
            const room = await story.evaluate((node) => node.getBoundingClientRect().height);
            check(room >= STORY_FLOOR - 0.5, `the story keeps ${STORY_FLOOR} px beside Ask at ${where} (${Math.round(room)} px)`);
          }
          // The Hand gives way before the answers do: the fight's own one-row
          // rules once took that order back, and both lost half.
          if (id === ids.campaignId && height === 892) {
            const left = await cards.evaluate((node) => node.getBoundingClientRect().height);
            const cut = await answers.evaluate((node) => node.scrollHeight - node.clientHeight);
            check(cut <= 1 || left <= 24, `the Hand is down to its name before the answers are cut at ${where} (${Math.round(left)} px of Hand, ${cut} px of answers cut)`);
            check(await inReach(endTurn), `the round's End turn is whole beside Ask at ${where} (${JSON.stringify(await endTurn.boundingBox())})`);
          }
          if (width !== 320) await t.shot(`${id === ids.quietId ? "quiet" : "fight"}-${width}x${height}`);

          await field.focus();
          await page.setViewportSize({ width, height: height - keyboard });
          await untilStill(page);
          await eventually(() => inReach(field), { label: `the question box above the keyboard at ${where}` });
          await eventually(() => inReach(send), { label: `Ask above the keyboard at ${where}` });
          check(await field.evaluate((node) => node === document.activeElement), `the question box keeps the focus under the keyboard at ${where}`);
          if (width === 360) await t.shot(`${id === ids.quietId ? "quiet" : "fight"}-${width}x${height}-keyboard`);

          await page.setViewportSize({ width, height });
          await page.evaluate(() => document.activeElement?.blur?.());
          await untilStill(page);
          await t.tap(row);
          await eventually(async () => !(await isOpen()) && (await shown(box)), { label: `the message box back at ${where}` });
          check((await box.inputValue()) === "I hold the lantern high.", `the draft is kept while Ask is open at ${where}`);
          await box.fill("");
        }
      }

      await page.setViewportSize({ width: 360, height: 640 });
      await t.tap(row);
      for (const theme of ["dark", "light"]) {
        await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
        await untilStill(page);
        const found = await axeViolations(page, `${root}[data-ask-dock]`);
        check(!found.length, `axe finds nothing in the open panel in the ${theme} theme (${JSON.stringify(found).slice(0, 400)})`);
        await t.shot(`360x640-${theme}`);
      }
      await t.tap(row);
    } finally {
      await page.setViewportSize({ width: 412, height: 892 }).catch(() => {});
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark")).catch(() => {});
    }
  },
};
