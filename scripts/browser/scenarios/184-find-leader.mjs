// Leaders the party has to find (issue 1501, step 5). Sera faces three
// bandits and the captain who leads them and looks like one of them, on her
// own turn at a table another person runs. Her Hand deals Study, named for a
// screen reader and a finger's height on a phone; nothing on her screen marks
// the captain, while the person running the fight has it marked as unfound.
// Playing the card rolls her Insight (+11 in the seed, so the check passes),
// and the captain wears the leader's pennant on her board and the word in the
// fight's list, and Study is no longer dealt. The rules are held by
// scripts/test-enforce-leader.mjs; this is what only a page can see. Shot by
// night and by day. The seed's Find the Leader Tables, one per viewport, since
// the play changes the table.
import { request } from "playwright-core";
import { check, eventually, openPanelTab, untilStill, upTo } from "../lib.mjs";

const visible = (locator) => locator.locator("visible=true");

export default {
  name: "find-leader",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, base } = t;
    const bench = ids.bench2.findLeader[t.viewport];
    const setTheme = (mode) => page.evaluate((choice) => {
      window.localStorage.setItem("odm.theme", choice);
      // What applyTheme does: the app's screens do not reload between pages.
      document.documentElement.dataset.theme = choice;
      document.documentElement.style.colorScheme = choice;
    }, mode);
    // A card pressed from the keyboard on a desktop, where the fanned cards
    // overlap and a pointer aimed at one lands on its neighbour.
    const press = async (locator) => {
      if (t.touch) return t.tap(locator);
      await locator.focus();
      await page.keyboard.press("Enter");
    };
    const inFan = (name) => visible(page.locator(`${root}.hand-fan button.hand-card[aria-label^="${name},"]`));
    const moreButton = () => visible(page.locator(`${root}button.hand-more`));
    const moreRow = (name) => visible(page.locator("li.hand-more-row button").filter({ has: page.locator(".font-display", { hasText: new RegExp(`^${name}$`) }) }));
    // The card of that name where it is dealt: in the fan, or on its row
    // behind More, which this opens.
    const find = async (name) => {
      if (await upTo(() => inFan(name).count(), 5_000)) return { where: "fan", card: inFan(name).first() };
      await eventually(() => moreButton().count(), { timeoutMs: 30_000, label: "the Hand's More button" });
      await t.tap(moreButton().first());
      await eventually(() => moreRow(name).count(), { label: `${name} behind More` });
      await untilStill(page);
      return { where: "more", card: moreRow(name).first() };
    };
    const openTable = async () => {
      await t.open(`/campaigns/${bench.id}`);
      const tab = visible(page.locator(`${root}button, ${root}[role="tab"]`).filter({ hasText: /^\s*table\s*$/i }));
      if (await tab.count()) await t.tap(tab.first());
      // The fight's title card plays over the board as the page opens.
      const title = visible(page.getByText("Roll initiative", { exact: true }));
      await eventually(async () => (await title.count()) === 0, { timeoutMs: 30_000, label: "the title card gone" });
    };
    const pennant = (state) => page.locator(`${root}[data-token-leader="${state}"]`);
    const word = (state) => visible(page.locator(`${root}[data-enemy-row="${bench.captain.id}"] [data-enemy-leader="${state}"]`));
    // The table is the player's to run: what the GM's seat is sent, and the die.
    const gm = await request.newContext();
    try {
      const signed = await gm.post(`${base}/api/auth/login`, { data: { username: ids.player, password: ids.password } });
      check(signed.ok(), `the player signed in (${signed.status()})`);
      const gmFight = async () => (await (await gm.get(`${base}/api/campaigns/${bench.id}`)).json()).encounter;

      for (const mode of ["dark", "light"]) {
        await openTable();
        await setTheme(mode);
        await openTable();
        const { where, card } = await find("Study");
        const seen = await card.evaluate((node) => {
          const box = node.getBoundingClientRect();
          return { text: node.textContent ?? "", label: node.getAttribute("aria-label") ?? "", height: box.height, width: box.width };
        });
        check(seen.text.includes("to tell who leads the enemy"), `Study says what it is for (${where}: "${seen.text.trim().slice(0, 160)}")`);
        check(where === "more" || seen.label.startsWith("Study,"), `the card is named for a screen reader ("${seen.label}")`);
        check(Math.round(seen.height) >= 40 && seen.width >= 40, `and is a finger's height (${Math.round(seen.width)} by ${Math.round(seen.height)}px)`);
        check((await pennant("known").count()) === 0 && (await pennant("unfound").count()) === 0, "no token on her board wears the leader's pennant yet");
        await card.scrollIntoViewIfNeeded();
        await untilStill(page).catch(() => undefined);
        await t.shot(`card-${mode}`);
        if (where === "more") {
          await page.keyboard.press("Escape");
          await eventually(async () => (await moreRow("Study").count()) === 0, { label: "More closed" });
        }
      }
      // The person running the fight has the captain marked, and as unfound.
      const before = await gmFight();
      const theirs = before?.enemies?.find((enemy) => enemy.id === bench.captain.id);
      check(theirs?.leader === true && theirs?.leaderUnfound === true, `the GM's seat has ${bench.captain.name} marked as an unfound leader (${JSON.stringify({ leader: theirs?.leader, unfound: theirs?.leaderUnfound })})`);

      // Played: her Insight is +11 (the seed), so no die misses DC 10.
      const { card } = await find("Study");
      await press(card);
      const send = visible(page.locator(`${root}.hand-aim`).getByRole("button", { name: /Study/ })).first();
      await eventually(() => send.count(), { label: "the aim bar's button for Study" });
      await untilStill(page);
      await t.shot("aim");
      await t.tap(send);
      // The table has a GM of its own: the card waits for them, and "Resolve
      // as played" runs it through the engine as it was sent. (At a table
      // the AI runs, the turn makes the same call before it narrates.)
      const waiting = await eventually(
        async () => {
          const data = await (await gm.get(`${base}/api/campaigns/${bench.id}/messages?limit=40`)).json();
          return (data.messages ?? []).find((message) => /study the enemy/.test(message.content ?? "") && !message.cardResolvedAt) ?? null;
        },
        { timeoutMs: 30_000, label: "the card waiting for the GM" },
      );
      const resolved = await gm.post(`${base}/api/campaigns/${bench.id}/dm/resolve-card`, { data: { messageId: waiting.id } });
      check(resolved.ok(), `Resolve as played answered ${resolved.status()}: ${(await resolved.text()).slice(0, 300)}`);

      await eventually(() => pennant("known").count(), { timeoutMs: 30_000, label: "the leader's pennant on the captain's token" });
      const after = await gmFight();
      const found = after?.enemies?.find((enemy) => enemy.id === bench.captain.id);
      check(found?.leader === true && found?.leaderUnfound === undefined && after?.leaderUnread === undefined, `the fight says the party knows (${JSON.stringify({ leader: found?.leader, unfound: found?.leaderUnfound, unread: after?.leaderUnread })})`);
      await eventually(async () => (await inFan("Study").count()) === 0, { timeoutMs: 15_000, label: "Study no longer dealt" });
      // The focus the play left behind opens a card's details over the fan.
      await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
      // A phone keeps the board on its own tab.
      if (t.viewport === "phone") {
        await openPanelTab(t, "battle").catch(() => undefined);
        await eventually(() => visible(pennant("known")).count(), { timeoutMs: 30_000, label: "the pennant on the phone's board" });
      }
      for (const mode of ["dark", "light"]) {
        await setTheme(mode);
        await untilStill(page).catch(() => undefined);
        await t.shot(`board-${mode}`);
      }
      // The fight's list, where this screen has one.
      await setTheme("dark");
      await openPanelTab(t, "battle").catch(() => undefined);
      if (await upTo(() => word("known").count(), 10_000)) {
        check((await word("known").first().textContent())?.trim() === "Leader", "the captain's row says Leader");
        await word("known").first().scrollIntoViewIfNeeded();
        for (const mode of ["dark", "light"]) {
          await setTheme(mode);
          await untilStill(page).catch(() => undefined);
          await t.shot(`list-${mode}`);
        }
      }
    } finally {
      await setTheme("dark").catch(() => undefined);
      await gm.dispose();
    }
  },
};
