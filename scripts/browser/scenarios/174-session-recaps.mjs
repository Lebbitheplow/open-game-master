// Session recaps (src/lib/dm/session-recap.ts). A weekly table whose first
// session has ended with its recap written: the home says "Recap ready";
// the between-sessions banner offers the Last session card with where the
// party left off; Read the recap opens the reader (where we left off, what
// you did, the rest of the table, in short, the full story, and the GM's
// track for whoever steers the story), with the people it names opening
// what the reader may know of them; reading it clears the card and the
// banner keeps a Recap button; Story > Sessions lists the session; and a
// player's reader never shows the GM's track. Clean under axe by night and
// by day, and every state change moves.
import { axeViolations, check, eventually, openPanelTab, signIn, untilStill, upTo } from "../lib.mjs";

async function inTheme(page, theme) {
  await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
  await untilStill(page);
}

export default {
  name: "session-recaps",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, base, viewport, app } = t;
    const table = ids.recapReady[viewport];

    // The home: the tile says the recap is ready.
    await t.open("/");
    await eventually(
      async () => {
        const text = (await page.locator("body").textContent()) ?? "";
        return text.includes(table.title) && /Recap ready/.test(text);
      },
      { timeoutMs: 30_000, label: "Recap ready on the table's tile" },
    );
    await untilStill(page);
    await t.shot("home");
    // The tile's door is the recap itself, not only the table.
    const door = page.locator(`${root}a[href$="/campaigns/${table.id}?recap=1"]`);
    check((await door.count()) > 0, "the table's tile opens its unread recap");

    // The table between sessions. On the website the banner offers the Last
    // session card; the app opens a table from its home's tile, and a tile
    // whose recap is unread opens the recap straight over the table (client
    // src/renderer/home.ts recapDoor), so there the reader is already up.
    await t.open(`/campaigns/${table.id}`);
    const banner = page.locator(`${root}.session-hold-banner`).locator("visible=true").first();
    await eventually(() => banner.count(), { timeoutMs: 30_000, label: "the between-sessions banner" });
    const card = banner.locator("[data-last-session]");
    const reader = page.getByRole("dialog").filter({ hasText: "Where we left off" }).locator("visible=true").first();
    if (!app) {
      await eventually(() => card.count(), { timeoutMs: 20_000, label: "the Last session card" });
      check(/silver bell from the drowned chapel/.test(await card.textContent()), "the card says where the party left off");
      // The entrance has run by the time the card is found; what it is drawn
      // with says it moves in (as 100-party-split.mjs reads its mark).
      const entrance = await card.evaluate((element) => getComputedStyle(element).animationName);
      check(entrance && entrance !== "none", `the card moves in (${entrance})`);
      await untilStill(page);
      await t.shot("card");
      for (const theme of ["dark", "light"]) {
        await inTheme(page, theme);
        const found = await axeViolations(page, `${root}.session-hold-banner`);
        check(!found.length, `axe on the banner by ${theme === "dark" ? "night" : "day"}: ${found.map((entry) => `${entry.id}: ${entry.help}`).join("; ").slice(0, 400)}`);
        await t.shot(`card-${theme}`);
      }
      await inTheme(page, "dark");
      await t.tap(card.locator("[data-last-session-read]"));
    }

    if (app && !(await upTo(() => reader.count(), 5_000))) {
      // The tile opened it, then the harness's own Escape for greeters after
      // a screen opens (lib.mjs settle) closed the topmost dialog, sometimes
      // before the reader had marked it read. Open it again the way a player
      // would: from the Last session card while it is offered, else from the
      // banner's Recap button.
      const offered = (await card.count()) > 0;
      await t.tap(offered ? card.locator("[data-last-session-read]") : banner.locator("[data-session-recap-open]"));
    }

    // The reader.
    await eventually(() => reader.count(), { timeoutMs: 20_000, label: app ? "the recap opened from the app's home tile" : "the recap reader" });
    const words = (await reader.textContent()) ?? "";
    for (const part of ["Where we left off", "What you did", "The rest of the table", "In short", "The full story", "For the GM only"]) {
      check(words.includes(part), `the reader has ${part}`);
    }
    check(/You scouted the landing/.test(words), "the lead's own part");
    check(/drowned the chapel's priest/.test(words), "the GM's track for whoever steers the story");
    check(/3 h 10 min/.test(words), `how long the session ran: ${words.slice(0, 200)}`);
    await untilStill(page);
    await t.shot("reader");
    for (const theme of ["dark", "light"]) {
      await inTheme(page, theme);
      const found = await axeViolations(page, '[role="dialog"]');
      check(!found.length, `axe on the reader by ${theme === "dark" ? "night" : "day"}: ${found.map((entry) => `${entry.id}: ${entry.help}`).join("; ").slice(0, 400)}`);
      await t.shot(`reader-${theme}`);
    }
    await inTheme(page, "dark");

    // A person the recap names opens what this reader knows of them.
    const name = reader.getByRole("button", { name: "Old Mara" }).first();
    await eventually(() => name.count(), { label: "Old Mara linked in the recap" });
    await t.tap(name);
    const note = reader.locator('[role="note"]').first();
    await eventually(() => note.count(), { label: "what the table knows of Old Mara" });
    check(/only ferry across the Blackwater/.test(await note.textContent()), "the fact the party knows");
    await t.shot("reader-name");
    await t.tap(name);

    // The GM edits the recap; the reader shows the edit.
    await t.tap(reader.getByRole("button", { name: "Edit the recap" }));
    const leftOff = reader.locator("textarea#edit-left-off");
    await eventually(() => leftOff.count(), { label: "the recap editor" });
    await leftOff.fill(`The party waits at the ferry for the bell (${viewport}).`);
    await t.shot("reader-edit");
    await t.tap(reader.getByRole("button", { name: "Save" }));
    // The editor closes on save; until then the textarea's own text holds the
    // new words (React mirrors a textarea's value into its content), so the
    // check waits for the editor to go first.
    await eventually(() => leftOff.count().then((count) => count === 0), { label: "the editor closing on save" });
    await eventually(async () => {
      const text = (await reader.textContent()) ?? "";
      return text.includes(`waits at the ferry for the bell (${viewport})`) && /Edited by the GM/.test(text);
    }, { label: "the edited recap, marked as edited by the GM" });

    // Read: the card goes, the banner keeps a way back.
    await page.keyboard.press("Escape");
    await eventually(() => reader.count().then((count) => count === 0), { label: "the reader closing" });
    await eventually(() => card.count().then((count) => count === 0), { timeoutMs: 20_000, label: "the card leaving once read" });
    const again = banner.locator("[data-session-recap-open]");
    check((await again.count()) === 1, "the banner offers the recap again");

    // Story > Sessions.
    await openPanelTab(t, "story");
    const sessionsTab = page.locator(`${root}button.session-subtab`).filter({ hasText: "Sessions" }).locator("visible=true").first();
    await eventually(() => sessionsTab.count(), { label: "the Sessions section of Story" });
    await t.tap(sessionsTab);
    const row = page.locator(`${root}[data-session-row="1"]`).locator("visible=true").first();
    await eventually(() => row.count(), { label: "session 1 in the list" });
    check(/3 h 10 min/.test(await row.textContent()), "the row says how long it ran");
    await untilStill(page);
    await t.shot("sessions");
    const listAxe = await axeViolations(page, `${root}[data-session-row="1"]`);
    check(!listAxe.length, `axe on the Sessions list: ${listAxe.map((entry) => entry.id).join(", ")}`);
    await t.tap(row);
    await eventually(() => reader.count(), { label: "the reader from the list" });
    await page.keyboard.press("Escape");

    // A player's reader: their own part, never the GM's track. The app's
    // shell signs in its own way, so the web run reads the player's seat.
    if (!app) {
      const seat = await page.context().browser().newContext({ viewport: page.viewportSize() ?? undefined, colorScheme: "dark" });
      try {
        await signIn(seat, base, ids.player, ids.password);
        const playerPage = await seat.newPage();
        await playerPage.goto(`${base}/campaigns/${table.id}?recap=1`);
        const theirs = playerPage.getByRole("dialog").filter({ hasText: "Where we left off" }).first();
        await eventually(() => theirs.count(), { timeoutMs: 30_000, label: "the player's reader from the bell's link" });
        const seen = (await theirs.textContent()) ?? "";
        check(/You hailed Old Mara/.test(seen), "the player's own part");
        check(!/For the GM only|drowned the chapel's priest/.test(seen), "never the GM's track");
        await untilStill(playerPage);
        await playerPage.screenshot({ path: t.shotPath("player") }).catch(() => {});
      } finally {
        await seat.close().catch(() => {});
      }
    }
  },
};
