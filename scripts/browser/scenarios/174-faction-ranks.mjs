// Faction ranks and gods (src/lib/dm/faction-ranks-logic.ts): the GM moves
// the party's standing on a faction's ladder past a rank's step, the rank
// pops in on the card and the table is told what it brings; the ranks are
// authored in the faction's editor from picks; a member's shop shows the
// rank's price and the goods only its holders are sold; a god's card lists
// its worshippers' favour, and a character names their patron god on the
// sheet. Checked with axe by night and by day.
//
// The table is the seed's Faction Ranks Table, one per viewport, which the
// lead runs as its GM.
import { axeViolations, check, eventually, openPanelTab, untilStill } from "../lib.mjs";

async function axeBothThemes(t, selector, label) {
  const { page } = t;
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await untilStill(page);
    const violations = await axeViolations(page, selector);
    check(violations.length === 0, `${label} has no axe violations by ${theme === "dark" ? "night" : "day"}: ${violations.map((entry) => `${entry.id} (${entry.nodes})`).join(", ")}`);
  }
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
}

export default {
  name: "faction-ranks",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    const table = ids.factionRanks[viewport];

    // ---- the faction's card: a rank reached on the ladder ----
    await t.open(`/campaigns/${table.id}?panel=party&section=factions`);
    const list = page.locator(`${root}[data-tour="factions-list"]`).locator("visible=true").first();
    await eventually(() => list.count(), { timeoutMs: 45_000, label: "the Factions list, opened by the link" });
    const court = list.locator("li", { hasText: "The Reed Court" }).first();
    const held = court.locator("[data-rank-held]").first();
    await eventually(async () => (await held.getAttribute("data-rank-held")) === "friend", { label: "the rank the party holds at +2" });
    check(/Friend of the Court/.test((await held.textContent()) ?? ""), "the card names the rank held");

    // The pop is counted as it starts: read from getAnimations() the moment
    // the rank shows, a busy machine found it not yet begun or already over.
    await page.evaluate(() => {
      window.__rankPops = 0;
      document.addEventListener("animationstart", (event) => {
        if (event.target instanceof Element && event.target.closest("[data-rank-held]")) window.__rankPops += 1;
      }, true);
    });
    await t.tap(court.getByRole("button", { name: "Standing +3: Sworn Blade" }));
    await eventually(async () => (await court.locator("[data-rank-held]").first().getAttribute("data-rank-held")) === "blade", { label: "the rank reached" });
    const popping = await eventually(
      async () => (await page.evaluate(() => window.__rankPops)) + (await court.locator("[data-rank-held]").first().evaluate((node) => node.getAnimations().length)),
      { timeoutMs: 5_000, label: "the new rank's pop" },
    ).catch(() => 0);
    check(popping > 0, `the new rank pops in (${popping} animations)`);
    const line = page.locator(`${root}.session-sysline`).filter({ hasText: "The party is now Sworn Blade of The Reed Court" }).locator("visible=true");
    if (viewport === "desktop") {
      await eventually(() => line.count(), { timeoutMs: 20_000, label: "the table's line for the rank" });
    }
    await t.tap(court.getByRole("button", { name: "What its ranks bring" }));
    const brings = (await court.locator("[data-faction-ranks]").first().textContent()) ?? "";
    check(/20% off at members' shops/.test(brings) && /Reed-court longsword/.test(brings) && /Blessing: Reed-blessed/.test(brings), `the card says what each rank brings (${brings.slice(0, 200)})`);
    check(/Opens: The Court asks its Blades/.test(brings), "the GM reads the rank's hook");
    await t.shot("faction-rank-reached");
    await axeBothThemes(t, '[data-tour="factions-list"]', "the Factions list with ranks");

    // ---- a god's card: nobody worships it yet ----
    const god = list.locator("li", { hasText: "The Morning Lord" }).first();
    check(/Nobody worships this god yet/.test((await god.textContent()) ?? ""), "a god with no worshipper says so");

    // ---- the editor: a rank of grievance from picks ----
    await t.tap(court.getByRole("button", { name: "Edit" }).first());
    const ranks = page.locator(`${root}[data-tour="faction-ranks"]`).locator("visible=true").first();
    await eventually(() => ranks.count(), { label: "the ranks editor" });
    const rows = ranks.locator("[data-rank-row]");
    check((await rows.count()) === 3, "the three ranks are in the editor");
    await t.tap(ranks.getByRole("button", { name: "Add a rank of grievance" }));
    await eventually(async () => (await rows.count()) === 4, { label: "a fourth rank" });
    // The new rank is the one still asking for a name; held by its row id,
    // since the ask goes once it is named.
    const freshId = await rows.filter({ hasText: "Name the rank, or it is not kept." }).first().getAttribute("data-rank-row");
    const fresh = ranks.locator(`[data-rank-row="${freshId}"]`);
    await fresh.getByRole("textbox", { name: "Rank name" }).fill("Distrusted");
    await t.tap(fresh.getByRole("button", { name: "25% more" }));
    check((await fresh.getByRole("button", { name: "25% more" }).getAttribute("aria-pressed")) === "true", "the surcharge is picked");
    await t.shot("faction-ranks-editor");
    await axeBothThemes(t, '[data-tour="faction-ranks"]', "the ranks editor");
    await t.tap(page.locator(`${root}button`, { hasText: /^\s*Save\s*$/ }).locator("visible=true").first());
    await eventually(async () => /Distrusted/.test((await list.textContent()) ?? ""), { label: "the new rank on the card" });

    // ---- a member's counter ----
    await openPanelTab(t, "party");
    const market = page.locator(`${root}.session-subtab`).filter({ hasText: "Market" }).locator("visible=true").first();
    await eventually(() => market.count(), { label: "the Market section" });
    await t.tap(market);
    const shop = page.locator(`${root}[data-shop-id]`).filter({ hasText: "Reedside Arms" }).locator("visible=true").first();
    await eventually(() => shop.count(), { timeoutMs: 30_000, label: "the member's shop" });
    const standing = shop.locator("[data-shop-standing]").first();
    await eventually(() => standing.count(), { label: "the standing line at the counter" });
    check(/Sworn Blade of The Reed Court: 20% off here/.test((await standing.textContent()) ?? ""), "the counter says the rank's price");
    const goods = (await shop.textContent()) ?? "";
    check(/Reed-court longsword/.test(goods) && /For Sworn Blade of The Reed Court/.test(goods), "the rank's goods are on the shelf, marked with the rank");
    check(/1 gp 6 sp/.test(goods), "the dagger is 20% off");
    await t.shot("market-rank-goods");

    // ---- the sheet: a patron god ----
    const partyTab = page.locator(`${root}.session-subtab`).filter({ hasText: "Roster" }).locator("visible=true").first();
    await t.tap(partyTab);
    const card = page.locator(`${root}[data-party-card="${table.wren}"]`).locator("visible=true").first();
    await eventually(() => card.count(), { timeoutMs: 30_000, label: "Wren's party card" });
    await untilStill(page);
    await t.tap(card.getByRole("button", { name: "Options for Wren Ashby" }));
    await t.tap(page.getByRole("menuitem", { name: "View sheet" }).locator("visible=true").first());
    const faith = page.locator(`${root}[data-sheet-faith]`).locator("visible=true").first();
    await eventually(() => faith.count(), { timeoutMs: 20_000, label: "the sheet's Faith row" });
    await t.tap(faith.getByRole("button", { name: "Patron god" }));
    await t.tap(page.getByRole("menuitemradio", { name: "The Morning Lord" }).locator("visible=true").first());
    await eventually(async () => /Favour 0/.test((await faith.textContent()) ?? ""), { label: "the patron named, with its favour" });
    await t.shot("sheet-faith");
    await axeBothThemes(t, "[data-sheet-faith]", "the sheet's Faith row");
    await page.keyboard.press("Escape");

    // The god's card now lists its worshipper.
    await t.open(`/campaigns/${table.id}?panel=party&section=factions`);
    const godCard = page.locator(`${root}[data-tour="factions-list"] li`, { hasText: "The Morning Lord" }).locator("visible=true").first();
    await eventually(async () => /Wren Ashby/.test((await godCard.textContent()) ?? ""), { timeoutMs: 30_000, label: "the worshipper on the god's card" });
    // Favour by the GM's finger-sized buttons, up to the god's first rank.
    const raise = godCard.getByRole("button", { name: "Raise Wren Ashby's favour" });
    if (t.touch) {
      const box = await raise.boundingBox();
      check(box && box.height >= 39.5 && box.width >= 39.5, `raising favour is finger-sized on a phone (${box?.width}x${box?.height})`);
    }
    await t.tap(raise);
    await eventually(async () => /Favour|Wren Ashby/.test((await godCard.textContent()) ?? ""), { label: "favour moved" });
    await t.tap(raise);
    await eventually(async () => /Devout/.test((await godCard.locator("li", { hasText: "Wren Ashby" }).first().textContent()) ?? ""), { timeoutMs: 20_000, label: "Wren reaches Devout" });
    await t.shot("god-worshippers");
    await axeBothThemes(t, '[data-tour="factions-list"]', "a god's card with its worshipper");
  },
};
