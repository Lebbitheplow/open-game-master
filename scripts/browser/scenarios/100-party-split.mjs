// Issue 563: the console's two new fields, where a person running the table
// meets them. On the Gone Table the lead, its DM, moves the party with "Who
// goes" naming Kael alone: the party splits (a moment a companion holding a
// plan slips away), and the result says who went and who stayed. A deed's
// form has "Spoke against it", the party's own who objected, beside "Others
// who saw it". Both are chip pickers like the console's others: a named
// group, each character a pressable chip.
import { check, eventually, openPanelTab, untilStill } from "../lib.mjs";

export default {
  name: "party-split",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    const table = ids.gone[viewport];
    await t.open(`/campaigns/${table.id}`);
    await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table's stage" });
    await openPanelTab(t, "dm");
    const tab = async (name) => {
      const button = page.locator(`${root}[data-tour="dm-console-tabs"] button`).filter({ hasText: new RegExp(`^${name}$`, "i") }).locator("visible=true").first();
      await eventually(() => button.count(), { timeoutMs: 30_000, label: `the console's ${name} tab` });
      await t.tap(button);
    };
    const open = async (name) => {
      const button = page.getByRole("button", { name: new RegExp(`^${name}`) }).locator("visible=true").first();
      await eventually(() => button.count(), { label: name });
      await t.tap(button);
      await untilStill(page);
    };

    // ---- Move the party, naming who goes ----
    await tab("world");
    await open("Move the party");
    const place = page.getByLabel("Place", { exact: true }).locator("visible=true").first();
    await eventually(() => place.count(), { label: "the Place field" });
    await place.fill("The Old Mill");
    const goes = page.getByRole("group", { name: "Who goes" }).locator("visible=true").first();
    await eventually(() => goes.count(), { label: "Who goes, a named group" });
    const kael = goes.getByRole("button", { name: /Kael Ashvale/ });
    check((await kael.getAttribute("aria-pressed")) === "false", "nobody is picked by default: the whole party goes");
    await t.tap(kael);
    check((await kael.getAttribute("aria-pressed")) === "true", "Kael picked");
    const box = await kael.boundingBox();
    check(Boolean(box) && box.height >= 32, `a chip a finger can press (${box?.height}px)`);
    await goes.scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("who-goes");
    const ran = page.waitForResponse((response) => response.url().endsWith("/dm/invoke") && response.request().method() === "POST", { timeout: 30_000 });
    ran.catch(() => {});
    await t.tap(page.getByRole("button", { name: /^\s*Run\s*$/ }).locator("visible=true").first());
    const answer = await ran;
    check(answer.ok(), `Run answered ${answer.status()}: ${await answer.text()}`);
    const body = await answer.json();
    check(/The party has split up: Kael Ashvale went to The Old Mill/.test(body.result?.note ?? ""), `the split, in the result: ${body.result?.note ?? JSON.stringify(body)}`);
    await untilStill(page);
    await t.shot("split");

    // ---- The split is kept (issue 951): the table says who is where ----
    // The scene line under the title names who the story is with, and the
    // party panel marks whoever is not there. Seren may have slipped away
    // in the split, so the mark is read off Ilse, who stayed.
    const sceneLine = page.locator(`${root}.session-heading p`).first();
    await eventually(async () => /The Old Mill · .*Kael Ashvale/.test((await sceneLine.textContent()) ?? ""), { label: "the scene line naming who the story is with" });
    check(!/Ilse Marrow/.test((await sceneLine.textContent()) ?? ""), "the scene line leaves out who stayed behind");
    await openPanelTab(t, "party");
    const ilse = page.locator(`${root}[data-party-card]`).filter({ hasText: "Ilse Marrow" }).locator("visible=true").first();
    await eventually(() => ilse.count(), { label: "Ilse's card in the party panel" });
    const mark = ilse.locator("[data-elsewhere]").first();
    await eventually(() => mark.count(), { label: "the mark on a character who is elsewhere" });
    check((await mark.textContent())?.trim().startsWith("At "), `the mark says where: ${await mark.textContent()}`);
    const kaelCard = page.locator(`${root}[data-party-card]`).filter({ hasText: "Kael Ashvale" }).locator("visible=true").first();
    check((await kaelCard.locator("[data-elsewhere]").count()) === 0, "nobody the story is with is marked");
    // The mark comes in, as a combatant's side does (globals.css .side-badge).
    check((await mark.evaluate((node) => getComputedStyle(node).animationName)) === "side-badge-in", "the mark animates in");
    await mark.scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("elsewhere");
    // The same in the day theme, where the mark must still read.
    const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
    await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
    await untilStill(page);
    const ink = await mark.evaluate((node) => ({ color: getComputedStyle(node).color, background: getComputedStyle(node).backgroundColor }));
    check(ink.color !== ink.background, `the mark has ink on its ground in the day theme (${ink.color} on ${ink.background})`);
    await t.shot("elsewhere-day");
    await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
    await openPanelTab(t, "dm");

    // ---- A deed's form: who spoke against it ----
    await tab("social");
    await open("Relationship beat");
    const against = page.getByRole("group", { name: "Spoke against it" }).locator("visible=true").first();
    await eventually(() => against.count(), { label: "Spoke against it, a named group" });
    check((await against.getByRole("button", { name: /Ilse Marrow/ }).count()) > 0, "each character a chip");
    await against.scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("spoke-against");

    // ---- The split taken back (arc run 2026-12-26) ----
    // A hero was once recorded as gone who had never left, and whoever
    // steered the story could only ask the AI to put it right. While the
    // party is split, a banner above the composer says who is elsewhere and
    // offers the one remedy. On a phone the table is a tab of its own.
    if (viewport === "phone") {
      const tableTab = page.locator(`${root}nav.cine-bottombar`).getByRole("button", { name: "Table", exact: true });
      if (await tableTab.count()) {
        await t.tap(tableTab);
        await untilStill(page);
      }
    }
    const banner = page.locator(`${root}.session-banner`).filter({ has: page.locator("[data-split-party]") }).locator("visible=true").first();
    await eventually(() => banner.count(), { timeoutMs: 30_000, label: "the split banner, for whoever steers the story" });
    check(/The party is split up/i.test((await banner.textContent()) ?? ""), "the banner has a title in plain words");
    check(/Ilse Marrow.* at /.test((await banner.locator("[data-split-party]").textContent()) ?? ""), `it says who is elsewhere, and where: ${await banner.locator("[data-split-party]").textContent()}`);
    // It comes in like every banner above the composer (session.css).
    check((await banner.evaluate((node) => getComputedStyle(node).animationName)) !== "none", "the banner animates in");
    const gather = banner.getByRole("button", { name: "Bring the party together" });
    check((await gather.count()) === 1, "a real button, named for what it does");
    const size = await gather.boundingBox();
    check(Boolean(size) && size.height >= (viewport === "phone" ? 40 : 32), `a button a finger can press (${size?.height}px)`);
    // Reached with the Tab key, as a keyboard reaches it: a focus a script
    // sets shows no ring after a tap.
    await gather.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    check(await gather.evaluate((node) => node === document.activeElement && node.matches(":focus-visible")), "reached by keyboard, with a focus ring");
    await banner.scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("gather");
    const mode = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
    await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
    await untilStill(page);
    const paint = await gather.evaluate((node) => ({ color: getComputedStyle(node).color, background: getComputedStyle(node).backgroundColor }));
    check(paint.color !== paint.background, `the button has ink on its ground in the day theme (${paint.color} on ${paint.background})`);
    await t.shot("gather-day");
    await page.evaluate((value) => (document.documentElement.dataset.theme = value), mode);
    const gathered = page.waitForResponse((response) => response.url().endsWith("/party/gather") && response.request().method() === "POST", { timeout: 30_000 });
    gathered.catch(() => {});
    await page.keyboard.press("Enter");
    const together = await gathered;
    check(together.ok(), `the party was brought together: ${together.status()} ${await together.text()}`);
    await eventually(async () => (await page.locator(`${root}[data-split-party]`).locator("visible=true").count()) === 0, { label: "the banner goes once nobody is elsewhere" });
    await eventually(async () => /The Old Mill$/.test(((await sceneLine.textContent()) ?? "").trim()), { label: "the scene line names the place alone again, with nobody singled out" });
    await eventually(() => page.getByText("The party is together again at The Old Mill.").locator("visible=true").count(), { label: "the table reads that the party is together again" });
    await untilStill(page);
    await t.shot("together");
  },
};
