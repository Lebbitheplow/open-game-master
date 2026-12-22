// The workshop's fight simulator (src/lib/workshop/fight-sim.ts) on the Test
// fight sheet: before anyone sits down, the sheet plays the fight out by the
// rules against the party it has picked and shows how often they win, drop
// and die, with one fewer and one more hero beside it. "How they start"
// (fresh, after a short rest, worn down) changes the numbers, and a
// bestiary creature's Test fight opens the same sheet with "How many" and
// starts a table of that creature alone, which has no set-up to save. An
// older host, with no simulator, shows the sheet as it was.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

async function axeBothThemes(t, selector, name) {
  const { page } = t;
  const night = await axeViolations(page, selector);
  check(night.length === 0, `${name} passes axe: ${JSON.stringify(night).slice(0, 400)}`);
  const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
  await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
  await untilStill(page);
  const day = await axeViolations(page, selector);
  check(day.length === 0, `${name} passes axe in the day theme: ${JSON.stringify(day).slice(0, 400)}`);
  await t.shot(`${name.replace(/\W+/g, "-")}-day`);
  await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
}

export default {
  name: "fight-sim",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api, root } = t;
    const stamp = `${t.viewport}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-4)}`;
    const shop = await api.post(`${base}/api/workshops`, { data: { title: `Sim ${stamp}`, description: "" } });
    check(shop.ok(), "a workshop");
    const workshopId = (await shop.json()).workshop.id;
    // A workshop left behind is one more on the lead's shelf, and
    // empty-states, later in the same CI shard, reads an empty shelf.
    try {
      const fight = await api.post(`${base}/api/campaigns/${workshopId}/dm/encounter-templates`, {
        data: { name: `Ogre pair ${stamp}`, enemies: "ogre x2", battlefield: "a narrow bridge", notes: "" },
      });
      check(fight.ok(), `a prepared fight (${fight.status()})`);
      const templateId = (await fight.json()).template.id;
      const sheetPanel = page.locator('[data-testid="test-fight-sheet"]').locator("visible=true").first();
      const readout = sheetPanel.locator('[data-testid="fight-sim"]');

      // The prepared fight: the numbers arrive on their own, for the stand-ins
      // and for a party one smaller and one larger.
      await t.open(`/workshop/${workshopId}?system=encounters`);
      const button = page.locator(`${root}[data-encounter-deploy="${templateId}"]`).locator("visible=true").first();
      await eventually(() => button.count(), { timeoutMs: 30_000, label: "the fight's button" });
      await t.tap(button);
      await eventually(() => sheetPanel.isVisible(), { timeoutMs: 15_000, label: "the Test fight sheet" });
      await eventually(() => readout.locator("[data-sim-verdict]").count(), { timeoutMs: 30_000, label: "the played-out numbers" });
      const sizes = readout.locator('[data-testid="fight-sim-sizes"] tbody tr');
      check((await sizes.count()) === 3, `three party sizes (${await sizes.count()})`);
      // The column heads read as separate words at every width: at phone
      // width they ran together as "WINSDROPSDEATHS".
      const headGaps = await readout.locator('[data-testid="fight-sim-sizes"] thead th').evaluateAll((cells) => {
        const words = cells.map((cell) => {
          const range = document.createRange();
          range.selectNodeContents(cell);
          return range.getBoundingClientRect();
        });
        return words.slice(1).map((rect, index) => Math.round(rect.left - words[index].right));
      });
      check(headGaps.length === 4 && headGaps.every((gap) => gap >= 6), `the party-size table's column heads keep a gap (${headGaps.join(", ")} px)`);
      const fresh = (await readout.innerText()).replace(/\s+/g, " ");
      check(/the party wins/.test(fresh) && /someone drops/.test(fresh) && /By the XP budget/.test(fresh), `the readout says what it found (${fresh.slice(0, 300)})`);
      // The tiles rise in, one after another (animate-everything).
      const moving = await readout.evaluate((node) => node.getAnimations({ subtree: true }).length + [...node.querySelectorAll(".animate-fade-up")].length);
      check(moving > 0, "the tiles animate in");
      await t.shot("sim-fresh");

      // Worn down: the same fight played from the third fight of the day.
      const worn = sheetPanel.getByRole("radio", { name: /Worn down/ });
      await t.tap(worn);
      await eventually(async () => (await readout.innerText()).replace(/\s+/g, " ") !== fresh && (await readout.getAttribute("aria-busy")) !== "true", {
        timeoutMs: 30_000,
        label: "the numbers played again from worn down",
      });
      await t.shot("sim-worn");
      await axeBothThemes(t, '[data-testid="test-fight-sheet"]', "the Test fight sheet with its numbers");
      await page.keyboard.press("Escape");

      // A bestiary creature, tested alone.
      const brute = await api.post(`${base}/api/campaigns/${workshopId}/dm/bestiary`, { data: { from: "cr", name: `Bridge Brute ${stamp}`, cr: 2 } });
      check(brute.ok(), `a homebrew creature (${brute.status()}: ${(await brute.text()).slice(0, 200)})`);
      await t.open(`/workshop/${workshopId}?system=bestiary`);
      const more = page.getByRole("button", { name: `More for Bridge Brute ${stamp}` }).locator("visible=true").first();
      await eventually(() => more.count(), { timeoutMs: 30_000, label: "the creature's menu" });
      await t.tap(more);
      await t.tap(page.getByRole("menuitem", { name: "Test fight" }));
      await eventually(() => sheetPanel.isVisible(), { timeoutMs: 15_000, label: "the creature's Test fight sheet" });
      const count = sheetPanel.locator("[data-creature-count]");
      check((await count.getAttribute("data-creature-count")) === "1", "one of it to start");
      await t.tap(sheetPanel.getByRole("button", { name: "One more" }));
      await eventually(async () => (await count.getAttribute("data-creature-count")) === "2", { label: "two of it" });
      await eventually(() => readout.locator("[data-sim-verdict]").count(), { timeoutMs: 30_000, label: "the creature's numbers" });
      await t.shot("sim-creature");
      await t.tap(sheetPanel.getByRole("button", { name: /Start the test fight/ }));
      await eventually(async () => (await t.url()).pathname.startsWith("/campaigns/"), { timeoutMs: 60_000, label: "the creature's test table" });
      const tableId = (await t.url()).pathname.split("/")[2];
      const snapshot = await (await api.get(`${base}/api/campaigns/${tableId}`)).json();
      check(snapshot.testFight?.creature === true, `the table knows it tests a creature (${JSON.stringify(snapshot.testFight)})`);
      if (t.viewport !== "phone") {
        const banner = page.locator(`${root}.test-fight-banner`).locator("visible=true").first();
        await eventually(() => banner.isVisible(), { timeoutMs: 30_000, label: "the banner" });
        check(!(await banner.locator("[data-save-setup]").count()), "no set-up to save for a creature tested alone");
      }
      await api.delete(`${base}/api/workshops/${workshopId}/test-fight`);

      // An older host: no simulator, no moment, no creature tests.
      if (t.app) return;
      await page.route("**/api/capabilities**", async (route) => {
        const response = await route.fetch();
        const body = await response.json().catch(() => ({}));
        if (body.features) delete body.features.fightSimulator;
        await route.fulfill({ response, json: body });
      });
      await t.open(`/workshop/${workshopId}?system=encounters`);
      await eventually(() => button.count(), { timeoutMs: 30_000, label: "the fight's button on an older host" });
      await t.tap(button);
      await eventually(() => sheetPanel.isVisible(), { timeoutMs: 15_000, label: "the sheet on an older host" });
      check(!(await sheetPanel.locator('[data-testid="test-fight-condition"]').count()), "no starting moment on an older host");
      check(!(await readout.count()), "no numbers on an older host");
      await page.unroute("**/api/capabilities**");
    } finally {
      await page.unroute("**/api/capabilities**").catch(() => {});
      await api.delete(`${base}/api/workshops/${workshopId}`).catch(() => {});
    }
  },
};
