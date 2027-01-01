// Arc run 2026-12-28 (items 44 and 46): what a player says their hero does as
// a fight breaks out is kept for that hero's turn, and the table reads that it
// is; and a friend the scene has beside the party has a token on the board.
//
// Two players say what they do in the same breath, and the storyteller (a
// stand-in that opens the fight and then narrates) answers both with
// start_encounter. Both read their own words back, the one up first too (arc
// run 2027-01-01), whole, night and day, at phone width; Mother Quill stands on the party's side. The
// rules are held by scripts/test-enforce-kept-deeds.mjs and
// scripts/test-party-npcs-fight.mjs.
import { check, eventually, openPanelTab, standInNarrator, untilStill } from "../lib.mjs";

const WREN_SAYS = "I vault the table and attack the goblin with my longsword.";
const OPENS = "The fight goes by turns now. Kept for their own turn (say go when it comes):";

export default {
  name: "kept-deeds",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, api, base, ids, viewport } = t;
    const phone = viewport === "phone";
    const table = ids.keptTables[viewport];
    const campaign = `${base}/api/campaigns/${table.id}`;
    const snapshot = async () => (await api.get(campaign)).json();
    const setTheme = (mode) =>
      page.evaluate((choice) => {
        document.documentElement.dataset.theme = choice;
        document.documentElement.style.colorScheme = choice;
      }, mode);
    const bothThemes = async (shot) => {
      await untilStill(page);
      await t.shot(`${shot}-night`);
      await setTheme("light");
      await untilStill(page);
      await t.shot(`${shot}-day`);
      await setTheme("dark");
    };
    const model = await standInNarrator({
      passage: "Steel comes out all down the long tables.",
      opens: { name: "start_encounter", arguments: { enemies: [{ monster: "goblin", count: 1 }], summary: "A goblin at Mother Quill's tables" } },
    });
    try {
      const pointed = await api.patch(`${campaign}/story-settings`, { data: { textProvider: "custom", customBaseUrl: model.url, customModel: "stand-in-narrator" } });
      check(pointed.ok(), `pointing the table at the stand-in answered ${pointed.status()}`);
      await t.open(`/campaigns/${table.id}`);
      await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table" });
      const said = await api.post(`${campaign}/actions`, { data: { content: WREN_SAYS, kind: "do" } });
      check(said.ok(), `Wren's line answered ${said.status()}`);
      await eventually(async () => (await snapshot()).encounter, { timeoutMs: 60_000, label: "the fight" });

      // ---- the friend ----
      const { encounter } = await snapshot();
      const quill = (encounter.enemies ?? []).find((row) => row.displayName === table.friend || row.name === table.friend);
      check(quill, `${table.friend} is in the fight (${JSON.stringify((encounter.enemies ?? []).map((row) => row.displayName ?? row.name))})`);
      await eventually(async () => ((await (await api.get(`${campaign}/battle-map`)).json()).view?.tokens ?? []).some((token) => token.refId === quill.id), { timeoutMs: 30_000, label: `${table.friend}'s token on the board` });
      if (phone) {
        // Battle comes out of More once the page knows of the fight, which is
        // after the server does: opened in between, More no longer held it.
        await eventually(() => page.locator(`${root}[data-tour="tab-battle"]`).locator("visible=true").count(), { timeoutMs: 30_000, label: "the battle tab in the bottom bar" });
        await openPanelTab(t, "battle");
      }
      // The fight's title card plays over the table as it opens.
      const title = page.getByText(/^roll initiative$/i).locator("visible=true");
      await eventually(async () => (await title.count()) === 0, { timeoutMs: 30_000, label: "the title card gone" });
      await bothThemes("board");

      // ---- the words kept ----
      const tableTab = page.locator(`${root}nav.cine-bottombar button`).filter({ hasText: /^\s*Table\s*$/i }).locator("visible=true").first();
      if (await tableTab.count()) await t.tap(tableTab);
      const line = page.getByText(OPENS).locator("visible=true").first();
      await eventually(() => line.count(), { timeoutMs: 60_000, label: "the line that says what is kept" });
      const words = (await line.textContent()) ?? "";
      check(words.includes(`Wren Hale, “${WREN_SAYS}”`) && words.includes(`Corin Vale, “${table.corinSays}”`), `it says back what each of them said, whoever is up first (${words})`);
      await line.scrollIntoViewIfNeeded().catch(() => undefined);
      await untilStill(page);
      const fit = await line.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        return { left: rect.left, right: rect.right, cut: node.scrollWidth > node.clientWidth + 1, wide: window.innerWidth };
      });
      check(fit.left >= 0 && fit.right <= fit.wide + 1 && !fit.cut, `the line shows whole (${JSON.stringify(fit)})`);
      check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "and does not push the page sideways");
      await bothThemes("kept");
    } finally {
      await api.patch(`${campaign}/story-settings`, { data: { textProvider: "none" } }).catch(() => undefined);
      model.close();
    }
  },
};
