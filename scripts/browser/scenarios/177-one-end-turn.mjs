// A fight says each thing once. On a player's turn a wide screen offered End
// turn three times (the board's corner, a card in the Hand, the round's
// banner) and drew the order's faces twice; a phone had the map on its Battle
// tab and the cards on its Table tab, so a card was chosen on one screen and
// its target on another.
//
// Every size: one End turn on screen beside the board. A wide screen with the
// ribbon in its header draws no faces on the board. A phone deals the Hand
// under the board on the Battle tab, whole cards with a target in reach, and
// has it back in the desk, with its End turn card, on the Table tab. The
// cards grow with the reader's Text size and push nothing past the screen.
// On a laptop the grown cards would cover the whole board, so at 150% the
// Hand starts put away, End turn in reach over it, and opens when asked.
import { check, eventually, openPanelTab, untilStill } from "../lib.mjs";

export default {
  name: "one-end-turn",
  viewports: ["desktop", "laptop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    const phone = viewport === "phone";
    const sitDown = async () => {
      await t.open(`/campaigns/${ids.campaignId}`);
      if (phone) await openPanelTab(t, "battle");
    };
    await sitDown();
    const cards = page.locator(`${root}${phone ? ".board-hand-dock" : ".cine-fight-hand"} .hand-fan .hand-card`).locator("visible=true");
    await eventually(async () => (await cards.count()) >= 3, { timeoutMs: 30_000, label: "the cards beside the board" });
    await untilStill(page);

    const ends = page.locator(`${root}button`).filter({ hasText: /^\s*End turn\s*$/ }).locator("visible=true");
    const endCards = page.locator(`${root}.hand-card[data-card-id="basic:end-turn"]`).locator("visible=true");
    const offered = async () => (await ends.count()) + (await endCards.count());
    check((await offered()) === 1, `End turn is offered once beside the board (${await offered()})`);
    check((await page.locator(`${root}.board-endturn`).locator("visible=true").count()) === 1, "and it is the board's own button");

    if (viewport === "desktop") {
      check((await page.locator(`${root}.cine-ribbon-face`).locator("visible=true").count()) >= 2, "the header's ribbon shows the order");
      check((await page.locator(`${root}.board-view .board-plate`).locator("visible=true").count()) === 0, "the board does not draw the ribbon's faces again");
      check((await page.locator(`${root}.board-view [data-tour="battle-initiative"]`).locator("visible=true").count()) === 1, "the board keeps the round's line, which opens the order");
    }

    const width = () => cards.first().evaluate((node) => node.offsetWidth);
    const before = await width();
    if (phone) {
      const seen = await page.evaluate((sel) => {
        const at = (selector) => document.querySelector(`${sel}${selector}`)?.getBoundingClientRect();
        const [board, card] = [at(".board-dock .board-view"), at(".board-hand-dock .hand-card")];
        return { board: board && [board.top, board.bottom], card: card && [card.top, card.bottom], view: window.innerHeight };
      }, root);
      check(seen.board?.[1] - seen.board?.[0] >= 180, `the board keeps a height a figure can be tapped on (${JSON.stringify(seen)})`);
      check(seen.card?.[0] >= seen.board?.[1] && seen.card?.[0] < seen.view, `the cards are under the board and in view (${JSON.stringify(seen)})`);
      await t.shot("phone-battle");
    }

    // The table opened again at each size, which the website and the apps lay
    // alike (166-display-options.mjs moves the slider itself).
    const show = page.locator(`${root}button[aria-label="Show your hand"]`).locator("visible=true").first();
    const readAt = async (scale) => {
      await page.evaluate((value) => (value ? localStorage.setItem("odm.ui-scale", value) : localStorage.removeItem("odm.ui-scale")), scale);
      await t.open("/characters");
      await sitDown();
      if (scale && viewport === "laptop") {
        await eventually(() => show.count(), { timeoutMs: 30_000, label: "the Hand put away at large text" });
        await untilStill(page);
        check(await page.locator(`${root}.board-endturn`).evaluate((node) => {
          const box = node.getBoundingClientRect();
          const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          return node === top || node.contains(top);
        }), "End turn is in reach over the Hand put away");
        await t.shot("text-150-away");
        await t.tap(show);
      }
      await eventually(async () => (await cards.count()) >= 3, { timeoutMs: 30_000, label: "the cards back beside the board" });
      await untilStill(page);
    };
    await readAt("1.5");
    await eventually(async () => (await width()) > before * 1.4, { label: "the cards growing with Text size" });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(over <= 1, `at 150% nothing is pushed past the screen (${over}px)`);
    await t.shot("text-150");
    await page.evaluate(() => localStorage.removeItem("odm:hand-collapsed"));
    await readAt("");
    await eventually(async () => Math.abs((await width()) - before) <= 1, { label: "the cards back at 100%" });

    if (phone) {
      await t.tap(page.locator(`${root}nav.cine-bottombar button`).filter({ hasText: /^\s*Table\s*$/i }).first());
      await eventually(() => page.locator(`${root}.session-compose-hand .hand-card`).locator("visible=true").count(), { label: "the Hand back in the desk" });
      check((await offered()) >= 1, "End turn is in reach on the Table tab too");
    }
  },
};
