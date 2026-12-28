// In a fight on a phone the header, the round, the modes, the box and the
// tabs each take one row, so the chronicle keeps the rest of the screen. The
// seeded table is already in a fight on the hero's turn, and the quiet table
// keeps the rows it had: the combat rows are only for combat. Every figure the
// checks report is a measured box, at two phone sizes, by night and by day.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

const SIZES = [
  { width: 412, height: 892, name: "412x892" },
  { width: 360, height: 640, name: "360x640" },
];
const HEADER_MAX = 64;
const BANNER_MAX = 56;
const MODES_MAX = 40.5;
const EMPTY_BOX_MAX = 56;
const TABS_MAX = 64;
const FINGER = 40;
const TOLERANCE = 0.5;

const round = (value) => Math.round(value * 10) / 10;

const scenario = {
  name: "phone-fight-rows",
  viewports: ["phone"],
  async run(t) {
    const { page, root, ids } = t;
    const header = page.locator(`${root}header.cine-header`).first();
    const banner = page.locator(`${root}.session-banner[data-tone="blood"]:not(.test-fight-banner)`).locator("visible=true").first();
    const log = page.locator(`${root}.cine-chat > .session-transcript`).first();
    const modes = page.locator(`${root}[data-tour="composer-modes"]`).locator("visible=true").first();
    const well = page.locator(`${root}[data-tour="composer-input"]`).locator("visible=true").first();
    const box = well.locator("textarea").first();
    const send = well.getByRole("button", { name: "Send", exact: true }).first();
    const tabs = page.locator(`${root}nav.cine-bottombar`).locator("visible=true").first();

    const boxOf = async (locator, label) => {
      const rect = await locator.boundingBox();
      check(rect, `${label} is on the screen`);
      return {
        left: rect.x,
        top: rect.y,
        right: rect.x + rect.width,
        bottom: rect.y + rect.height,
        width: rect.width,
        height: rect.height,
      };
    };
    const tapBoxes = (locator) =>
      locator.evaluateAll((nodes) =>
        nodes
          .filter((node) => node.checkVisibility() && node.getBoundingClientRect().width > 0)
          .map((node) => {
            const rect = node.getBoundingClientRect();
            return {
              name: (node.getAttribute("aria-label") || node.textContent || node.tagName).trim().replace(/\s+/g, " ").slice(0, 28),
              left: rect.left,
              top: rect.top,
              right: rect.right,
              bottom: rect.bottom,
              width: rect.width,
              height: rect.height,
            };
          }),
      );
    const checkTaps = (boxes, where, size) => {
      check(boxes.length > 0, `${where} has a button to measure`);
      for (const tap of boxes) {
        check(
          tap.width >= FINGER - TOLERANCE && tap.height >= FINGER - TOLERANCE,
          `${where}: "${tap.name}" measures ${round(tap.width)}x${round(tap.height)} px (at least 40x40)`,
        );
        check(
          tap.left >= -TOLERANCE && tap.top >= -TOLERANCE && tap.right <= size.width + TOLERANCE && tap.bottom <= size.height + TOLERANCE,
          `${where}: "${tap.name}" leaves the screen at ${round(tap.left)},${round(tap.top)} to ${round(tap.right)},${round(tap.bottom)} in ${size.name}`,
        );
      }
    };
    const openTable = async (campaignId) => {
      await t.open(`/campaigns/${campaignId}`);
      const tab = page.locator(`${root}nav.cine-bottombar`).getByRole("button", { name: "Table", exact: true }).first();
      await eventually(() => tab.count(), { timeoutMs: 30_000, label: "the Table tab" });
      await t.tap(tab);
      await eventually(async () => (await tab.getAttribute("aria-current")) === "page", {
        timeoutMs: 30_000,
        label: "the Table view",
      });
      await eventually(async () => (await log.count()) > 0 && (await box.count()) > 0, {
        timeoutMs: 30_000,
        label: "the table's chronicle and box",
      });
      await untilStill(page);
    };

    try {
      await openTable(ids.campaignId);
      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        for (const theme of ["dark", "light"]) {
          const where = `${size.name} in the ${theme} theme`;
          await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
          await box.fill("");
          await untilStill(page);

          const head = await boxOf(header, `the header at ${where}`);
          check(head.height <= HEADER_MAX + TOLERANCE, `the header is ${round(head.height)} px tall at ${where} (at most 64)`);
          checkTaps(await tapBoxes(header.locator("button, a")), `the header at ${where}`, size);

          const notice = await boxOf(banner, `the round notice at ${where}`);
          check(notice.height <= BANNER_MAX + TOLERANCE, `the round notice is ${round(notice.height)} px tall at ${where} (at most 56)`);
          const noticeTitle = await banner.locator(".session-banner-title").first().evaluate((node) => {
            const rect = node.getBoundingClientRect();
            return { height: rect.height, size: Number.parseFloat(getComputedStyle(node).fontSize) };
          });
          check(
            noticeTitle.height < noticeTitle.size * 1.6,
            `the round title stays on one line at ${where} (${round(noticeTitle.height)} px tall at ${round(noticeTitle.size)} px type)`,
          );
          const noticeButtons = await tapBoxes(banner.locator("button"));
          checkTaps(noticeButtons, `the round notice at ${where}`, size);
          for (const tap of noticeButtons) {
            check(
              tap.left >= notice.left - TOLERANCE && tap.right <= notice.right + TOLERANCE && tap.top >= notice.top - TOLERANCE && tap.bottom <= notice.bottom + TOLERANCE,
              `the round's "${tap.name}" stays inside the notice at ${where} (${JSON.stringify(tap)} in ${JSON.stringify(notice)})`,
            );
          }

          const modeRow = await boxOf(modes, `the modes at ${where}`);
          check(modeRow.height <= MODES_MAX + TOLERANCE, `the modes take ${round(modeRow.height)} px at ${where} (one row of 40)`);
          const modeButtons = await tapBoxes(modes.locator("button"));
          checkTaps(modeButtons, `the modes at ${where}`, size);
          const modeCut = await modes.locator("button").evaluateAll((nodes) =>
            nodes.filter((node) => node.checkVisibility() && node.scrollWidth > node.clientWidth + 1).map((node) => (node.textContent ?? "").trim()),
          );
          check(modeCut.length === 0, `no mode word is cut at ${where} (${modeCut.join(", ")})`);

          const empty = await boxOf(well, `the empty box at ${where}`);
          check(empty.height <= EMPTY_BOX_MAX + TOLERANCE, `the empty box is ${round(empty.height)} px tall at ${where} (at most 56)`);
          const wellButtons = await tapBoxes(well.locator("button"));
          check(wellButtons.length >= 2, `the box keeps its two buttons at ${where} (${wellButtons.length})`);
          checkTaps(wellButtons, `the box at ${where}`, size);
          const field = await boxOf(box, `the field at ${where}`);
          check(field.right <= wellButtons[0].left + 0.5, `the field ends left of the box's buttons at ${where} (${round(field.right)} px, the first button at ${round(wellButtons[0].left)})`);

          const bar = await boxOf(tabs, `the tabs at ${where}`);
          check(bar.height <= TABS_MAX + TOLERANCE, `the tabs are ${round(bar.height)} px tall at ${where} (at most 64)`);
          checkTaps(await tapBoxes(tabs.locator("button")), `the tabs at ${where}`, size);
          const tabCut = await tabs.locator("button > .eyebrow").evaluateAll((nodes) =>
            nodes.filter((node) => node.checkVisibility() && node.scrollWidth > node.clientWidth + 1).map((node) => (node.textContent ?? "").trim()),
          );
          check(tabCut.length === 0, `every tab keeps its word at ${where} (${tabCut.join(", ")})`);
          // A cell under the pointer lifts, word and all, so measure each word against its own button.
          const tabWordHeights = await tabs.locator("button > .eyebrow").evaluateAll((nodes) =>
            nodes
              .filter((node) => node.checkVisibility())
              .map((node) => ({
                label: (node.textContent ?? "").trim(),
                gap: node.parentElement.getBoundingClientRect().bottom - node.getBoundingClientRect().bottom,
              })),
          );
          const tabWordGaps = tabWordHeights.map((entry) => entry.gap);
          check(
            tabWordGaps.length > 0 && Math.max(...tabWordGaps) - Math.min(...tabWordGaps) <= 0.5,
            `every tab word sits at the same height in its cell at ${where} (${tabWordHeights.map((entry) => `${entry.label}: ${round(entry.gap)}`).join(", ")})`,
          );

          for (const [label, selector] of [
            ["header", `${root}header.cine-header`],
            ["round", `${root}.session-banner[data-tone="blood"]:not(.test-fight-banner)`],
          ]) {
            const problems = await axeViolations(page, selector);
            check(problems.length === 0, `axe on the ${label} at ${where}: ${problems.map((problem) => `${problem.id} (${problem.nodes.join(", ")})`).join("; ")}`);
          }
          await t.shot(`${size.name}-${theme}`);

          await box.fill("The rain drums on the slate roof while the goblins argue in the yard below, and the lantern light spills across the wet stones. ".repeat(6));
          await untilStill(page);
          const grown = await boxOf(well, `the box with a long draft at ${where}`);
          const fieldGrown = await boxOf(box, `the field with a long draft at ${where}`);
          check(grown.height > empty.height + 1, `the box grows with a long draft at ${where} (${round(empty.height)} to ${round(grown.height)} px)`);
          check(fieldGrown.height <= 120 + TOLERANCE, `the field stops at 7.5rem at ${where} (${round(fieldGrown.height)} px)`);
          const sendLong = await boxOf(send, `Send with a long draft at ${where}`);
          const barLong = await boxOf(tabs, `the tabs with a long draft at ${where}`);
          check(sendLong.bottom <= barLong.top + TOLERANCE, `Send stays above the tabs at ${where} (${round(sendLong.bottom)} px, the tabs at ${round(barLong.top)} px)`);
          check(
            await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1),
            `the table does not scroll sideways with a long draft at ${where}`,
          );
          await t.shot(`${size.name}-${theme}-typing`);
          await box.fill("");
          await untilStill(page);
        }
      }
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));

      // On the smallest phone, with several strips over the box, the desk
      // keeps room for the modes and the box (hand.css) and the column
      // scrolls: with no floor the box ran on under the tab bar.
      await page.setViewportSize({ width: 320, height: 568 });
      await page.evaluate((scope) => {
        const strip = document.createElement("div");
        strip.dataset.probeStrip = "";
        strip.style.cssText = "height: 140px; flex: none;";
        document.querySelector(`${scope}.session-compose-support`).prepend(strip);
      }, root);
      await untilStill(page);
      const desk = await boxOf(page.locator(`${root}.session-desk`).first(), "the desk at 320x568");
      const crowded = await boxOf(well, "the box at 320x568");
      check(crowded.bottom <= desk.bottom + TOLERANCE, `the box stays inside its desk at 320x568 (${round(crowded.bottom)} px, the desk ends at ${round(desk.bottom)})`);
      await page.evaluate(() => document.querySelector("[data-probe-strip]")?.remove());

      // A table without a fight keeps the rows it had: the header still takes
      // its two rows of painted furniture.
      await page.setViewportSize({ width: 360, height: 640 });
      await openTable(ids.quietId);
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
      await untilStill(page);
      const quietHead = await boxOf(header, "the quiet table's header");
      check(quietHead.height > 90, `the quiet table's header keeps its two rows at 360x640 (${round(quietHead.height)} px, more than 90)`);
      await untilStill(page);
      await t.shot("quiet-360x640-dark");
    } finally {
      await page.setViewportSize({ width: 412, height: 892 }).catch(() => {});
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark")).catch(() => {});
    }
  },
};

export default scenario;
