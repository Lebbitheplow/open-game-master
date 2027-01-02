// Issue 1630, for a party that is split up: it is in several places at once,
// so the correction asks who is there. The story is in the yard with Kael and
// Tovin; Mira is on record in the basement. She is put somewhere else on her
// own while the story stays, and then where the story is, which ends the
// split and the question with it.
import { axeViolations, check, eventually, openPanelTab, untilStill } from "../lib.mjs";

export default {
  name: "place-correction-split",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport, base } = t;
    const table = ids.splitTables[viewport];
    const snapshot = async () => (await t.api.get(`${base}/api/campaigns/${table.id}`)).json();
    const button = (kind) => page.locator(`${root}[data-place-correction="${kind}"]`).locator("visible=true").first();
    const form = page.getByTestId("place-correction").locator("visible=true").first();
    const chip = (name) => form.getByRole("group", { name: "Who is there" }).getByRole("button", { name });
    const pressed = async (name) => (await chip(name).getAttribute("aria-pressed")) === "true";
    const send = form.getByRole("button", { name: "Correct the place" });
    const submit = async () => {
      const sent = page.waitForResponse((response) => response.url().endsWith("/party/place") && response.request().method() === "POST", { timeout: 30_000 });
      sent.catch(() => {});
      await t.tap(send);
      check((await sent).ok(), "the correction was taken");
      await eventually(async () => (await page.getByRole("dialog").count()) === 0, { label: "the dialog closing" });
    };

    await t.open(`/campaigns/${table.id}`);
    await openPanelTab(t, "map");
    await eventually(() => button("named").count(), { timeoutMs: 30_000, label: "the control" });
    check(/Someone is somewhere else/.test((await button("named").textContent()) ?? ""), "it does not say the party, while the party is in two places");

    // ---- Mira alone, to a place still to be named ----
    await t.tap(button("named"));
    await eventually(() => page.getByRole("dialog", { name: "Who is somewhere else?" }).count(), { label: "the question" });
    check((await pressed(/Kael Reed/)) && (await pressed(/Tovin Ash/)), "those the story is with are picked to start");
    check(!(await pressed(/Mira Holt/)), "whoever is elsewhere is not");
    check(/at The Basement/.test((await chip(/Mira Holt/).textContent()) ?? ""), "and the chip says where the record has her");
    // The chips pop in: measured once they are their own size.
    await untilStill(page);
    const box = await chip(/Mira Holt/).boundingBox();
    check(Boolean(box) && (viewport !== "phone" || box.height >= 40), `a chip a finger can press (${box?.height}px)`);
    await form.getByLabel("Name of the place").fill("The Well House");
    for (const name of [/Kael Reed/, /Tovin Ash/]) {
      await t.tap(chip(name));
    }
    check(await send.isDisabled(), "nobody picked is nobody to correct");
    await t.tap(chip(/Mira Holt/));
    await eventually(() => form.getByText("The story stays at The Yard, with Kael Reed and Tovin Ash.").count(), { label: "what happens to the story, before it is sent" });
    await untilStill(page);
    await t.shot("who-night");
    await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
    await page.waitForTimeout(700);
    await t.shot("who-day");
    const faults = await axeViolations(page, '[role="dialog"]');
    check(faults.length === 0, `the dialog reads to a screen reader: ${JSON.stringify(faults)}`);
    await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
    await page.waitForTimeout(400);
    await submit();
    const moved = await snapshot();
    check(moved.campaign.scene === "The Yard", `the story stayed: ${moved.campaign.scene}`);
    check(JSON.stringify(moved.campaign.party.away.map((group) => [group.place, group.ids])) === JSON.stringify([["The Well House", [table.mira]]]), JSON.stringify(moved.campaign.party.away));
    check(moved.messages.at(-1).content === "Correction: Mira Holt is at The Well House, not at The Basement.", moved.messages.at(-1).content);

    // ---- she was in the yard all along ----
    await eventually(() => button("here").count(), { label: "Who is here, on the very place the story is at" });
    check(/Who is here/.test((await button("here").textContent()) ?? ""), "it asks who");
    await button("here").scrollIntoViewIfNeeded();
    await t.tap(button("here"));
    await eventually(() => page.getByRole("dialog", { name: "Who else is at The Yard?" }).count(), { label: "the question, about where the story is" });
    check((await chip(/Kael Reed/).count()) === 0, "those already there are not asked about");
    check(await send.isDisabled(), "nobody is picked for the lead");
    await t.tap(chip(/Mira Holt/));
    await untilStill(page);
    await t.shot("who-else");
    await submit();
    const back = await snapshot();
    check(back.campaign.party.away.length === 0, "the split is over");
    check(back.messages.at(-1).content === "The party is together again at The Yard.", back.messages.at(-1).content);
    await eventually(async () => /The party is somewhere else/.test((await button("named").textContent()) ?? ""), { label: "the control speaking of the party again" });
    check((await button("here").count()) === 0, "nothing to ask about the place the party is at");
    await untilStill(page);
    await t.shot("together");
  },
};
