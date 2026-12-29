// Shops, pay and treasure as the table sees them (arc run 2026-12-28, #10,
// #25, #39, #55). A party is split: the lead's hero stands at a market while
// the scene is in another square, and the Market panel is that market's, with
// a counter that trades. A finished quest shows what was promised and pays it
// to every hero with one press, once. The act's treasure is a line of its own
// in the chat. A thing described at more length than a name opens to the
// whole of its words. scripts/test-enforce-shops-and-pay.mjs and its
// neighbours hold the rules; this is what only a page can see.
import { axeViolations, check, eventually, openPanelTab, untilStill } from "../lib.mjs";

export default {
  name: "shops-and-pay",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const table = ids.payTables[viewport];
    const seen = (selector) => page.locator(`${root}${selector}`).locator("visible=true");
    const heroes = async () => (await (await api.get(`${base}/api/campaigns/${table.id}`)).json()).sheets ?? [];
    const copperOf = (sheet) => sheet.gold * 100 + sheet.copper;
    // An animation the page replaces while it is waited on never says it is
    // done (scenario 193 meets the same).
    const still = () => untilStill(page).catch(() => undefined);
    const theme = (mode) => page.evaluate((value) => (document.documentElement.dataset.theme = value), mode);
    // axe and a picture of one part, by night and by day.
    const inBothThemes = async (locator, name) => {
      await locator.evaluate((node) => {
        document.querySelectorAll("[data-looked-at]").forEach((other) => other.removeAttribute("data-looked-at"));
        node.setAttribute("data-looked-at", "");
      });
      for (const [mode, word] of [["dark", "night"], ["light", "day"]]) {
        await theme(mode);
        await still();
        const found = await axeViolations(page, "[data-looked-at]");
        check(!found.length, `axe on ${name} by ${word}: ${found.map((entry) => entry.id).join(", ")}`);
        await t.shot(`${name}-${word}`);
      }
      await theme("dark");
    };

    // ---- the act's treasure, in the chat ----
    await t.open(`/campaigns/${table.id}`);
    const found = seen(".session-sysline").filter({ hasText: "Treasure of Act I:" });
    await eventually(() => found.count(), { timeoutMs: 30_000, label: "the line that tells the act's treasure" });
    const line = ((await found.first().textContent()) ?? "").replace(/\s+/g, " ");
    check(/\d.* each/.test(line) && / for (Ode|Isk)/.test(line), `it names the coin, the share and who each thing is for (${line})`);
    await found.first().scrollIntoViewIfNeeded();
    await inBothThemes(found.first(), "treasure");

    // ---- the Market where this hero stands ----
    await openPanelTab(t, "party");
    const market = seen("button.session-subtab").filter({ hasText: "Market" }).first();
    await eventually(() => market.count(), { label: "the Market section" });
    await t.tap(market);
    const stall = seen("[data-shop-id]").filter({ hasText: "The Glasswright's Stall" }).first();
    await eventually(() => stall.count(), { timeoutMs: 30_000, label: "the stall at the Salt Market" });
    check(await page.getByText("at Salt Market", { exact: true }).locator("visible=true").count(), "the panel says where this hero is, not where the scene is");
    const buy = stall.locator("li").filter({ hasText: "Glass Bottle" }).getByRole("button", { name: "Buy" });
    check((await buy.count()) === 1, "and its counter sells to them");
    const away = seen("[data-shop-id]").filter({ hasText: "Temple Candles" }).first();
    check((await away.getByRole("button", { name: "Buy" }).count()) === 0, "the shop at the scene, where they are not, has no counter for them");
    check(/Ode is not at Temple Square/.test((await away.textContent()) ?? ""), `and it says so of this hero, not of the party (${await away.textContent()})`);
    await stall.scrollIntoViewIfNeeded();
    await inBothThemes(stall, "market");
    const before = (await heroes()).find((sheet) => sheet.id === table.ode);
    const traded = page.waitForResponse((response) => /\/shops\/[^/]+\/trade$/.test(new URL(response.url()).pathname) && response.request().method() === "POST", { timeout: 30_000 });
    traded.catch(() => {});
    await t.tap(buy);
    const answer = await traded;
    check(answer.ok(), `the purchase went through: ${answer.status()} ${await answer.text()}`);
    const after = (await heroes()).find((sheet) => sheet.id === table.ode);
    check(copperOf(before) - copperOf(after) === 200, `two gold pieces left the purse (${copperOf(before)} to ${copperOf(after)})`);
    // What reached the pack turns over in front of whoever plays the hero.
    const reveal = page.locator(".moment-loot").locator("visible=true").first();
    await eventually(() => reveal.count(), { label: "the bottle turning over on its plate" });
    await page.keyboard.press("Escape");
    await eventually(async () => (await page.locator(".moment-loot").count()) === 0, { label: "the reveal gone" });

    // ---- a quest's promised pay, paid once and to everyone ----
    await openPanelTab(t, "story");
    const quests = seen("button.session-subtab").filter({ hasText: "Quests" }).first();
    if (await quests.count()) await t.tap(quests);
    const pay = page.getByRole("button", { name: "Pay the party for The Dusk-Road Contract" }).locator("visible=true").first();
    // A finished quest lies under its own fold.
    if (!(await pay.count())) {
      const fold = page.getByRole("button", { name: /Done|Finished|Completed/ }).locator("visible=true").first();
      if (await fold.count()) await t.tap(fold);
    }
    await eventually(() => pay.count(), { timeoutMs: 20_000, label: "a Pay the party button on the finished quest" });
    const row = pay.locator("xpath=..");
    check(/Pays 50 gp each, from Lamp-Warden Voss/.test((await row.textContent()) ?? ""), `the quest says what was promised, and by whom (${await row.textContent()})`);
    const size = await pay.boundingBox();
    check(Boolean(size) && size.height >= (t.touch ? 39.5 : 26), `a button a finger can press (${size?.height}px)`);
    await pay.scrollIntoViewIfNeeded();
    await inBothThemes(row, "quest-pay");
    const owed = new Map((await heroes()).map((sheet) => [sheet.id, copperOf(sheet)]));
    await pay.focus();
    await page.keyboard.press("Enter");
    await eventually(async () => (await pay.count()) === 0, { timeoutMs: 20_000, label: "the button goes once it is paid" });
    const paid = page.getByText("Paid", { exact: true }).locator("visible=true").first();
    await eventually(() => paid.count(), { label: "the quest reads as paid" });
    check((await paid.evaluate((node) => getComputedStyle(node).animationName)) !== "none", "the word comes in with a movement");
    for (const sheet of await heroes()) {
      check(copperOf(sheet) - owed.get(sheet.id) === 5000, `${sheet.name} was paid their fifty (${owed.get(sheet.id)} to ${copperOf(sheet)})`);
    }
    await still();
    await t.shot("quest-paid");
    const again = await api.patch(`${base}/api/campaigns/${table.id}/quests/${table.quest}`, { data: { pay: true } });
    check((await heroes()).every((sheet) => copperOf(sheet) - owed.get(sheet.id) === 5000), `a second press pays nothing more (${again.status()})`);

    // ---- a new quest with its pay written in plain words ----
    await t.tap(page.getByRole("button", { name: "Write one" }).locator("visible=true").first());
    const field = page.getByLabel("Promised pay (optional)").locator("visible=true").first();
    await eventually(() => field.count(), { label: "the Promised pay field, by its label" });
    const form = field.locator("xpath=ancestor::div[contains(@class,'panel')][1]");
    await form.locator("input").first().fill("The Lamp at the Ford");
    await field.fill("a heap of coins");
    const add = form.getByRole("button", { name: "Add" });
    await t.tap(add);
    const refused = form.getByRole("alert");
    await eventually(() => refused.count(), { label: "an answer to a pay that names no coin" });
    await still();
    await t.shot("quest-pay-refused");
    await field.fill("30 gp each from Mira");
    await eventually(async () => (await refused.count()) === 0, { label: "the answer gone once the words change" });
    await field.scrollIntoViewIfNeeded();
    await inBothThemes(form, "quest-form");
    await t.tap(add);
    await eventually(() => page.getByText("Pays 30 gp each, from Mira").locator("visible=true").count(), { label: "the new quest with its pay" });

    // ---- a thing with more to it than its name ----
    await openPanelTab(t, "party");
    const roster = seen("button.session-subtab").filter({ hasText: "Roster" }).first();
    if (await roster.count()) await t.tap(roster);
    const card = seen("[data-party-card]").filter({ hasText: "Ode" }).first();
    await eventually(() => card.count(), { label: "Ode's card" });
    await t.tap(card.getByTitle("View full character sheet"));
    const sheet = page.getByRole("dialog").locator("visible=true").first();
    await eventually(() => sheet.count(), { label: "the full sheet" });
    const chip = sheet.getByText("Sealed glass jar with a thin blue flame inside", { exact: false }).first();
    await eventually(() => chip.count(), { label: "the jar on the sheet, by a name that ends where a name should" });
    await chip.scrollIntoViewIfNeeded();
    await t.tap(sheet.getByRole("button", { name: "What is Sealed glass jar with a thin blue flame inside?" }));
    const whole = page.getByText("do not open before Veydra", { exact: false }).locator("visible=true").first();
    await eventually(() => whole.count(), { label: "the whole of what it says, opened from its chip" });
    await still();
    await t.shot("item-words");
  },
};
