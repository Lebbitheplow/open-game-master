// A feature that moves another creature picks that creature and its square on
// its card, and the spend makes the move (issue 1773, second half:
// src/lib/battlemap/hand-paid-move.ts). One table per row: Telekinetic
// Movement and Hidden Paths' touch (the creature, then its square), Benign
// Transposition (the creature swapped with), Crescent Moon and Misty Wanderer
// (the holder's square, and who comes). Raised, each card offers the one ally
// in its reach and not the one out of it; played, the board shows the move
// with no second call. Desktop and phone, night and day.
import { check, eventually, sleep, untilStill } from "../lib.mjs";

const visible = (locator) => locator.locator("visible=true");

// `card`: how its label starts. `option`: the pick the move belongs to, on a
// card that has several. `to`: the square tapped, or none for the swap.
// `moved`: who stands where afterwards, by the seed's names.
const ROWS = [
  { row: "telekinetic", card: "Telekinetic Movement", needsAim: true, to: [6, 5], moved: { near: [6, 5], holder: [3, 3] } },
  { row: "hiddenPaths", card: "Hidden Paths", option: /^\s*touch\s*$/i, needsAim: true, to: [4, 6], moved: { near: [4, 6], holder: [3, 3] } },
  { row: "benign", card: "Benign Transposition", needsAim: true, to: null, moved: { near: [3, 3], holder: [6, 3] } },
  { row: "crescent", card: "Lunar Phenomenon", needsAim: false, to: [9, 3], moved: { holder: [9, 3] }, beside: true },
  { row: "misty", card: "Misty Wanderer", needsAim: false, to: [8, 3], moved: { holder: [8, 3] }, beside: true },
];

export default {
  name: "paid-move-card",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    for (const { row, card: label, option, needsAim, to, moved, beside } of ROWS) {
      const table = ids.paidMoveTables[row][viewport];
      await t.open(`/campaigns/${table.id}`);
      const bottom = (name) => visible(page.locator(`${root}nav.cine-bottombar button, ${root}button, ${root}[role="tab"]`).filter({ hasText: name }));
      const toTable = async () => {
        const tab = bottom(/^\s*table\s*$/i);
        if (await tab.count()) await t.tap(tab.first());
      };
      const where = () =>
        page.evaluate(async ([campaignId, refs]) => {
          const { view } = await (await fetch(`/api/campaigns/${campaignId}/battle-map`)).json();
          return Object.fromEntries(Object.entries(refs).map(([who, refId]) => {
            const token = view.tokens.find((entry) => entry.refId === refId);
            return [who, token ? [token.x, token.y] : null];
          }));
        }, [table.id, { holder: table.holder, near: table.near, far: table.far }]);
      const before = await where();
      // A phone may open on the turn's board, which has no Hand: the Table tab does.
      await toTable();

      const cards = visible(page.locator(`${root}.hand-fan button.hand-card[aria-label^="${label},"]`));
      await eventually(() => cards.count(), { timeoutMs: 30_000, label: `${row}: the ${label} card` });
      check(!(await cards.first().isDisabled()), `${row}: the card can be played`);
      await sleep(3_500);
      await cards.first().scrollIntoViewIfNeeded();
      if (t.touch) {
        await t.tap(cards.first());
      } else {
        await cards.first().focus();
        await page.keyboard.press("Enter");
      }
      const aimBar = () => visible(page.locator(`${root}.hand-aim`));
      await eventually(() => aimBar().count(), { label: `${row}: the card raised, its aim bar open` });
      // Hidden Paths' own option moves the druid and asks for nobody: its
      // touch option is picked first.
      if (option) await t.tap(aimBar().first().locator("button").filter({ hasText: option }).first());
      // The chips: the ally in reach, and not the one out of it nor the holder.
      const chips = aimBar().first().locator("button.hand-target");
      await eventually(async () => (await chips.count()) === 1, { label: `${row}: one creature offered` });
      const names = await chips.allInnerTexts();
      check(/Bram Near/.test(names[0]) && !names.some((name) => /Odo Far/.test(name)), `${row}: the chips offered: ${JSON.stringify(names)}`);
      const commit = aimBar().first().locator("button").filter({ hasText: new RegExp(`^\\s*${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) }).last();
      check(await commit.isDisabled(), `${row}: the card went with nothing picked`);
      await page.mouse.move(1, 1);
      await untilStill(page);
      await t.shot(`${row}-raised`);
      const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await sleep(1_000);
      await untilStill(page);
      await t.shot(`${row}-raised-day`);
      await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);

      // The creature, on its chip.
      await t.tap(chips.first());
      await eventually(async () => (await chips.first().getAttribute("aria-pressed")) === "true", { label: `${row}: the creature picked` });
      if (to) {
        if (needsAim) check(await commit.isDisabled(), `${row}: the card went with no square`);
        // The square, on the board: under the Battle tab on a phone.
        const board = () => visible(page.locator(`${root}[aria-label^="Board view"]`)).first();
        if (!(await board().count())) {
          await t.tap(page.locator(`${root}nav.cine-bottombar button`).filter({ hasText: /battle/i }).first());
        }
        const square = board().locator(`rect[data-tile-x="${to[0]}"][data-tile-y="${to[1]}"]`).first();
        await eventually(() => square.count(), { timeoutMs: 30_000, label: `${row}: the square (${to}) on the board` });
        await t.tap(square);
        await sleep(500);
        await t.shot(`${row}-square`);
        await toTable();
        await eventually(() => aimBar().count(), { label: `${row}: the aim bar still open after the square` });
      }
      await eventually(async () => !(await commit.isDisabled()), { label: `${row}: the card ready with its picks` });
      await t.tap(commit);
      // The board shows the move: nobody made a second call.
      const want = { ...before, ...moved };
      await eventually(async () => {
        const now = await where();
        return Object.keys(moved).every((who) => String(now[who]) === String(want[who]));
      }, { timeoutMs: 30_000, label: `${row}: moved to ${JSON.stringify(moved)}` });
      const after = await where();
      check(String(after.far) === String(before.far), `${row}: the ally out of reach moved: ${JSON.stringify(after)}`);
      if (beside) {
        const gap = Math.max(Math.abs(after.holder[0] - after.near[0]), Math.abs(after.holder[1] - after.near[1]));
        check(gap === 1, `${row}: the creature who came is not beside the holder: ${JSON.stringify(after)}`);
      }
      await untilStill(page);
      await t.shot(`${row}-moved`);
    }
  },
};
