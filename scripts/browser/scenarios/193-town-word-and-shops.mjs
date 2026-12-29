// The world behind the party, as the table reads it (the arc-run fixes,
// PR 1648). Two things a player sees changed, and neither had a scenario.
//
// 1. News told on arrival. The table's line read "Word reaches you in
//    Harrowmere: 3 pieces of news" and told none of it: the texts went to
//    the storyteller alone, and the players read the news only if they
//    opened the News panel. The line now carries the news in its own words.
// 2. A town's shops. A shop stood only at the exact place it was opened at,
//    so the Market was empty at the town's own wharf and the GM opened the
//    same store a second time two streets on. A shop that stands in a town
//    is now at hand from every part of it that is not underground or wild.
//
// At the seed's Harbour Word tables the party opened a shop in the town,
// went down into its cellars, and came up at its wharf: the news line is in
// the chat, whole, and the shop's Browse wares still opens the Market on it
// from the wharf. Clean through axe and legible by night and by day.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

export default {
  name: "town-word-and-shops",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    const table = ids.townWordTables[viewport];
    const setTheme = (mode) => page.evaluate((choice) => {
      window.localStorage.setItem("odm.theme", choice);
      // What applyTheme does: the app's screens do not reload between pages.
      document.documentElement.dataset.theme = choice;
      document.documentElement.style.colorScheme = choice;
    }, mode);
    await t.open(`/campaigns/${table.id}`);

    // ---- the news line carries the news ----
    const word = page.locator(`${root}.session-sysline`).filter({ hasText: `Word reaches you in ${table.town}` }).locator("visible=true");
    await eventually(() => word.count(), { timeoutMs: 30_000, label: "the line that word has reached the party" });
    check((await word.count()) === 1, "one line for the one arrival");
    await word.first().scrollIntoViewIfNeeded();
    await untilStill(page).catch(() => undefined);
    const told = ((await word.first().textContent()) ?? "").replace(/\s+/g, " ").trim();
    check(told.includes(table.news), `the line tells the news itself, to its end (${told})`);
    check(!/pieces? of news\.?$/.test(told), `the line does not stop at a count (${told})`);
    const box = await word.first().boundingBox();
    const size = page.viewportSize();
    check(box && size && box.x >= 0 && box.x + box.width <= size.width + 1, `the line sits inside the window's width (${JSON.stringify(box)})`);
    await word.first().evaluate((element) => element.setAttribute("data-town-word", ""));
    for (const mode of ["dark", "light"]) {
      await setTheme(mode);
      await untilStill(page).catch(() => undefined);
      const found = await axeViolations(page, "[data-town-word]");
      check(!found.length, `axe on the news line by ${mode === "dark" ? "night" : "day"}: ${found.map((entry) => entry.id).join(", ")}`);
      await t.shot(`word-${mode === "dark" ? "night" : "day"}`);
    }
    await setTheme("dark");

    // ---- the town's shop is at hand from the wharf ----
    // The seed checked the record: the shop stands in the town, the party
    // stands at its wharf, and no shop was at hand in the cellars between.
    const opened = page.locator(`${root}.session-sysline`).filter({ hasText: `${table.shop} is open.` }).locator("visible=true");
    await eventually(() => opened.count(), { timeoutMs: 30_000, label: "the shop's line in the chat" });
    const browse = opened.first().getByRole("button", { name: "Browse wares" });
    check((await browse.count()) === 1, "the line carries a Browse wares button");
    await t.tap(browse);
    const shop = page.locator(`${root}[data-shop-id][data-spotlight]`).locator("visible=true");
    await eventually(() => shop.count(), { timeoutMs: 30_000, label: "the Market on the town's shop, from the wharf" });
    check(((await shop.first().textContent()) ?? "").includes(table.shop), "the Market shows the town's shop");
    const goods = shop.first().locator("li");
    await eventually(() => goods.count(), { label: "the shop's shelf" });
    check((await goods.first().getByRole("button", { name: "Buy" }).count()) === 1, "and its goods can be bought from where the party stands");
    await untilStill(page).catch(() => undefined);
    await t.shot("market-from-the-wharf");
  },
};
