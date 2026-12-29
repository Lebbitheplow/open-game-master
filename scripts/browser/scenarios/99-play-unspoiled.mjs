// "Play unspoiled" (issue 1688): the lead of a table the AI runs plays their
// own campaign as a surprise. The seeded table starts with the switch on, an
// untold piece of news, a person the party has not met and a roll made
// behind the screen. With it on, the lead's desk shows the switch, the World
// and Context tabs are not offered, and the server sends the lead none of
// the three (asked of the routes themselves, since a secret left out of a
// screen can still be in the browser). Turning it off asks first, and then
// the GM's side is back. The shots are the day and the night theme, on and
// off, and the question in between.
import { check, eventually, openPanelTab } from "../lib.mjs";

const SECRETS = ["Quell the Smuggler", "creeps through the reeds", "cut the coast road"];

export default {
  name: "play-unspoiled",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport, base } = t;
    const id = ids.unspoiledTables[viewport];
    const card = page.locator(`${root}[data-play-unspoiled]`).locator("visible=true").first();
    const state = () => card.getAttribute("data-play-unspoiled").catch(() => null);
    const sent = async () => {
      const answers = await Promise.all(
        ["", "/news", "/rolls", "/codex", "/facts?secrets=1"].map(async (route) => (await t.api.get(`${base}/api/campaigns/${id}${route}`)).text()),
      );
      return SECRETS.filter((secret) => answers.some((answer) => answer.includes(secret)));
    };
    const worldTab = () => page.locator(`${root}[data-tour="tab-world"], ${root}[data-more-tab="world"]`).count();
    const shots = async (name) => {
      await card.scrollIntoViewIfNeeded().catch(() => undefined);
      await page.waitForTimeout(600);
      await t.shot(`${name}-night`);
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await page.waitForTimeout(1000);
      await t.shot(`${name}-day`);
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
      await page.waitForTimeout(400);
    };

    await t.open(`/campaigns/${id}`);
    await openPanelTab(t, "lead");
    await eventually(() => card.count(), { timeoutMs: 30_000, label: "the switch on the lead's desk" });
    check((await state()) === "on", "a table seeded unspoiled shows the switch on");
    check((await sent()).length === 0, `the lead is sent none of the secrets (${(await sent()).join(", ")})`);
    check((await t.api.get(`${base}/api/campaigns/${id}/world`)).status() === 403, "the World's route refuses the lead");
    if (viewport === "desktop") check((await worldTab()) === 0, "the World tab is not offered");
    await shots("on");

    // Turning it off is the peek, and asks first.
    await t.tap(card.getByRole("switch"));
    const question = page.getByText("Show the Game Master's side?").locator("visible=true").first();
    await eventually(() => question.count(), { label: "the question before the secrets" });
    check((await state()) === "on", "nothing is shown until the lead says so");
    await page.waitForTimeout(600);
    await t.shot("asking-night");
    await t.tap(page.getByRole("button", { name: "Show it" }).locator("visible=true").first());
    await eventually(async () => (await state()) === "off", { timeoutMs: 20_000, label: "the switch turning off" });
    await eventually(async () => (await sent()).length === SECRETS.length, { label: "the GM's side reaching the lead" });
    check((await t.api.get(`${base}/api/campaigns/${id}/world`)).status() === 200, "the World's route answers the lead");
    if (viewport === "desktop") await eventually(async () => (await worldTab()) > 0, { label: "the World tab coming back" });
    await shots("off");

    // On again asks nothing, and the secrets leave the answers at once.
    await t.tap(card.getByRole("switch"));
    await eventually(async () => (await state()) === "on", { timeoutMs: 20_000, label: "the switch turning on" });
    check((await sent()).length === 0, "the secrets are gone from the lead's answers again");
    if (viewport === "desktop") await eventually(async () => (await worldTab()) === 0, { label: "the World tab leaving" });
  },
};
