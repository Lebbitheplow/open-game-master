// A session recap's Discord post (src/lib/discord/recap-post.ts), at tables
// a person runs. The GM's recap carries the post box: "Nothing reaches your
// players' channel until you send it" with Post to Discord; after an edit,
// Update the post; a deleted webhook says so with a door to the settings,
// which opens the campaign's settings at the Discord row (masked address,
// the webhook's name, Not working). A player's recap has no post box. Clean
// under axe by night and by day, and the box moves in. Nothing here presses
// Post: the run never reaches Discord (the seed writes each state).
import { axeViolations, check, eventually, signIn, untilStill } from "../lib.mjs";

async function inTheme(page, theme) {
  await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
  await untilStill(page);
}

const discordRecaps = {
  name: "discord-recaps",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, base, viewport, app } = t;
    const tables = ids.discordRecaps[viewport];
    const reader = page.getByRole("dialog").filter({ hasText: "Where we left off" }).locator("visible=true").first();
    // The table, then the banner's Recap button, as the GM opens it between
    // sessions. (Landing on ?recap=1 opens it too, but the harness's settle
    // step closes any dialog open at load with Escape.)
    const openRecap = async (table) => {
      await t.open(`/campaigns/${table.id}`);
      const door = page.locator(`${root}[data-session-recap-open]`).locator("visible=true").first();
      await eventually(() => door.count(), { timeoutMs: 30_000, label: `the Recap button at ${table.title}` });
      await t.tap(door);
      await eventually(() => reader.count(), { timeoutMs: 30_000, label: `the recap of ${table.title}` });
    };

    // Waiting for the GM: read it over, then post.
    await openRecap(tables.review);
    const box = reader.locator('[data-discord-recap="review"]');
    await eventually(() => box.count(), { timeoutMs: 20_000, label: "the Discord post box" });
    const words = (await box.textContent()) ?? "";
    check(/Nothing reaches your players' channel until you send it/.test(words), `the box says nothing is posted yet: ${words}`);
    check(/never the GM's notes/.test(words), "the box says what the post carries");
    const post = box.locator('[data-discord-action="post"]');
    check((await post.count()) === 1 && /Post to Discord/.test(await post.textContent()), "one Post to Discord button");
    const entrance = await box.evaluate((element) => getComputedStyle(element).animationName);
    check(entrance && entrance !== "none", `the box moves in (${entrance})`);
    // Its laid-out height: the box is still moving in, and a rectangle read
    // mid-entrance is scaled by it (39.07px of 40 on a CI runner).
    const height = await post.evaluate((element) => element.offsetHeight);
    if (viewport === "phone") check(height >= 40, `a finger-sized Post button (${height}px)`);
    await box.scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("review");
    for (const theme of ["dark", "light"]) {
      await inTheme(page, theme);
      const found = await axeViolations(page, '[role="dialog"]');
      check(!found.length, `axe on the recap by ${theme === "dark" ? "night" : "day"}: ${found.map((entry) => `${entry.id}: ${entry.help}`).join("; ").slice(0, 400)}`);
      await box.scrollIntoViewIfNeeded();
      await t.shot(`review-${theme}`);
    }
    await inTheme(page, "dark");
    // Keyboard: the button takes focus with a visible ring.
    await post.focus();
    const ring = await post.evaluate((element) => {
      const style = getComputedStyle(element);
      return style.outlineStyle !== "none" || style.boxShadow !== "none";
    });
    check(ring, "the Post button shows its focus");

    // Posted, then edited: the same button updates the post.
    await openRecap(tables.changed);
    const changed = reader.locator('[data-discord-recap="posted"]');
    await eventually(() => changed.count(), { timeoutMs: 20_000, label: "the posted recap's box" });
    check(/The recap has changed since/.test(await changed.textContent()), "the box says the recap changed after it was posted");
    const update = changed.locator('[data-discord-action="update"]');
    check((await update.count()) === 1 && /Update the post/.test(await update.textContent()), "Update the post");
    await changed.scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("changed");

    // The webhook is gone: said plainly, with the way to the settings.
    await openRecap(tables.gone);
    const gone = reader.locator('[data-discord-recap="gone"]');
    await eventually(() => gone.count(), { timeoutMs: 20_000, label: "the gone webhook's box" });
    check(/no longer exists/.test(await gone.textContent()), "the box says the webhook is gone");
    check((await gone.locator("[data-discord-action]").count()) === 0, "no post button against a gone webhook");
    await gone.scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("gone");
    for (const theme of ["dark", "light"]) {
      await inTheme(page, theme);
      const found = await axeViolations(page, '[role="dialog"]');
      check(!found.length, `axe on the gone box by ${theme === "dark" ? "night" : "day"}: ${found.map((entry) => `${entry.id}: ${entry.help}`).join("; ").slice(0, 400)}`);
    }
    await inTheme(page, "dark");
    await t.tap(gone.getByRole("button", { name: "Open Discord settings" }));
    await eventually(() => reader.count().then((count) => count === 0), { label: "the recap closing for the settings" });
    const row = page.locator(`${root}[data-settings-row="discord"]`).locator("visible=true").first();
    await eventually(() => row.count(), { timeoutMs: 20_000, label: "the Discord row in the campaign's settings" });
    // The door lands on the row itself, not the top of the settings.
    await eventually(
      () => row.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return box.top >= 0 && box.top < window.innerHeight - 40;
      }),
      { timeoutMs: 15_000, label: "the Discord row scrolled into view by the door" },
    );
    const rowWords = (await row.textContent()) ?? "";
    check(/Post recaps to Discord/.test(rowWords), "the row's label");
    check(/Not working/.test(rowWords), "the row says the webhook is not working");
    check(/Posting as Session recaps/.test(rowWords), "the webhook's name");
    check(/webhooks\/…4321\//.test(rowWords) && !/seedseed/.test(rowWords), "the address masked, never its token");
    check(/you read it over and post it from the recap/.test(rowWords), "the row says how recaps reach the channel at this table");
    await untilStill(page);
    await t.shot("settings-gone");
    for (const theme of ["dark", "light"]) {
      await inTheme(page, theme);
      const found = await axeViolations(page, `${root}[data-settings-row="discord"]`);
      check(!found.length, `axe on the Discord row by ${theme === "dark" ? "night" : "day"}: ${found.map((entry) => `${entry.id}: ${entry.help}`).join("; ").slice(0, 400)}`);
      await row.scrollIntoViewIfNeeded();
      await t.shot(`settings-${theme}`);
    }
    await inTheme(page, "dark");

    // A player's recap: no post box. The app's shell signs in its own way,
    // so the web run reads the player's seat.
    if (!app) {
      const seat = await page.context().browser().newContext({ viewport: page.viewportSize() ?? undefined, colorScheme: "dark" });
      try {
        await signIn(seat, base, ids.player, ids.password);
        const playerPage = await seat.newPage();
        await playerPage.goto(`${base}/campaigns/${tables.review.id}?recap=1`);
        const theirs = playerPage.getByRole("dialog").filter({ hasText: "Where we left off" }).first();
        await eventually(() => theirs.count(), { timeoutMs: 30_000, label: "the player's recap" });
        await untilStill(playerPage);
        check((await theirs.locator("[data-discord-recap]").count()) === 0, "a player sees no Discord post box");
        check(!/abbot rang the bells/.test((await theirs.textContent()) ?? ""), "never the GM's track");
      } finally {
        await seat.close().catch(() => {});
      }
    }
  },
};

export default discordRecaps;
