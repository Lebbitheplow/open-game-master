// Issue 1630: the storyteller told an arrival, the record kept the party
// where it had been, and the lead could only ask for the right place in a
// turn of its own. The Map panel now takes it: a place by name, or a charted
// one, with no turn. Played by a lead who plays unspoiled, whose Map panel
// has no other control, from a map with nothing on it; then the same lead
// with the GM's side open, whose area menu carries it too.
import { axeViolations, check, eventually, openPanelTab, untilStill } from "../lib.mjs";

export default {
  name: "place-correction",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport, base } = t;
    const id = ids.unspoiledTables[viewport];
    const snapshot = async () => (await t.api.get(`${base}/api/campaigns/${id}`)).json();
    const button = (kind) => page.locator(`${root}[data-place-correction="${kind}"]`).locator("visible=true").first();
    const form = page.getByTestId("place-correction").locator("visible=true").first();
    const hereBadge = (name) => page.locator(root ? `${root}h3, ${root}h4, ${root}.section-head-wraps` : "h3, h4, .section-head-wraps").filter({ hasText: name }).filter({ hasText: /here/i }).locator("visible=true");
    const submit = async () => {
      const sent = page.waitForResponse((response) => response.url().endsWith("/party/place") && response.request().method() === "POST", { timeout: 30_000 });
      sent.catch(() => {});
      await t.tap(form.getByRole("button", { name: "Correct the place" }));
      return sent;
    };
    const shots = async (name) => {
      await untilStill(page);
      await t.shot(`${name}-night`);
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await page.waitForTimeout(700);
      await t.shot(`${name}-day`);
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
      await page.waitForTimeout(400);
    };
    const nameIt = async (name) => {
      await t.tap(button("named"));
      await eventually(() => form.count(), { label: "the dialog that asks for a name" });
      const field = form.getByLabel("Name of the place");
      check(await field.evaluate((node) => node === document.activeElement), "the name is ready to type");
      check(await form.getByRole("button", { name: "Correct the place" }).isDisabled(), "nothing to send until a place is named");
      await field.fill(name);
    };

    const playUnspoiled = (value) => t.api.patch(`${base}/api/campaigns/${id}/settings`, { data: { playUnspoiled: value } });

    await t.open(`/campaigns/${id}`);
    await openPanelTab(t, "map");
    await eventually(() => button("named").count(), { timeoutMs: 30_000, label: "the control, on a map with no places" });
    const before = await snapshot();
    const messages = before.messages?.length ?? 0;
    check(/Say where the party is/.test((await button("named").textContent()) ?? ""), "it asks, while no place is known");

    // ---- a first place, by name ----
    await nameIt("Bruno's Nest");
    const first = await submit();
    check(first.ok(), "the first place was taken");
    const nest = (await first.json()).location.id;
    await eventually(() => hereBadge("Bruno's Nest").count(), { label: "the party shown at Bruno's Nest" });
    // Written up, so it is a place of the story: one that is only a name goes
    // off the map with the next correction, as a slip of the first.
    check((await playUnspoiled(false)).ok(), "the GM's side is opened to write the place up");
    const written = await t.api.post(`${base}/api/campaigns/${id}/locations/${nest}/populate`, { data: { size: "hamlet", seed: 7 } });
    check((await playUnspoiled(true)).ok(), "and closed");
    check(written.ok(), `the first place is written up: ${written.status()} ${await written.text()}`);

    // ---- the reporter's own case: out of the basement, and the map is not ----
    await button("named").scrollIntoViewIfNeeded();
    check(/The party is somewhere else/.test((await button("named").textContent()) ?? ""), "it says what it is for once a place is known");
    const box = await button("named").boundingBox();
    check(Boolean(box) && (viewport !== "phone" || box.height >= 40), `a target a finger can press (${box?.height}px)`);
    await shots("panel");
    await nameIt("Tom's Taproom");
    await shots("named");
    const faults = await axeViolations(page, '[role="dialog"]');
    check(faults.length === 0, `the dialog reads to a screen reader: ${JSON.stringify(faults)}`);
    // Sent from the keyboard, as a typed name is.
    const typed = page.waitForResponse((response) => response.url().endsWith("/party/place") && response.request().method() === "POST", { timeout: 30_000 });
    typed.catch(() => {});
    await page.keyboard.press("Enter");
    check((await typed).ok(), "Enter sends the name");
    await eventually(() => hereBadge("Tom's Taproom").count(), { label: "the party shown at Tom's Taproom" });
    await eventually(async () => (await page.getByRole("dialog").count()) === 0, { label: "the dialog closing once the place is taken" });
    const after = await snapshot();
    check(after.campaign.scene === "Tom's Taproom", `the scene line follows: ${after.campaign.scene}`);
    const said = (after.messages ?? []).slice(messages);
    check(said.length === 2 && said.every((message) => message.authorType === "system"), `one line for each correction and no narration: ${JSON.stringify(said.map((message) => message.content))}`);
    check(said[1].content === "Correction: the party is at Tom's Taproom, not at Bruno's Nest.", said[1].content);

    // ---- back to a charted place ----
    const row = page.locator(`${root}li button[aria-pressed]`).filter({ hasText: "Bruno's Nest" }).locator("visible=true").first();
    await t.tap(row);
    await eventually(() => button("here").count(), { label: "The party is here, on a place the party is not at" });
    await button("here").scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("charted");
    await t.tap(button("here"));
    await eventually(() => page.getByRole("dialog", { name: "Is the party at Bruno's Nest?" }).count(), { label: "the question, naming the place" });
    await untilStill(page);
    await t.shot("asking");
    check((await submit()).ok(), "the charted place was taken");
    await eventually(() => hereBadge("Bruno's Nest").count(), { label: "the party back at Bruno's Nest" });
    await eventually(async () => (await button("here").count()) === 0, { label: "the control leaves the place the party is at" });
    const listed = page.locator(`${root}li button[aria-pressed]`).filter({ hasText: "Tom's Taproom" }).locator("visible=true");
    await eventually(async () => (await listed.count()) === 0, { label: "the place named by mistake off the map" });

    // ---- refused in plain words, in the dialog ----
    await nameIt("bruno's nest");
    check((await submit()).status() === 409, "the place it is at already is refused");
    await eventually(() => form.getByText("The party is already at Bruno's Nest.").count(), { label: "why, in the dialog" });
    await untilStill(page);
    await t.shot("refused");
    await t.tap(form.getByRole("button", { name: "Cancel" }));
    await eventually(async () => (await page.getByRole("dialog").count()) === 0, { label: "the dialog closing" });

    // ---- and out of it again, so its own menu has something to say ----
    await nameIt("Tom's Taproom");
    check((await submit()).ok(), "a place that went off the map is taken by name again");
    await eventually(() => hereBadge("Tom's Taproom").count(), { label: "the party at Tom's Taproom again" });

    // ---- the GM's side open: the area's own menu carries it ----
    check((await playUnspoiled(false)).ok(), "the GM's side is opened");
    try {
      const other = page.locator(`${root}li button[aria-pressed]`).filter({ hasText: "Bruno's Nest" }).locator("visible=true").first();
      if ((await other.getAttribute("aria-pressed")) !== "true") await t.tap(other);
      const menu = page.locator(`${root}button[aria-haspopup="menu"][aria-label*="Bruno's Nest"]`).locator("visible=true").first();
      await eventually(() => menu.count(), { label: "the area's menu, with the GM's side open" });
      await menu.scrollIntoViewIfNeeded();
      await t.tap(menu);
      const item = page.getByRole("menuitem", { name: "The party is here" });
      await eventually(() => item.count(), { label: "The party is here, in the area's menu" });
      await untilStill(page);
      await t.shot("menu");
      await t.tap(item);
      await eventually(() => page.getByRole("dialog", { name: "Is the party at Bruno's Nest?" }).count(), { label: "the same question, from the menu" });
      check((await submit()).ok(), "the menu's place was taken");
      await eventually(() => hereBadge("Bruno's Nest").count(), { label: "the party at Bruno's Nest once more" });
    } finally {
      // play-unspoiled plays this same table next.
      check((await playUnspoiled(true)).ok(), "the GM's side is closed again");
    }
  },
};
