// A feature that moves another creature picks that creature and its square on
// its card, and the spend makes the move (issue 1773, second half:
// src/lib/battlemap/hand-paid-move.ts). One table per row: Telekinetic
// Movement and Hidden Paths' touch (the creature, then its square), Benign
// Transposition (the creature swapped with), Crescent Moon and Misty Wanderer
// (the holder's square, and who comes). Raised, each card offers the one ally
// in its reach and not the one out of it; played, one line carries the
// creature and the square. Desktop and phone, night and day. The GM's own
// hero picks the same way, and on a desktop one row takes its square from the
// keyboard: the card does not go without it, so every seat has to reach it.
import { check, eventually, sleep, untilStill } from "../lib.mjs";

const visible = (locator) => locator.locator("visible=true");

// `card`: how its label starts. `option`: the pick the move belongs to, on a
// card that has several. `to`: the square tapped, or none for the swap.
const ROWS = [
  { row: "telekinetic", card: "Telekinetic Movement", needsAim: true, to: [6, 5], keys: true },
  { row: "gm", card: "Telekinetic Movement", needsAim: true, to: [6, 5], runs: true },
  { row: "hiddenPaths", card: "Hidden Paths", option: /^\s*touch\s*$/i, needsAim: true, to: [4, 6] },
  { row: "benign", card: "Benign Transposition", needsAim: true, to: null },
  { row: "crescent", card: "Lunar Phenomenon", needsAim: false, to: [9, 3] },
  { row: "misty", card: "Misty Wanderer", needsAim: false, to: [8, 3] },
];

export default {
  name: "paid-move-card",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    for (const { row, card: label, option, needsAim, to, keys, runs } of ROWS) {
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
      // A phone folds the Hand once a card has been played from it: the
      // header opens it again.
      await sleep(1_000);
      const fold = visible(page.locator(`${root}section[aria-label="Your hand"] button[aria-expanded="false"]`));
      if (!(await cards.count()) && (await fold.count())) await t.tap(fold.first());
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
      // Off the cards for the picture. A phone has no mouse, and one left here
      // would take the pointer back from the board after every tap.
      if (!t.touch) await page.mouse.move(1, 1);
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
        // The topmost square of that tile takes the tap: a layer under it
        // (a player's movement range) has a square of the same tile.
        const square = board().locator(`rect[data-tile-x="${to[0]}"][data-tile-y="${to[1]}"]`).last();
        await eventually(() => square.count(), { timeoutMs: 30_000, label: `${row}: the square (${to}) on the board` });
        if (keys && !t.touch) {
          // From the holder at (3,3): three right, two down, and Enter.
          await board().focus();
          for (const key of ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowDown", "ArrowDown"]) await page.keyboard.press(key);
          await eventually(() => page.evaluate((spot) => [...document.querySelectorAll('[aria-live="polite"]')].some((line) => (line.textContent ?? "").startsWith(spot)), `(${to[0]}, ${to[1]})`), { label: `${row}: the square the keys reached is said` });
          await t.shot(`${row}-keys`);
          await page.keyboard.press("Enter");
        } else {
          await t.tap(square);
          // A finger's first tap shows the square and its second takes it
          // (BattleMapGrid.tsx); the website's run clicks with a mouse.
          if (t.touch && t.app) {
            // It says so, or the card looks as if it did nothing.
            const again = `Tap (${to[0]},${to[1]}) again to confirm.`;
            await eventually(() => visible(page.locator(`${root}p`).filter({ hasText: again })).count(), { label: `${row}: the board asks for the second tap` });
            await t.shot(`${row}-again`);
            await sleep(700);
            await t.tap(square);
            await eventually(async () => !(await visible(page.locator(`${root}p`).filter({ hasText: again })).count()), { label: `${row}: and stops asking once it is taken` });
          }
        }
        await sleep(500);
        await t.shot(`${row}-square`);
        await toTable();
        await eventually(() => aimBar().count(), { label: `${row}: the aim bar still open after the square` });
      }
      await eventually(async () => !(await commit.isDisabled()), { label: `${row}: the card ready with its picks` });
      // What the card sends: the creature and the square in one play.
      const sent = new RegExp(`I use [^.]*Bram Near${to ? `[^.]*\\(${to[0]},\\s*${to[1]}\\)` : ""}`);
      const words = `its creature${to ? ` and (${to})` : ""}`;
      check(sent.test((await aimBar().first().textContent()) ?? ""), `${row}: the card says it sends ${words}`);
      await t.tap(commit);
      await eventually(async () => !(await aimBar().count()), { timeoutMs: 30_000, label: `${row}: the aim bar closed after the play` });
      // A player's play is posted, and read once the card and its own words
      // are gone. The table's GM is a person, so the play waits for them, and
      // nothing has moved yet; the move the engine makes of this same play is
      // scripts/test-enforce-paid-move-cards.mjs. A GM's is made at once and
      // posts no line.
      if (!runs) {
        await eventually(() => page.evaluate((source) => new RegExp(source).test(document.body.textContent ?? ""), sent.source), { timeoutMs: 30_000, label: `${row}: the play posted with ${words}` });
      }
      // A GM's own play waits for nobody: the friend stands on the square.
      const wanted = JSON.stringify(runs ? { ...before, near: to } : before);
      await eventually(async () => JSON.stringify(await where()) === wanted, { label: `${row}: the tokens stand at ${wanted}` });
      await untilStill(page);
      await t.shot(`${row}-played`);
    }
  },
};
