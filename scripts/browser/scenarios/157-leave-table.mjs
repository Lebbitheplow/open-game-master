// Issue 997: a player leaves a running table for good, or is removed from
// it. Whoever decides (the party lead at a table the AI runs) removes
// Dunmore's player from the menu on his card: the question says what happens
// to the character and to what it carries, his card dims and files under
// Gone, the table is told in one line, the invite code refuses that player,
// and the same Gone row lets them back. A plain player beside them reads the
// same row with no controls and is refused the routes. At a table somebody
// else started, the scenario's own user leaves by themselves and lands on
// the home screen. Before this a player who stopped coming stayed in the
// party for ever, and every round waited on a turn nobody took.
import { request } from "playwright-core";
import { axeViolations, check, eventually, untilStill, upTo } from "../lib.mjs";

async function signedIn(base, username, password) {
  const client = await request.newContext();
  const signed = await client.post(`${base}/api/auth/login`, { data: { username, password } });
  check(signed.ok(), `${username}'s sign-in answered ${signed.status()}`);
  return client;
}

async function openParty(t, count) {
  const { page, root } = t;
  const cards = () => page.locator(`${root}[data-party-card]`).locator("visible=true");
  await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table's stage" });
  await upTo(async () => (await cards().count()) >= count, 1_500);
  for (const selector of [`${root}[data-tour="tab-party"]`, `${root}.cine-party button`]) {
    if ((await cards().count()) >= count) break;
    const door = page.locator(selector).locator("visible=true").first();
    if (await door.count()) {
      await t.tap(door);
      await upTo(async () => (await cards().count()) >= count, 800);
    }
  }
  await eventually(async () => (await cards().count()) >= count, { timeoutMs: 30_000, label: `${count} party cards` });
  return cards;
}

// The page by day and by night: axe on one part, and a shot of each.
async function bothThemes(t, selector, name) {
  const { page } = t;
  const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
  for (const mode of ["dark", "light"]) {
    await page.evaluate((value) => (document.documentElement.dataset.theme = value), mode);
    await untilStill(page);
    const found = await axeViolations(page, selector);
    check(!found.length, `axe on ${name}, by ${mode === "dark" ? "night" : "day"}: ${found.map((entry) => `${entry.id}: ${entry.help}`).join("; ").slice(0, 400)}`);
    await t.shot(`${name}-${mode === "dark" ? "night" : "day"}`);
  }
  await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
}

