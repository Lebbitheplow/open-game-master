// PR 1643 (arc run 2026-12-26, item 81): a turn that ends without the End
// turn button says why. A fighter's turn ended by itself in round 3 with
// movement left, and the table read only "It is now Ilvane Merrow's turn".
//
// A hero's turn ends in three ways: End turn, their player's own words, or
// every part of it used. The two that are not the button each have their line
// on the table:
//   word   Wren's player types "I end my turn." at a table the AI runs (its
//          storyteller is a stand-in that narrates and calls nothing); once
//          the narration is in, the table reads "... at their player's word."
//   spent  with her action and bonus action used, Wren walks her last square
//          on the board; the table reads "... are all used."
// Each line shows whole, night and day, at phone width. The rule is held by
// scripts/test-enforce-turn-end-reason.mjs.
import { check, eventually, openPanelTab, standInNarrator, untilStill } from "../lib.mjs";

const WORD = "Wren Hale's turn ends at their player's word. It is now Corin Vale's turn.";
const SPENT = "Wren Hale's turn ends: their action, bonus action and movement are all used. It is now Corin Vale's turn.";

export default {
  name: "turn-end-reason",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, api, base, ids, viewport } = t;
    const phone = viewport === "phone";
    const { word, spent } = ids.flowTables[viewport];
    const campaign = (table) => `${base}/api/campaigns/${table.id}`;
    const acting = async (table) => (await (await api.get(campaign(table))).json()).encounter?.acting?.id;
    const setTheme = (mode) =>
      page.evaluate((choice) => {
        document.documentElement.dataset.theme = choice;
        document.documentElement.style.colorScheme = choice;
      }, mode);
    // The story is the Table tab on a phone, and beside the board on a desk.
    const showStory = async () => {
      const tableTab = page.locator(`${root}nav.cine-bottombar button`).filter({ hasText: /^\s*Table\s*$/i }).locator("visible=true").first();
      if (await tableTab.count()) await t.tap(tableTab);
    };
    // The line on the table, whole: on screen and not cut by its own box.
    const reads = async (table, words, shot) => {
      const line = page.getByText(words).locator("visible=true").first();
      await eventually(() => line.count(), { timeoutMs: 60_000, label: `the table reading "${words.slice(0, 48)}..."` });
      await line.scrollIntoViewIfNeeded().catch(() => undefined);
      await untilStill(page);
      const fit = await line.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        return { left: rect.left, right: rect.right, cut: node.scrollWidth > node.clientWidth + 1, wide: window.innerWidth };
      });
      check(fit.left >= 0 && fit.right <= fit.wide + 1 && !fit.cut, `the line shows whole (${JSON.stringify(fit)})`);
      check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "and does not push the page sideways");
      await t.shot(`${shot}-night`);
      await setTheme("light");
      await untilStill(page);
      await t.shot(`${shot}-day`);
      await setTheme("dark");
      check((await acting(table)) === table.corin, "the turn has passed to Corin");
    };

    // ---- at their player's word ----
    const model = await standInNarrator();
    try {
      const pointed = await api.patch(`${campaign(word)}/story-settings`, { data: { textProvider: "custom", customBaseUrl: model.url, customModel: "stand-in-narrator" } });
      check(pointed.ok(), `pointing the table at the stand-in answered ${pointed.status()}`);
      await t.open(`/campaigns/${word.id}`);
      await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table" });
      await showStory();
      const said = await api.post(`${campaign(word)}/actions`, { data: { content: "I end my turn.", kind: "do" } });
      check(said.ok(), `Wren's line answered ${said.status()}`);
      await reads(word, WORD, "word");
      check((await page.getByText(/Wren Hale ends their turn/).count()) === 0, "and not the End turn button's own line");
    } finally {
      await api.patch(`${campaign(word)}/story-settings`, { data: { textProvider: "none" } }).catch(() => undefined);
      model.close();
    }

    // ---- every part of it used ----
    await t.open(`/campaigns/${spent.id}`);
    await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the second table" });
    if (phone) await openPanelTab(t, "battle");
    const boardEnd = page.locator(`${root}.board-endturn button`).filter({ hasText: /^\s*End turn\s*$/ }).locator("visible=true");
    await eventually(() => boardEnd.count(), { timeoutMs: 30_000, label: "Wren's turn on the board, one square left" });
    check((await acting(spent)) === spent.wren, "it is Wren's turn before the walk");
    const walked = await api.post(`${campaign(spent)}/battle-map/move`, { data: spent.step });
    check(walked.ok(), `Wren's last square answered ${walked.status()}: ${(await walked.text()).slice(0, 200)}`);
    await eventually(async () => (await boardEnd.count()) === 0, { timeoutMs: 20_000, label: "End turn gone once the turn ended by itself" });
    await showStory();
    await reads(spent, SPENT, "spent");
  },
};
