// Arc run 2027-01-01: Shield was offered against a 20 that beat AC 15, and
// again with the +5 that could not turn it, with nothing on the card to say
// so. Here a goblin's 20 has just landed on a wizard of AC 12: the card is
// still hers to play (the bonus holds until her next turn), and says that
// this blow lands all the same, whole, at phone width, by night and by day.
// The rule is held by scripts/test-reaction-hits.mjs.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

const LANDS = "This lands all the same: +5 AC does not turn it. The bonus holds until your next turn.";

export default {
  name: "shield-lands-anyway",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api, root, ids } = t;
    const { pastShield } = ids.bench2[t.viewport];
    const visible = (selector) => page.locator(`${root}${selector}`).locator("visible=true").first();
    const open = ((await (await api.get(`${base}/api/campaigns/${pastShield.id}`)).json()).encounter?.lastHits ?? []).filter((hit) => hit.characterId === pastShield.isolde.id);
    check(open.length === 1 && open[0].pastShield === true, `one open hit, which +5 AC does not turn (${JSON.stringify(open).slice(0, 300)})`);

    await t.open(`/campaigns/${pastShield.id}`);
    const hand = visible('section[aria-label="Your hand"]');
    const tableTab = page.locator(`${root}nav.cine-bottombar`).getByRole("button", { name: "Table", exact: true }).locator("visible=true").first();
    await eventually(
      async () => {
        if (await hand.isVisible().catch(() => false)) return true;
        if (await tableTab.count()) await t.tap(tableTab).catch(() => undefined);
        return false;
      },
      { timeoutMs: 60_000, every: 1_000, label: "the Hand" },
    );
    // The fight's title card plays over the table as the page meets the fight.
    const title = page.getByText(/^roll initiative$/i).locator("visible=true");
    await eventually(async () => (await title.count()) > 0, { timeoutMs: 8_000, label: "the title card" }).catch(() => undefined);
    await eventually(async () => (await title.count()) === 0, { timeoutMs: 30_000, label: "the title card gone" });
    const shield = hand.getByRole("button", { name: /^Shield/ }).first();
    await eventually(() => shield.isVisible(), { timeoutMs: 30_000, label: "Shield, offered for the hit" });
    check((await shield.getAttribute("aria-disabled")) !== "true", "Shield is hers to play");
    await t.tap(shield);
    const rules = hand.getByText(LANDS).locator("visible=true").first();
    await eventually(() => rules.count(), { label: "the line that says the blow lands all the same" });
    await untilStill(page).catch(() => undefined);
    const fit = await rules.evaluate((node) => {
      const box = node.getBoundingClientRect();
      return { left: box.left, right: box.right, cut: node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1, wide: window.innerWidth, size: parseFloat(getComputedStyle(node).fontSize) };
    });
    check(fit.left >= 0 && fit.right <= fit.wide + 1 && !fit.cut && fit.size >= 12, `it shows whole, at a size that reads (${JSON.stringify(fit)})`);
    await rules.evaluate((node) => (node.parentElement ?? node).setAttribute("data-lands", "1"));
    const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
    for (const mode of ["dark", "light"]) {
      await page.evaluate((value) => (document.documentElement.dataset.theme = value), mode);
      await untilStill(page).catch(() => undefined);
      const found = await axeViolations(page, '[data-lands="1"]');
      check(found.length === 0, `the line fails axe in the ${mode} theme: ${JSON.stringify(found).slice(0, 500)}`);
      await t.shot(`shield-lands-${mode}`);
    }
    await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
  },
};
