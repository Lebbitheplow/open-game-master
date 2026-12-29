// How a Workshop creature fights (issue 1500; src/lib/dm/tactics-logic.ts):
// the monster editor has a "How it fights" box under "What it is", held to
// the length the storyteller is given, and what an author writes there is
// saved with the block. On desktop and phone, by night and by day, on the
// website and in the app's own screens.
import { check, eventually, untilStill } from "../lib.mjs";

const SAID = "Shoots from the treeline, goes for whoever is casting, and runs for the gate when cornered.";

export default {
  name: "monster-tactics",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, api, base } = t;
    await api.post(`${base}/api/profile/tours`, { data: { finished: ["world", "bestiary", "encounters", "homebrew"].map((tool) => ({ id: `workshop-${tool}`, version: 1, how: "ended" })) } });
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Tactics ${Date.now().toString(36)}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const id = (await made.json()).workshop.id;
    const bestiary = `${base}/api/campaigns/${id}/dm/bestiary`;
    const name = `Gate Archer ${t.viewport}${t.app ? " app" : ""} ${Date.now().toString(36)}`;
    let monsterId = null;
    const theme = (choice) =>
      page.evaluate((mode) => {
        window.localStorage.setItem("odm.theme", mode);
        document.documentElement.dataset.theme = mode;
        document.documentElement.style.colorScheme = mode;
      }, choice);
    try {
      const created = await api.post(bestiary, { data: { from: "cr", name, cr: 1 } });
      check(created.ok(), `the monster was made (${created.status()})`);
      monsterId = (await created.json()).monster.id;

      await t.open(`/workshop/${id}?system=bestiary`);
      const row = page.locator(`${root}*`, { hasText: new RegExp(`^${name}$`, "i") }).locator("visible=true").last();
      await eventually(() => row.isVisible(), { timeoutMs: 30_000, label: "the monster on the shelf" });
      await t.tap(row);
      const box = page.locator(`${root}[data-monster-tactics]`).locator("visible=true").first();
      await eventually(() => box.isVisible(), { timeoutMs: 30_000, label: "the How it fights box" });
      await box.scrollIntoViewIfNeeded();
      check((await page.getByLabel("How it fights").locator("visible=true").count()) > 0, "the box is labelled");
      check((await page.getByText("Players never see it.", { exact: false }).locator("visible=true").count()) > 0, "its hint says who reads it");
      check((await box.getAttribute("maxlength")) === "160", "it is held to the length the storyteller is given");

      await box.fill(`${SAID} ${"x".repeat(300)}`);
      check((await box.inputValue()).length === 160, `no more than 160 characters are taken (${(await box.inputValue()).length})`);
      await box.fill(SAID);
      await untilStill(page);
      for (const mode of ["dark", "light"]) {
        await theme(mode);
        await untilStill(page);
        await box.scrollIntoViewIfNeeded();
        await t.shot(`field-${mode}`);
      }
      await theme("dark");

      await t.tap(page.getByRole("button", { name: "Save the block" }).locator("visible=true").first());
      await eventually(
        async () => {
          const response = await api.get(`${bestiary}/${monsterId}`);
          const body = response.ok() ? await response.json() : {};
          return body.monster?.draft?.stats?.tactics === SAID;
        },
        { timeoutMs: 15_000, label: "the block saved with how it fights" },
      );

      // Opened again, the box holds what was written.
      await t.open(`/workshop/${id}?system=bestiary`);
      const again = page.locator(`${root}*`, { hasText: new RegExp(`^${name}$`, "i") }).locator("visible=true").last();
      await eventually(() => again.isVisible(), { timeoutMs: 30_000, label: "the monster on the shelf again" });
      await t.tap(again);
      const kept = page.locator(`${root}[data-monster-tactics]`).locator("visible=true").first();
      await eventually(async () => (await kept.inputValue().catch(() => "")) === SAID, { timeoutMs: 30_000, label: "the box holding what was written" });
    } finally {
      if (monsterId) await api.delete(`${bestiary}/${monsterId}?purge=1`).catch(() => {});
      await api.delete(`${base}/api/workshops/${id}`).catch(() => {});
    }
  },
};
