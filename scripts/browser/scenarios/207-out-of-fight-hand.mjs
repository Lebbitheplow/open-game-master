// Discussion 1762, part 1: outside a fight a player has one folded button by
// the message box that opens the cards that help them or the party. A picked
// card sits by the box, the player types what they do and sends once, and
// the line in the chat shows the words with the card under them. Before, a
// player with Guidance had to send "I cast Guidance" and then their action
// as two messages, and the check was rolled without the d4.
//
// The table is a quiet one a person runs, the lead's cleric holding Guidance
// and Cure Wounds beside Sacred Flame and Guiding Bolt, which stay out.
import { axeViolations, check, eventually, laidOutBox, untilStill } from "../lib.mjs";

export default {
  name: "out-of-fight-hand",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    const table = ids.attachTables[viewport];
    await t.open(`/campaigns/${table.id}`);
    const tableTab = page.locator(`${root}nav.cine-bottombar`).getByRole("button", { name: /^table$/i }).locator("visible=true").first();
    if (await tableTab.count()) {
      await t.tap(tableTab);
    }
    const form = page.locator(`${root}form.session-desk`).locator("visible=true").first();
    await eventually(() => form.count(), { timeoutMs: 30_000, label: "the message box" });
    const fold = form.locator("[data-hand-fold]");
    await eventually(() => fold.isVisible(), { timeoutMs: 20_000, label: "the folded hand's button" });
    check((await fold.getAttribute("aria-expanded")) === "false", "the hand starts folded");
    const size = await laidOutBox(fold);
    check(size.height >= 40 && size.width >= 40, `the button is a finger's size (${Math.round(size.width)} by ${Math.round(size.height)})`);

    // Open: the helpful cards, and none that attack.
    await t.tap(fold);
    const cards = form.locator("[data-card]");
    await eventually(async () => (await cards.count()) > 0, { label: "the helpful cards" });
    const names = (await cards.allInnerTexts()).join(" | ");
    check(/Guidance/.test(names) && /Cure Wounds/.test(names), `Guidance and Cure Wounds are dealt (${names})`);
    check(!/Sacred Flame|Guiding Bolt|Mace/.test(names), `nothing aimed at an enemy is dealt (${names})`);
    for (const theme of ["light", "dark"]) {
      await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
      await untilStill(page);
      const problems = await axeViolations(page, `${root}form.session-desk`.trim());
      check(problems.length === 0, `the open hand passes axe in the ${theme} theme: ${JSON.stringify(problems)}`);
    }
    await t.shot("open");

    // Pick Guidance: it sits by the box, and the player still types.
    await t.tap(cards.filter({ hasText: "Guidance" }).first());
    const tray = form.locator("[data-attached-card]");
    await eventually(() => tray.isVisible(), { label: "the picked card by the box" });
    check(/Guidance/.test(await tray.innerText()), "the tray names the card");
    const off = tray.getByRole("button", { name: "Take the card off" });
    const offSize = await laidOutBox(off);
    check(offSize.height >= 40 && offSize.width >= 40, `the card comes off with a finger-sized button (${Math.round(offSize.width)} by ${Math.round(offSize.height)})`);
    const field = form.locator("textarea").locator("visible=true").first();
    await field.fill("I search the desk for the ledger.");
    await t.shot("attached");
    await field.press("Enter");

    // One line: the words, with the card under them; the box holds no card.
    const line = page.locator(`${root}.session-player`).filter({ hasText: "I search the desk for the ledger." }).locator("visible=true").first();
    await eventually(() => line.count(), { timeoutMs: 20_000, label: "the line in the chat" });
    const under = line.locator("[data-attached-line]");
    await eventually(() => under.count(), { label: "the card under the words" });
    check(/Card: .*Guidance/.test(await under.innerText()), `the line shows its card (${await under.innerText()})`);
    await eventually(async () => (await tray.count()) === 0, { label: "the tray cleared after sending" });
    check((await page.locator(`${root}.session-player`).filter({ hasText: "I search the desk for the ledger." }).count()) >= 1, "the words were posted once");
    await t.shot("sent");

    // A card may go on its own: with nothing typed, Send is open for it, and
    // the line is the card's sentence, as a card has always read.
    await eventually(() => fold.isVisible(), { label: "the button back after sending" });
    if ((await fold.getAttribute("aria-expanded")) !== "true") {
      await t.tap(fold);
    }
    await t.tap(form.locator("[data-card]").filter({ hasText: "Guidance" }).first());
    await eventually(() => tray.isVisible(), { label: "the card picked again" });
    const send = form.getByRole("button", { name: "Send" }).locator("visible=true").first();
    check(await send.isEnabled(), "a ready card with no words may be sent");
    // Off again: the box is as it was, and an empty box sends nothing.
    await t.tap(off);
    await eventually(async () => (await tray.count()) === 0, { label: "the card taken off" });
    check(!(await send.isEnabled()), "with no card and no words there is nothing to send");
  },
};
