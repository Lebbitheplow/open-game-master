// A rogue's Steady Aim on the Hand (src/lib/dm/steady-aim.ts): a card beside
// the basic actions, open on the rogue's turn while they have not moved. Played
// from the keyboard on a desktop and by a finger on a phone, it says so to the
// GM in the player's words. By night and by day, through axe. What the GM's
// answer then does is held by scripts/test-enforce-steady-aim.mjs.
import { axeViolations, check, eventually, sleep, untilStill } from "../lib.mjs";

const visible = (locator) => locator.locator("visible=true");

export default {
  name: "steady-aim-card",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    const table = ids.steadyAimTables[viewport];
    await t.open(`/campaigns/${table.id}`);
    // A phone may open on the turn's board, which has no Hand: the Table tab does.
    const tab = visible(page.locator(`${root}nav.cine-bottombar button, ${root}button, ${root}[role="tab"]`).filter({ hasText: /^\s*table\s*$/i }));
    await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table's stage" });
    if (await tab.count()) await t.tap(tab.first());
    await visible(page.getByText(/roll initiative/i)).first().waitFor({ state: "hidden", timeout: 20_000 }).catch(() => {});

    // The basic actions gather under one card once there are enough of them.
    const hand = visible(page.locator(`${root}section[aria-label="Your hand"]`)).first();
    await eventually(() => hand.count(), { timeoutMs: 30_000, label: "the rogue's Hand" });
    await sleep(1_500);
    const fold = visible(hand.locator('button[aria-expanded="false"]')).first();
    const cards = visible(page.locator(`${root}button.hand-card[aria-label^="Steady Aim,"]`));
    const group = visible(page.locator(`${root}button.hand-card`).filter({ hasText: /actions/i })).first();
    if (!(await cards.count()) && viewport === "phone" && (await fold.count())) await t.tap(fold);
    await sleep(500);
    if (!(await cards.count()) && (await group.count())) await t.tap(group);
    await eventually(() => cards.count(), { timeoutMs: 15_000, label: "the Steady Aim card" });
    const card = cards.first();
    check(!(await card.isDisabled()) && (await card.getAttribute("aria-disabled")) !== "true", "the card is open to a rogue who has not moved");
    if (t.touch) await card.scrollIntoViewIfNeeded();
    const box = await card.boundingBox();
    check((box?.height ?? 0) >= 40 && (box?.width ?? 0) >= 40, `a finger-sized card (${JSON.stringify(box)})`);
    for (const theme of ["dark", "light"]) {
      await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
      await untilStill(page).catch(() => undefined);
      await card.evaluate((node) => node.setAttribute("data-aim", "1"));
      const found = await axeViolations(page, '[data-aim="1"]');
      check(!found.length, `axe on the card (${theme}): ${found.map((entry) => entry.id).join(", ")}`);
      await t.shot(`card-${theme}`);
    }
    await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));

    if (t.touch) {
      await t.tap(card);
    } else {
      await card.focus();
      await page.keyboard.press("Enter");
    }
    const play = visible(page.locator(`${root}.hand-aim button`).filter({ hasText: /^\s*Steady Aim/ })).last();
    await eventually(() => play.count(), { label: "the card raised" });
    await untilStill(page).catch(() => undefined);
    const raised = await visible(page.locator(`${root}.hand-aim`)).first().innerText();
    check(/advantage on your next attack/i.test(raised) && /speed is 0/i.test(raised), `the card says what it gives and what it costs: ${raised}`);
    await t.shot("raised");
    if (t.touch) {
      await t.tap(play);
    } else {
      await play.focus();
      await page.keyboard.press("Enter");
    }
    const said = visible(page.locator(root || "body").getByText("I hold still and take Steady Aim."));
    await eventually(async () => (await said.count()) && !(await play.count()), { timeoutMs: 20_000, label: "the words in the chronicle" });
    await t.shot("played");
  },
};
