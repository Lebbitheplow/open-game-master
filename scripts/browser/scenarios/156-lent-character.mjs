// Issue 997: a player who cannot come tonight is played by somebody else for
// a while. From the menu on the character's card in the Party tab, whoever decides (the
// party lead at a table the AI runs) picks who plays him; the table is told
// in one line; the one who holds him is offered "Playing as" in the box and
// speaks as him; and he goes back to his own player from the same picker.
// Another player at the table reads who has him and is refused the picker's
// route. Before this the lead pressed Skip turn for him every round.
import { request } from "playwright-core";
import { axeViolations, check, eventually, untilStill, upTo } from "../lib.mjs";

export default {
  name: "lent-character",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const table = ids.lentTables[viewport];
    const campaign = `${base}/api/campaigns/${table.id}`;
    // Viewports and reruns start from the character in his own player's hands.
    const cleared = await api.patch(`${campaign}/sheets/${table.dunmore}/played-by`, { data: { playedBy: null } });
    check(cleared.ok(), `giving Dunmore back before the run answered ${cleared.status()}`);

    await t.open(`/campaigns/${table.id}`);
    const cards = () => page.locator(`${root}[data-party-card]`).locator("visible=true");
    await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table's stage" });
    await upTo(async () => (await cards().count()) >= 3, 1_500);
    for (const selector of [`${root}[data-tour="tab-party"]`, `${root}.cine-party button`]) {
      if ((await cards().count()) >= 3) break;
      const door = page.locator(selector).locator("visible=true").first();
      if (await door.count()) {
        await t.tap(door);
        await upTo(async () => (await cards().count()) >= 3, 800);
      }
    }
    await eventually(async () => (await cards().count()) >= 3, { timeoutMs: 30_000, label: "three party cards" });

    // No card carries the picker until somebody asks for it: it opens from
    // the card's own menu, and the keyboard lands on the choice.
    check((await page.locator(`${root}[data-played-by]`).locator("visible=true").count()) === 0, "no card shows Played by while every hero is with its own player");
    await t.tap(page.getByRole("button", { name: "Options for Dunmore", exact: true }).locator("visible=true").first());
    const entry = page.getByRole("menuitem", { name: "Let another player play them" });
    await eventually(() => entry.count(), { label: "the menu's entry" });
    await untilStill(page);
    await t.shot("played-by-menu");
    await t.tap(entry);
    const picker = page.locator(`${root}[data-played-by="${table.dunmore}"]`).locator("visible=true").first();
    await eventually(() => picker.count(), { timeoutMs: 20_000, label: "Played by, on Dunmore's card" });
    await picker.scrollIntoViewIfNeeded();
    const group = picker.getByRole("radiogroup", { name: "Who plays Dunmore" });
    // The closing menu hides the page from assistive tech for a moment.
    await eventually(async () => (await group.count()) === 1, { label: "the picker is a named group" });
    const pills = group.getByRole("radio");
    const labels = await pills.allTextContents();
    check(labels.length === 3 && labels[0] === table.away && labels.includes("You") && labels.includes(ids.player), `his own player first, then the others at the table: ${labels.join(", ")}`);
    check((await pills.nth(0).getAttribute("aria-checked")) === "true", "his own player plays him by default");
    await eventually(() => pills.nth(0).evaluate((node) => node === document.activeElement), { label: "the keyboard on the picker's choice" });
    check(/Pick another player to play Dunmore while their own player is away\./.test((await picker.textContent()) ?? ""), "the hint says what the picker is for");
    // A finger-sized target on a phone, the kit's own size.
    if (viewport === "phone") {
      // Measured once the choices have settled: they arrive one after the
      // other, growing into place, and a slow runner read them part grown
      // (41, 28 and 24 px).
      const measured = () => pills.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));
      await eventually(async () => (await measured()).every((height) => height >= 40), { label: "the choices settled at their size" }).catch(() => undefined);
      const heights = await measured();
      check(heights.every((height) => height >= 40), `each choice is at least 40px tall on a phone: ${heights.join(", ")}`);
      const box = await picker.evaluate((element) => element.getBoundingClientRect().right);
      check(box <= (await page.evaluate(() => window.innerWidth)), "the picker fits a phone");
    }
    const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
    for (const mode of ["dark", "light"]) {
      await page.evaluate((value) => (document.documentElement.dataset.theme = value), mode);
      await untilStill(page);
      const found = await axeViolations(page, `${root}[data-played-by="${table.dunmore}"]`);
      check(!found.length, `axe on Played by, by ${mode === "dark" ? "night" : "day"}: ${found.map((entry) => `${entry.id}: ${entry.help}`).join("; ").slice(0, 400)}`);
      await t.shot(`played-by-default-${mode === "dark" ? "night" : "day"}`);
    }
    await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);

    // By keyboard: the lead takes Dunmore themself.
    const mine = group.getByRole("radio", { name: "You", exact: true });
    await mine.focus();
    await page.keyboard.press("Enter");
    await eventually(async () => (await mine.getAttribute("aria-checked")) === "true", { timeoutMs: 15_000, label: "You chosen" });
    await eventually(async () => /You play Dunmore for now\./.test((await picker.textContent()) ?? ""), { label: "the hint names the new hands" });
    check(/The sheet stays with/.test((await picker.textContent()) ?? ""), "and says the sheet stays his player's");
    const lines = async () => ((await (await api.get(`${campaign}/messages?limit=10`)).json()).messages ?? []).map((message) => message.content);
    await eventually(async () => (await lines()).some((line) => /plays Dunmore for now, in .*'s place\./.test(line)), { label: "the table's line" });
    await untilStill(page);
    await t.shot("played-by-lent");

    // The one who holds him says which of the two they are playing.
    const composerDoor = page.locator(`${root}.cine-bottombar button`).locator("visible=true").first(); // Table, on a phone
    const playAs = page.locator(`${root}[data-play-as]`).locator("visible=true").first();
    if (!(await upTo(() => playAs.count(), 1_500)) && (await composerDoor.count())) {
      await t.tap(composerDoor);
    }
    await eventually(() => playAs.count(), { timeoutMs: 20_000, label: "Playing as, in the box" });
    const box = page.locator(`${root}[data-tour="composer-input"] textarea`).locator("visible=true").first();
    check(/Ilse Marrow/.test((await box.getAttribute("placeholder")) ?? ""), `the box speaks for the lead's own hero first: ${await box.getAttribute("placeholder")}`);
    await t.tap(playAs.getByRole("button", { name: "Playing as" }));
    const choice = page.getByRole("menuitemradio", { name: /Dunmore/ });
    await eventually(() => choice.count(), { label: "Dunmore in the list" });
    check(/You play them for/.test((await choice.textContent()) ?? ""), "the list says whose he is");
    await t.shot("playing-as-open");
    await t.tap(choice);
    await eventually(async () => /Dunmore/.test((await box.getAttribute("placeholder")) ?? ""), { label: "the box speaks for Dunmore" });
    await untilStill(page);
    await t.shot("playing-as-dunmore");
    // And the words go out as his.
    await box.fill("Dunmore unrolls the map and pins its corners with four mugs.");
    await page.keyboard.press("Enter");
    await eventually(
      async () =>
        ((await (await api.get(`${campaign}/messages?limit=10`)).json()).messages ?? []).some(
          (message) => message.characterId === table.dunmore && /unrolls the map/.test(message.content),
        ),
      { timeoutMs: 20_000, label: "a line posted as Dunmore" },
    );

    // The player beside them reads who has him, holds no picker, and is
    // refused the route.
    const playerApi = await request.newContext();
    try {
      const signed = await playerApi.post(`${base}/api/auth/login`, { data: { username: ids.player, password: ids.password } });
      check(signed.ok(), `the player's sign-in answered ${signed.status()}`);
      const taken = await playerApi.patch(`${campaign}/sheets/${table.dunmore}/played-by`, { data: { playedBy: null } });
      check(taken.status() === 403, `a player may not give back somebody else's character (${taken.status()})`);
      const grabbed = await playerApi.patch(`${campaign}/sheets/${table.ilse}/played-by`, { data: { playedBy: "themself" } });
      check(grabbed.status() === 403, `nor take the lead's (${grabbed.status()})`);
    } finally {
      await playerApi.dispose();
    }

    // Back to his own player, from the same picker.
    for (const selector of [`${root}[data-tour="tab-party"]`, `${root}.cine-party button`]) {
      if (await picker.isVisible().catch(() => false)) break;
      const door = page.locator(selector).locator("visible=true").first();
      if (await door.count()) {
        await t.tap(door);
        await upTo(() => picker.isVisible().catch(() => false), 800);
      }
    }
    await picker.scrollIntoViewIfNeeded();
    await t.tap(pills.nth(0));
    await eventually(async () => (await pills.nth(0).getAttribute("aria-checked")) === "true", { timeoutMs: 15_000, label: "his own player chosen again" });
    await eventually(async () => (await lines()).some((line) => /Dunmore is back in .*'s hands\./.test(line)), { label: "the line that he is back" });
    await eventually(async () => !(await page.locator(`${root}[data-play-as]`).locator("visible=true").count()), { label: "Playing as gone with him" });
  },
};
