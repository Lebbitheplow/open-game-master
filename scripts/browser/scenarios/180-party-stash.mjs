// The party stash (issue 1593). One row in the Party panel says what the
// party holds together; its window moves things and coin between the shared
// pack, the common purse and the player's own character. A stack asks how
// many, one button moves everything picked, the table reads one line and no
// storyteller turn starts. The other player's row follows without a reload,
// and with their hero down their window only shows. The trade window draws
// with the same pickers, so it is opened here too.
import { axeViolations, check, eventually, hydrated, laidOutBox, newContext, openPanelTab, settle, signIn, untilStill } from "../lib.mjs";

const flat = (text) => text.replace(/\s+/g, " ");
const words = async (locator) => flat((await locator.textContent().catch(() => "")) ?? "");

async function stashRow(t) {
  const row = t.page.locator(`${t.root}[data-party-stash]`).locator("visible=true").first();
  // The desktop rail may already show the roster; a phone opens the tab.
  if (!(await row.count())) await openPanelTab(t, "party");
  await eventually(() => row.count(), { timeoutMs: 30_000, label: "the Party stash row" });
  return row;
}

export default {
  name: "party-stash",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, ids, api, base, viewport, touch } = t;
    const table = ids.stashTables[viewport];
    const state = async () => (await api.get(`${base}/api/campaigns/${table.id}`)).json();
    const before = await state();

    const other = await newContext(page.context().browser(), viewport, { app: false });
    try {
      await signIn(other, base, ids.player, ids.password);
      const theirs = await other.newPage();
      await theirs.goto(`${base}/campaigns/${table.id}`, { waitUntil: "networkidle", timeout: 120_000 });
      await hydrated(theirs);
      await settle(theirs);
      const press = (locator) => (touch ? locator.tap() : locator.click());
      const theirRow = await stashRow({ page: theirs, root: "", tap: press });

      await t.open(`/campaigns/${table.id}`);
      const row = await stashRow(t);
      await row.scrollIntoViewIfNeeded();
      check(/Party stash/.test(await words(row)) && /42 gp, 2 items/.test(await words(row)), `the row says what the party holds (${await words(row)})`);
      const box = await laidOutBox(row);
      check(box && box.height >= 40, `the row is a finger-sized target (${box?.height}px)`);
      await untilStill(page);
      await t.shot("row");

      await t.tap(row);
      const stash = page.locator("[data-party-stash-window]").locator("visible=true").first();
      await eventually(() => stash.count(), { label: "the stash window" });
      const party = stash.locator('[data-stash-side="party"]');
      const mine = stash.locator('[data-stash-side="mine"]');
      const item = (side, name) => side.locator(`[data-pack-item="${name}"]`);
      const go = stash.getByRole("button", { name: /^(Put in the stash|Take from the stash|Swap)$/ });
      check(await go.isDisabled(), "nothing picked, nothing to press");
      const sides = [await laidOutBox(party), await laidOutBox(mine)];
      check(viewport === "phone" ? sides[1].y > sides[0].y + 20 : sides[1].x > sides[0].x + 20, "two sides beside each other, one above the other on a phone");
      await untilStill(page);
      await t.shot("window");

      // Four of the ten torches, the wand and 5 gp go in.
      await t.tap(item(mine, "Torch").getByRole("button").first());
      const many = item(mine, "Torch").locator("input");
      await eventually(() => many.count(), { label: "how many torches" });
      await many.fill("4");
      await t.tap(item(mine, "Wand of Magic Missiles").getByRole("button").first());
      check(!(await item(mine, "Wand of Magic Missiles").locator("input").count()), "a single thing asks for no number");
      await mine.getByLabel("Gold Wren Ashby gives", { exact: true }).fill("5");
      check(/Put in the stash/.test(await words(go)), `the button says what it does (${await words(go)})`);
      const goBox = await laidOutBox(go);
      check(goBox && goBox.height >= 40, `the button is a finger-sized target (${goBox?.height}px)`);
      await untilStill(page);
      await t.shot("picked");
      const night = await axeViolations(page, "[data-party-stash-window]");
      check(!night.length, `the window passes axe at night (${night.map((violation) => violation.id).join(", ")})`);
      const wide = await page.getByRole("dialog").filter({ has: stash }).first().evaluate((node) => node.scrollWidth - node.clientWidth);
      check(wide <= 1, `nothing runs off the side (${wide}px)`);
      await t.tap(go);
      await eventually(async () => /Moved\./.test(await words(stash)), { timeoutMs: 20_000, label: "the window saying it moved" });
      await eventually(async () => (await item(party, "Wand of Magic Missiles").count()) === 1 && /x4/.test(await words(item(party, "Torch"))), { label: "the wand and four torches on the party's side" });
      await eventually(async () => /x6/.test(await words(item(mine, "Torch"))), { label: "six torches left in the pack" });
      check(/47 gp/.test(await words(party)), "the common purse holds 47 gp");

      const put = await state();
      const held = put.campaign.party.inventory;
      check(held.some((entry) => entry.name === "Wand of Magic Missiles" && entry.charges === 3), "the wand kept its three charges");

      // The other player's screen, without a reload; their hero is down.
      await eventually(async () => /47 gp, 4 items/.test(await words(theirRow)), { timeoutMs: 20_000, label: "the other player's row following" });
      await press(theirRow);
      const theirWindow = theirs.locator("[data-party-stash-window]").locator("visible=true").first();
      await eventually(() => theirWindow.count(), { label: "the other player's window" });
      check(/Tamsin Holt cannot reach the stash right now\./.test(await words(theirWindow)), "it says why nothing moves");
      check(!(await theirWindow.getByRole("button", { name: /stash|Swap/ }).count()), "and offers no button");
      await untilStill(theirs);
      await theirs.screenshot({ path: t.shotPath("view-only") }).catch(() => {});

      // Both ways at once: a potion out, the tent in.
      await t.tap(item(party, "Potion of Healing").getByRole("button").first());
      await t.tap(item(mine, "Tent, two-person").getByRole("button").first());
      check(/Swap/.test(await words(go)), "with both picked the button says Swap");
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await untilStill(page);
      await t.shot("swap-day");
      const day = await axeViolations(page, "[data-party-stash-window]");
      check(!day.length, `the window passes axe in the day theme (${day.map((violation) => violation.id).join(", ")})`);
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
      await t.tap(go);
      await eventually(async () => (await item(mine, "Potion of Healing").count()) === 1 && (await item(party, "Tent, two-person").count()) === 1, { timeoutMs: 20_000, label: "the potion and the tent changing sides" });

      check(!(await page.locator(".moment-loot").count()), "taking a thing out by hand plays no reveal over the window");

      // One line a move, and nobody's turn.
      const after = await state();
      const said = after.messages.slice(before.messages.length).map((message) => message.content);
      check(said.length === 2, `two moves, two lines (${JSON.stringify(said)})`);
      check(/^Wren Ashby puts Torch x4, Wand of Magic Missiles, 5 gp in the party stash\.$/.test(said[0] ?? ""), `the first line (${said[0]})`);
      check(/^Wren Ashby puts Tent, two-person in the party stash and takes Potion of Healing\.$/.test(said[1] ?? ""), `the second line (${said[1]})`);
      await page.keyboard.press("Escape");
      await eventually(async () => !(await page.locator("[data-party-stash-window]").count()), { label: "Escape closing the window" });

      // The trade window, on the same pickers.
      await t.tap(page.locator(`${t.root}button[aria-label="Options for Tamsin Holt"]`).locator("visible=true").first());
      await t.tap(page.getByRole("menuitem", { name: "Trade" }));
      const trade = page.getByRole("dialog").filter({ hasText: "Trade with Tamsin Holt" }).locator("visible=true").first();
      await eventually(() => trade.count(), { label: "the trade window" });
      await t.tap(trade.locator('[data-pack-item="Torch"]').getByRole("button").first());
      await eventually(() => trade.locator('[data-pack-item="Torch"] input').count(), { label: "how many torches to trade" });
      await untilStill(page);
      await t.shot("trade");
    } finally {
      await other.close().catch(() => {});
    }
  },
};
