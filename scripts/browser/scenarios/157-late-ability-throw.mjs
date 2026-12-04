// A throw of the ability dice that the server answers after the player has
// picked another method: the scores set that other way stay as they are, and
// the six the server threw (and keeps) wait in the tray for a return to 4d6.
// The server's answer is held back here until the method has changed.
import { check, eventually, settle } from "../lib.mjs";

const TOTALS = [18, 17, 16, 15, 14, 13];
const DICE = [[6, 6, 6, 1], [6, 6, 5, 1], [6, 5, 5, 1], [5, 5, 5, 1], [5, 5, 4, 1], [5, 4, 4, 1]];
const THROWS = TOTALS.map((total, index) => ({ total, dice: DICE[index], dropIndex: 3 }));
const ROLLS = /\/api\/characters\/rolls(\?.*)?$/;

const scenario = {
  name: "late-ability-throw",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids } = t;
    let release = () => {};
    const held = new Promise((done) => {
      release = done;
    });
    await page.route(ROLLS, async (route) => {
      if (route.request().method() === "GET") {
        // No six on record, and a rule that opens a reroll of the stored six.
        await route.fulfill({ json: { abilities: null, wealth: null, rerollBelow: 999 } });
        return;
      }
      await held;
      await route.fulfill({ json: { abilities: { throws: THROWS, kept: false, createdAt: null, rerollBelow: 999 } } });
    });
    try {
      // A stored build opens on its summary, on the 4d6 method with its own six.
      await t.open(`/characters/${ids.library}/edit`);
      const third = page.locator(`${root}button[aria-label^="Back to step 3"]`).locator("visible=true");
      await eventually(() => third.count(), { timeoutMs: 30_000, label: "the abilities diamond from the summary" });
      await t.tap(third.first());
      const step = `${root}section[data-active]`;
      const reroll = page.locator(`${step} button`).filter({ hasText: /^\s*Reroll\s*$/ }).locator("visible=true");
      await eventually(async () => (await reroll.count()) && (await reroll.first().getAttribute("aria-disabled")) !== "true", {
        timeoutMs: 15_000,
        label: "an open Reroll",
      });
      await t.tap(reroll.first());

      // While the dice are out, the player turns to point buy and spends.
      const method = (name) => page.locator(`${step} .method-option`).filter({ hasText: name }).locator("visible=true").first();
      await t.tap(method(/^Point buy$/));
      const raise = page.locator(`${step} button[aria-label="Raise Strength"]`).locator("visible=true").first();
      await t.tap(raise);
      const strength = raise.locator("xpath=..");
      const nine = async () => /(^|\n)\s*9\s*(\n|$)/.test(await strength.innerText());
      await eventually(nine, { label: "Strength raised to 9 by point buy" });

      const answered = page.waitForResponse((response) => ROLLS.test(response.url()) && response.request().method() === "POST");
      release();
      await answered;
      await settle(page);
      check(await nine(), `the late throw left the point-buy Strength at 9 (${(await strength.innerText()).replace(/\s+/g, " ")})`);
      check((await method(/^Point buy$/).getAttribute("aria-pressed")) === "true", "point buy is still the method");

      // Back on 4d6, the six the server threw are in the tray.
      await t.tap(method(/^Roll 4d6$/));
      const totals = page.locator(`${step} .pool-token .dice-total`).locator("visible=true");
      await eventually(async () => (await totals.count()) === 6, { label: "six throws in the tray" });
      const shown = (await totals.allInnerTexts()).map((text) => text.trim()).join(",");
      check(shown === TOTALS.join(","), `the tray holds the late throw (${shown})`);
    } finally {
      release();
      await page.unroute(ROLLS);
    }
  },
};

export default scenario;
