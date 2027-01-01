// A journey something stopped (the full epic run of 2027-01-01, #36): ten hours
// of rowing were cut short and told as a quiet stretch, so nobody at the table
// knew why, and the rest of the way was gone. The journey's own line says what
// found the party, and the GM console's Travel, run with no length, rows the
// nine hours that are left. The seed's Tide Road, one per viewport.
import { check, eventually, openPanelTab, untilStill } from "../lib.mjs";

export default {
  name: "stopped-journey",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    const id = ids.stoppedJourneyTables[viewport];
    await t.open(`/campaigns/${id}`);
    await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table's stage" });
    const line = page.getByText(/Something finds them: a boat on a course that closes with theirs/).locator("visible=true").last();
    await eventually(() => line.count(), { timeoutMs: 30_000, label: "what found them, in the journey's own line" });
    await line.scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("found-night");
    const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
    await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
    await untilStill(page);
    await t.shot("found-day");
    await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);

    await openPanelTab(t, "dm");
    const tab = page.locator(`${root}[data-tour="dm-console-tabs"] button`).filter({ hasText: /^world$/i }).locator("visible=true").first();
    await eventually(() => tab.count(), { timeoutMs: 30_000, label: "the console's World tab" });
    await t.tap(tab);
    const open = page.getByRole("button", { name: /^Travel\b/ }).locator("visible=true").first();
    await eventually(() => open.count(), { label: "the console's Travel" });
    await t.tap(open);
    await untilStill(page);
    const run = page.getByRole("button", { name: "Run", exact: true }).locator("visible=true").first();
    await eventually(() => run.count(), { label: "Run" });
    const answered = page.waitForResponse((response) => response.url().endsWith(`/api/campaigns/${id}/dm/invoke`) && response.request().method() === "POST");
    await t.tap(run);
    const body = await (await answered).text();
    check(body.includes('"aboard":"rowboat"') && /"hours":9\b/.test(body), `Travel with no length did not go on with the nine hours left: ${body.slice(0, 400)}`);
  },
};