export default {
  name: "leave-table",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const table = ids.leaveTables[viewport];
    const campaign = `${base}/api/campaigns/${table.id}`;
    const guest = `${base}/api/campaigns/${table.guest.id}`;
    const goer = await signedIn(base, table.goer, ids.password);
    const player = await signedIn(base, ids.player, ids.password);
    try {
      // Viewports and reruns start with everybody seated.
      await api.patch(`${campaign}/members/${table.goerId}`, { data: { mayRejoin: true } });
      await goer.post(`${base}/api/campaigns/join`, { data: { inviteCode: table.code } });
      await api.post(`${base}/api/campaigns/join`, { data: { inviteCode: table.guest.code } });
      const seated = await goer.get(`${campaign}/messages?limit=1`);
      check(seated.ok(), `Dunmore's player is at the table before the run (${seated.status()})`);
      // Only whoever decides removes: a player beside them is refused.
      const tried = await player.delete(`${campaign}/members/${table.goerId}`);
      check(tried.status() === 403, `a player may not remove another (${tried.status()})`);

      // ---- whoever decides removes a player ----
      await t.open(`/campaigns/${table.id}`);
      const cards = await openParty(t, 3);
      check((await page.locator(`${root}[data-party-gone]`).count()) === 0, "nobody is gone yet, so the party shows no Gone list");

      // The player who started the table cannot leave it yet: their own
      // card offers no way out that would only refuse.
      await t.tap(page.getByRole("button", { name: "Options for Ilse Marrow", exact: true }).locator("visible=true").first());
      await eventually(() => page.getByRole("menuitem", { name: "View sheet" }).count(), { label: "the lead's own menu" });
      check((await page.getByRole("menuitem", { name: "Leave this table" }).count()) === 0, "the player who started the table is not offered Leave this table");
      check((await page.getByRole("menuitem", { name: "Remove from the table" }).count()) === 0, "nor Remove on their own card");
      await page.keyboard.press("Escape");
      await eventually(async () => (await page.getByRole("menuitem").count()) === 0, { label: "the menu closed" });

      await t.tap(page.getByRole("button", { name: "Options for Dunmore", exact: true }).locator("visible=true").first());
      const remove = page.getByRole("menuitem", { name: "Remove from the table" });
      await eventually(() => remove.count(), { label: "Remove from the table, in Dunmore's menu" });
      await untilStill(page);
      await t.shot("remove-menu");
      // By keyboard: the menu's entry opens the question.
      await remove.focus();
      await page.keyboard.press("Enter");
      const ask = page.locator('[data-leave-table="remove"]');
      await eventually(() => ask.count(), { timeoutMs: 20_000, label: "the question before removing" });
      const dialog = page.getByRole("dialog", { name: `Remove ${table.goer} from the table?` });
      await eventually(async () => (await dialog.count()) === 1, { label: "a dialog named for the player" });
      const words = (await ask.textContent()) ?? "";
      check(/Dunmore goes with them, kept as it is now/.test(words), `the question says the character is kept: ${words.slice(0, 200)}`);
      check(/keeps everything it carries/.test(words) && /open Adjust on the character in the Gone list/.test(words), "and what happens to what it carries, with the way to move an item afterwards");
      check(/invite code will not let .* back in until you allow it/.test(words), "and that the invite code shuts");
      const confirm = dialog.locator("[data-leave-confirm]");
      const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
      if (viewport === "phone") {
        // Read once they have settled: they are still growing into place as
        // they open, and a slow runner read them at 39.99 px.
        const sizes = () => Promise.all([confirm, cancel].map((button) => button.evaluate((node) => node.getBoundingClientRect().height)));
        await eventually(async () => (await sizes()).every((height) => height >= 40), { label: "the question's buttons settled at their size" }).catch(() => undefined);
        const heights = await sizes();
        check(heights.every((height) => height >= 40), `the question's buttons are at least 40px tall on a phone: ${heights.join(", ")}`);
        const right = await dialog.evaluate((element) => element.getBoundingClientRect().right);
        check(right <= (await page.evaluate(() => window.innerWidth)), "the question fits a phone");
      }
      await bothThemes(t, '[role="dialog"]', "remove-ask");

      // Cancel changes nothing.
      await t.tap(cancel);
      await eventually(async () => (await ask.count()) === 0, { label: "the question closed" });
      check((await goer.get(`${campaign}/messages?limit=1`)).ok(), "Cancel removed nobody");

      // And again, this time through. The card's menu waits behind the
      // question, as it does behind the card's other dialogs.
      if (!(await remove.isVisible().catch(() => false))) {
        await t.tap(page.getByRole("button", { name: "Options for Dunmore", exact: true }).locator("visible=true").first());
      }
      await eventually(() => remove.isVisible().catch(() => false), { label: "the menu again" });
      await t.tap(remove);
      await eventually(() => confirm.count(), { timeoutMs: 20_000, label: "the question again" });
      await confirm.focus();
      const gone = page.waitForResponse((response) => response.url().endsWith(`/members/${table.goerId}`) && response.request().method() === "DELETE", { timeout: 20_000 });
      await page.keyboard.press("Enter");
      check((await gone).ok(), "the removal went through");
      await eventually(async () => (await ask.count()) === 0, { label: "the question closed after removing" });

      // The card files under Gone; the party is two.
      const row = page.locator(`${root}[data-gone-entry="Dunmore"]`).locator("visible=true").first();
      await eventually(() => row.count(), { timeoutMs: 20_000, label: "Dunmore under Gone" });
      await eventually(async () => (await cards().count()) === 2, { label: "two party cards left" });
      await row.scrollIntoViewIfNeeded();
      const rowWords = (await row.textContent()) ?? "";
      check(/Their player left the table/.test(rowWords), `the row says how he went: ${rowWords}`);
      check(rowWords.includes(`Played by ${table.goer}`), "and whose he is");
      check(/The invite code is closed to them/.test(rowWords), "and, to whoever decides, that the invite code is shut");
      const adjust = row.getByRole("button", { name: "Adjust Dunmore" });
      const rejoin = row.getByRole("button", { name: `Let them rejoin: ${table.goer}` });
      check((await adjust.count()) === 1 && (await rejoin.count()) === 1, "the row carries Adjust and Let them rejoin");
      if (viewport === "phone") {
        // Read once they have settled: they are still growing into place as
        // they open, and a slow runner read them at 39.99 px.
        const sizes = () => Promise.all([adjust, rejoin].map((button) => button.evaluate((node) => node.getBoundingClientRect().height)));
        await eventually(async () => (await sizes()).every((height) => height >= 40), { label: "the row's buttons settled at their size" }).catch(() => undefined);
        const heights = await sizes();
        check(heights.every((height) => height >= 40), `the row's buttons are at least 40px tall on a phone: ${heights.join(", ")}`);
        const right = await row.evaluate((element) => element.getBoundingClientRect().right);
        check(right <= (await page.evaluate(() => window.innerWidth)), "the row fits a phone");
      }
      await bothThemes(t, `${root}[data-party-gone]`, "gone-row");

      // One neutral line for the table.
      const lines = async () => ((await (await api.get(`${campaign}/messages?limit=10`)).json()).messages ?? []).map((message) => message.content);
      await eventually(async () => (await lines()).some((line) => /Dunmore has left the party\./.test(line)), { label: "the table's line" });

      // The removed player: the table is shut, and so is its code.
      const shut = await goer.get(`${campaign}/messages?limit=1`);
      check(shut.status() === 404 && (await shut.json()).left === true, `the removed player no longer reads the table (${shut.status()})`);
      const refused = await goer.post(`${base}/api/campaigns/join`, { data: { inviteCode: table.code } });
      check(refused.status() === 400 && /You were removed from that table/.test((await refused.json()).error ?? ""), `and the invite code refuses them (${refused.status()})`);

      // A player beside them reads the same row with nothing to press, and
      // is refused the routes.
      const seen = ((await (await player.get(`${campaign}/companions/gone`)).json()).gone ?? []).find((entry) => entry.name === "Dunmore");
      check(seen && seen.kind === "hero" && seen.sheet === undefined && seen.mayRejoin === undefined, "a player's Gone row carries no sheet and no word on the invite code");
      check((await player.patch(`${campaign}/members/${table.goerId}`, { data: { mayRejoin: true } })).status() === 403, "a player may not let somebody back");

      // Adjust still opens on the character that went with its player.
      await t.tap(adjust);
      const editing = page.getByRole("dialog", { name: "Adjust Dunmore" });
      await eventually(() => editing.count(), { timeoutMs: 20_000, label: "Adjust, on the departed character" });
      await untilStill(page);
      await t.shot("gone-adjust");
      await page.keyboard.press("Escape");
      await eventually(async () => (await editing.count()) === 0, { label: "Adjust closed" });

      // Let them rejoin: the door opens, and the row says so by losing both.
      await rejoin.scrollIntoViewIfNeeded();
      const opened = page.waitForResponse((response) => response.url().endsWith(`/members/${table.goerId}`) && response.request().method() === "PATCH", { timeout: 20_000 });
      await t.tap(rejoin);
      check((await opened).ok(), "letting them rejoin went through");
      await eventually(async () => (await row.locator("[data-gone-rejoin]").count()) === 0 && (await row.locator("[data-gone-shut]").count()) === 0, { timeoutMs: 15_000, label: "the row no longer says the code is shut" });
      await untilStill(page);
      await t.shot("gone-row-reopened");

      // And they come back with the code: Dunmore is in the party again.
      const back = await goer.post(`${base}/api/campaigns/join`, { data: { inviteCode: table.code } });
      check(back.ok(), `the invite code seats them again (${back.status()})`);
      await eventually(async () => (await cards().count()) === 3, { timeoutMs: 20_000, label: "three party cards again" });
      await eventually(async () => (await page.locator(`${root}[data-gone-entry="Dunmore"]`).count()) === 0, { label: "Dunmore off the Gone list" });
      await eventually(async () => (await lines()).some((line) => /Dunmore is back with the party\./.test(line)), { label: "the line that he is back" });

      // ---- the lobby's party list offers the same, row by row ----
      // Through the table's own door to its prep, as the app's screens go.
      if (viewport === "phone") {
        await t.tap(page.locator(`${root}[data-tour="header-menu"]`).locator("visible=true").first());
        const prepRow = page.locator("[data-campaign-prep-row]").locator("visible=true");
        await eventually(() => prepRow.count(), { label: "Campaign prep in the table menu" });
        await t.tap(prepRow.first());
      } else {
        await t.tap(page.locator(`${root}[data-campaign-prep]`).locator("visible=true").first());
      }
      await eventually(() => page.locator(`${root}[data-campaign-prep-screen]`).locator("visible=true").count(), { timeoutMs: 30_000, label: "the prep screen" });
      const party = page.locator(`${root}.lobby-party`).locator("visible=true").first();
      await eventually(() => party.count(), { timeoutMs: 30_000, label: "the prep's party list" });
      await eventually(async () => (await party.getByRole("button", { name: "remove", exact: true }).count()) === 2, { timeoutMs: 15_000, label: "remove on the two other players' rows" });
      check((await party.getByRole("button", { name: "leave table", exact: true }).count()) === 0, "and no leave on the row of the player who started the table");
      await party.getByRole("button", { name: "remove", exact: true }).first().scrollIntoViewIfNeeded();
      await untilStill(page);
      // The party list alone: the room code beside it is no part of this.
      await party.screenshot({ path: t.shotPath("lobby-remove") }).catch(() => {});

      // ---- a player leaves by themselves ----
      await t.open(`/campaigns/${table.guest.id}`);
      await openParty(t, 2);
      await t.tap(page.getByRole("button", { name: "Options for Wren Alder", exact: true }).locator("visible=true").first());
      const leave = page.getByRole("menuitem", { name: "Leave this table" });
      await eventually(() => leave.count(), { label: "Leave this table, in my own card's menu" });
      await untilStill(page);
      await t.shot("leave-menu");
      await t.tap(leave);
      const mine = page.locator('[data-leave-table="self"]');
      await eventually(() => mine.count(), { timeoutMs: 20_000, label: "the question before leaving" });
      const myWords = (await mine.textContent()) ?? "";
      check(/Wren Alder stays yours, as it is now, in your own characters/.test(myWords), `the question says the character stays mine: ${myWords.slice(0, 200)}`);
      check(/hand it to another player before you go/.test(myWords), "and to hand on what the party needs first");
      check(/come back later with the table's invite code/.test(myWords), "and that the code brings me back");
      await bothThemes(t, '[role="dialog"]', "leave-ask");
      const left = page.waitForResponse((response) => response.url().endsWith("/members/me") && response.request().method() === "DELETE", { timeout: 20_000 });
      await t.tap(page.locator("[data-leave-confirm]"));
      check((await left).ok(), "leaving went through");
      await eventually(async () => (await t.url()).pathname === "/", { timeoutMs: 20_000, label: "the home screen after leaving" });
      const away = await api.get(`${guest}/messages?limit=1`);
      check(away.status() === 404 && (await away.json()).left === true, `the table is closed to me (${away.status()})`);
      // Its owner sees my character under Gone, and my line.
      const kept = ((await (await player.get(`${guest}/companions/gone`)).json()).gone ?? []).find((entry) => entry.name === "Wren Alder");
      check(kept && kept.kind === "hero" && kept.mayRejoin === true, "my character is filed under Gone at the table I left, its door open");
      // Nobody shut the door on me: the code seats me again.
      const returned = await api.post(`${base}/api/campaigns/join`, { data: { inviteCode: table.guest.code } });
      check(returned.ok(), `the invite code takes me back (${returned.status()})`);
    } finally {
      await goer.dispose();
      await player.dispose();
    }
  },
};
