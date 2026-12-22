// [[dice]] written into lore, at a table (PR 1516, src/lib/db/inline-rolls.ts):
// the engine rolls each die once, keeps the total with the wording, and the
// storyteller, the GM and the players read the same number.
//
//   - the storyteller reads the entry first, through its own search_lore
//     tool, and gets numbers, never an expression;
//   - the GM opens the entry in the table's lore and each die is a chip with
//     the total the storyteller read, a GM's secret passage included;
//   - a player reads the same numbers as plain words, without the secret;
//   - a reload rolls nothing new; the GM's tap rerolls one die on record,
//     and the storyteller and the player follow it.
// Night and day, desktop and phone, axe on the GM's entry.
import { axeViolations, check, eventually, laidOutBox, newContext, openPanelTab, signIn, untilStill } from "../lib.mjs";

export default {
  name: "lore-dice-at-table",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base } = t;
    const tableId = ids.loreDiceTables[t.viewport];
    const campaign = `${base}/api/campaigns/${tableId}`;
    const title = `The Wolf Ferry ${t.viewport}`;
    const body = `[[2d6]] wolves circle the ferry ${t.viewport}, and the toll is [[1d4]] silver a head.\n\n:::secret\nThe ferryman feeds them [[1d8]] scraps a night.\n:::\n\nThe far bank is quiet.`;
    const theme = async (name) => {
      await page.evaluate((value) => (document.documentElement.dataset.theme = value), name);
      await untilStill(page);
    };
    const made = await api.post(`${campaign}/lore`, { data: { category: "geography", title, body, tags: [], visibility: "party" } });
    check(made.ok(), `the entry was written (${made.status()})`);
    const entryId = (await made.json()).entry.id;
    const storyteller = async () => {
      const response = await api.post(`${campaign}/dm/invoke`, { data: { name: "search_lore", args: { query: `wolves ferry toll ${t.viewport}` } } });
      const answer = await response.json().catch(() => ({}));
      const found = (answer.result?.results ?? []).find((row) => String(row.text ?? "").includes(`circle the ferry ${t.viewport}`));
      check(found, `search_lore found the entry (${JSON.stringify(answer).slice(0, 300)})`);
      return String(found.text);
    };
    const numbersIn = (text) => {
      const match = new RegExp(`(\\d+) wolves circle the ferry ${t.viewport}, and the toll is (\\d+) silver`).exec(text);
      check(match, `two numbers in "${text.slice(0, 160)}"`);
      return [Number(match[1]), Number(match[2])];
    };
    const playerContext = await newContext(page.context().browser(), t.viewport, { app: false });
    try {
      // ---- the storyteller reads it first ----
      const told = await storyteller();
      check(!told.includes("[["), `the storyteller reads no expression (${told.slice(0, 160)})`);
      const [wolves, toll] = numbersIn(told);
      check(wolves >= 2 && wolves <= 12 && toll >= 1 && toll <= 4, `the numbers fit their dice (${wolves}, ${toll})`);

      // ---- the GM reads each die with the total kept for it ----
      await t.open(`/campaigns/${tableId}`);
      await openPanelTab(t, "story");
      const factsPill = page.locator(`${root}[data-pill-group] button`, { hasText: /^\s*Facts\s*$/ }).locator("visible=true").first();
      if (await factsPill.count()) await t.tap(factsPill);
      const row = page.locator(`${root}li`).filter({ has: page.getByRole("button", { name: title }) }).locator("visible=true").first();
      await eventually(() => row.count(), { timeoutMs: 30_000, label: "the entry in the table's lore" });
      await t.tap(row.getByRole("button", { name: title }).first());
      const chips = row.locator('[data-testid="inline-die"]');
      await eventually(async () => (await chips.count()) === 3, { label: "three dice in the GM's entry" });
      const label = async (index) => (await chips.nth(index).getAttribute("aria-label")) ?? "";
      check((await label(0)).startsWith(`2d6 came to ${wolves}.`), `the GM's 2d6 is the storyteller's ${wolves} (${await label(0)})`);
      check((await label(1)).startsWith(`1d4 came to ${toll}.`), `the GM's 1d4 is the storyteller's ${toll} (${await label(1)})`);
      check(/^1d8 came to \d+\./.test(await label(2)), `the secret's die is kept too (${await label(2)})`);
      const box = await laidOutBox(chips.first());
      check(box && box.height >= 28, `a die is a target a finger finds (${JSON.stringify(box)})`);
      await row.scrollIntoViewIfNeeded();
      await untilStill(page);
      await t.shot("gm-lore-dice");
      const found = await axeViolations(page, `${root}li:has([data-testid="inline-die"])`);
      check(!found.length, `axe on the GM's entry: ${found.map((entry) => `${entry.id} (${entry.impact})`).join(", ")}`);
      await theme("light");
      await t.shot("gm-lore-dice-day");
      await theme("dark");

      // ---- a player reads the same numbers, and no secret ----
      await signIn(playerContext, base, ids.player, ids.password);
      const playerPage = await playerContext.newPage();
      await playerPage.goto(`${base}/campaigns/${tableId}`, { waitUntil: "networkidle", timeout: 120_000 });
      const storyTab = playerPage.locator('[data-tour="tab-story"]').locator("visible=true").first();
      await eventually(() => storyTab.count(), { timeoutMs: 30_000, label: "the player's Story tab" });
      await (t.touch ? storyTab.tap() : storyTab.click());
      const facts = playerPage.locator("[data-pill-group] button", { hasText: /^\s*Facts\s*$/ }).locator("visible=true").first();
      if (await facts.count()) await (t.touch ? facts.tap() : facts.click());
      const theirs = playerPage.getByRole("button", { name: title }).locator("visible=true").first();
      await eventually(() => theirs.count(), { timeoutMs: 30_000, label: "the entry in the player's lore" });
      await (t.touch ? theirs.tap() : theirs.click());
      const playerRow = playerPage.locator("li").filter({ has: playerPage.getByRole("button", { name: title }) }).locator("visible=true").first();
      await eventually(async () => /wolves circle/.test(await playerRow.innerText()), { label: "the player's entry open" });
      const read = await playerRow.innerText();
      check(read.includes(`${wolves} wolves circle the ferry ${t.viewport}, and the toll is ${toll} silver`), `the player reads ${wolves} and ${toll} (${read.slice(0, 200)})`);
      check(!read.includes("ferryman feeds") && !read.includes("[[") && !read.includes("1d8"), "no secret and no expression reach the player");
      check((await playerRow.locator('[data-testid="inline-die"]').count()) === 0, "the player has nothing to roll");
      await playerRow.scrollIntoViewIfNeeded();
      await playerPage.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await untilStill(playerPage).catch(() => undefined);
      await playerPage.screenshot({ path: t.shotPath("player-lore-dice-day") }).catch(() => {});
      await playerPage.evaluate(() => (document.documentElement.dataset.theme = "dark"));
      await playerPage.screenshot({ path: t.shotPath("player-lore-dice") }).catch(() => {});

      // ---- kept: reading again rolls nothing ----
      const kept = await (await api.get(`${campaign}/lore`)).json();
      const mine = kept.entries.find((entry) => entry.id === entryId);
      check(mine.rolled?.[0] === wolves && mine.rolled?.[1] === toll, `the GM's list holds the kept totals (${JSON.stringify(mine.rolled)})`);
      check(JSON.stringify(numbersIn(await storyteller())) === JSON.stringify([wolves, toll]), "the storyteller reads the same numbers again");

      // ---- the GM rerolls one die on purpose, and everyone follows ----
      const recorded = async () => ((await (await api.get(`${campaign}/rolls`)).json()).rolls ?? []).map((roll) => roll.id);
      const rollsBefore = new Set(await recorded());
      await t.tap(chips.nth(1));
      // The reroll goes on record, then the chip shows the total kept for it
      // (it may land on the same face again, so the record is what is waited on).
      await eventually(async () => (await recorded()).some((id) => !rollsBefore.has(id)), { label: "the reroll on record" });
      let next = 0;
      await eventually(async () => {
        const kept = await (await api.get(`${campaign}/lore`)).json();
        next = kept.entries.find((entry) => entry.id === entryId).rolled[1];
        return (await label(1)).startsWith(`1d4 came to ${next}.`);
      }, { label: "the chip shows the kept reroll" });
      check(numbersIn(await storyteller())[1] === next, `the storyteller reads the reroll ${next}`);
      await playerPage.reload({ waitUntil: "networkidle" });
      const again = await (await playerContext.request.get(`${campaign}/lore`)).json();
      const playerBody = again.entries.find((entry) => entry.id === entryId).body;
      check(playerBody.includes(`toll is ${next} silver`) && playerBody.includes(`${wolves} wolves`), `the player reads the reroll and the kept die (${playerBody.slice(0, 120)})`);
    } finally {
      await playerContext.close().catch(() => {});
      await api.delete(`${campaign}/lore/${entryId}`).catch(() => {});
    }
  },
};
