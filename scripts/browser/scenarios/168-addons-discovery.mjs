// Addons lived only behind Admin > Addons, with nothing anywhere pointing
// there: the board's View switch hid itself until a view was installed, so a
// host never learned the board could be drawn another way. Now an admin finds
// them three ways, none of them in a player's face:
//   - the board's View row shows "More views" to an admin only, opening
//     Admin > Addons (?tab=addons, which the apps' router carries);
//   - the Addons tab wears a dot while the catalog lists an addon this
//     server can run that this admin has not been shown, until they open it;
//   - the guided setup's last step has an Addons line with a Browse link.
import { check, eventually, untilStill } from "../lib.mjs";

// The admin panel's real answer, with one more addon on the catalog that
// fits this server and is not installed, so the dot has news to mark
// whatever the live catalog lists for this platform today.
async function withNewCatalogEntry(page) {
  await page.route("**/api/admin/addons", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const state = await response.json();
    const model = state.catalog.addons[0];
    if (model) {
      state.catalog.addons.push({ ...model, id: "discovery-fixture", name: "Discovery fixture", installed: false, fit: { ok: true, reason: "" }, clashes: [] });
    }
    return route.fulfill({ response, json: state });
  });
}

export default {
  name: "addons-discovery",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids } = t;
    const tab = page.locator(`${root}[role="radio"]`).filter({ hasText: /^Addons/ }).locator("visible=true").first();
    const dot = tab.locator("[data-addons-new]");

    // The harness's app is the Android shell, which runs no addons yet
    // (src/lib/addons/use-addons.ts): nothing may point at a tab it hides.
    if (t.app) {
      await t.open(`/campaigns/${ids.campaignId}`);
      const board = page.locator(`${root}[aria-label^="Board view"]`).locator("visible=true").first();
      await eventually(() => board.isVisible(), { timeoutMs: 30_000, label: "the board" });
      await untilStill(page).catch(() => undefined);
      check((await page.locator(`${root}[data-addons-pointer]`).count()) === 0, "the Android app shows no pointer to addons");
      await t.open("/admin?tab=addons");
      const settings = page.locator(`${root}[role="radio"]`).filter({ hasText: /^Server settings/i }).locator("visible=true").first();
      await eventually(() => settings.isVisible(), { timeoutMs: 30_000, label: "the admin tabs" });
      check((await settings.getAttribute("aria-checked")) === "true", "?tab=addons opens Server settings where the Addons tab is hidden");
      check((await tab.count()) === 0, "and there is no Addons tab");
      return;
    }

    // The board, as the seeded lead, who runs the server.
    await t.open(`/campaigns/${ids.campaignId}`);
    const more = page.locator(`${root}[data-addons-pointer]`).locator("visible=true").first();
    await eventually(() => more.isVisible(), { timeoutMs: 30_000, label: "the board's More views for an admin" });
    check((await more.textContent())?.includes("More views"), "the pointer says what it opens");
    const height = (await more.boundingBox())?.height ?? 0;
    check(height >= 31, `it is as tall as the View pills beside it (${Math.round(height)}px)`);
    await untilStill(page).catch(() => undefined);
    await t.shot("board-pointer");

    await t.tap(more);
    await eventually(() => tab.isVisible(), { timeoutMs: 30_000, label: "Admin > Addons" });
    await eventually(async () => (await tab.getAttribute("aria-checked")) === "true", { label: "the Addons tab is the one open" });

    // A player, who cannot install one, sees no pointer and, with no view
    // installed, no View row at all.
    await page.route("**/api/addons", async (route) => {
      const response = await route.fetch();
      return route.fulfill({ response, json: { ...(await response.json()), canInstall: false } });
    });
    await t.open(`/campaigns/${ids.campaignId}`);
    const board = page.locator(`${root}[aria-label^="Board view"]`).locator("visible=true").first();
    await eventually(() => board.isVisible(), { timeoutMs: 30_000, label: "the board" });
    await untilStill(page).catch(() => undefined);
    check((await page.locator(`${root}[data-addons-pointer]`).count()) === 0, "no pointer for someone who cannot install addons");
    check((await page.locator(`${root}[role="radiogroup"][aria-label="How the board is drawn"]`).count()) === 0, "and no View row with nothing to choose");
    await page.unroute("**/api/addons");

    // The dot: news until the tab is opened, gone after.
    await withNewCatalogEntry(page);
    await t.open("/admin");
    await page.evaluate(() => window.localStorage.removeItem("odm.addonsSeen"));
    await t.open("/admin");
    await eventually(() => dot.count(), { timeoutMs: 30_000, label: "the Addons tab's dot" });
    check((await tab.textContent())?.includes("new addons on the list"), "a screen reader hears why the dot is there");
    await t.shot("tab-dot");
    await t.tap(tab);
    await eventually(async () => (await dot.count()) === 0, { label: "the dot clears once the tab is open" });
    await t.open("/admin");
    await eventually(() => tab.isVisible(), { label: "the admin tabs" });
    // The catalog is asked afresh on each visit; give it the time it takes.
    await page.waitForResponse((response) => response.url().includes("/api/admin/addons")).catch(() => undefined);
    await untilStill(page).catch(() => undefined);
    check((await dot.count()) === 0, "and stays cleared on the next visit");

    // The guided setup's last step, walked by skipping each question.
    await t.open("/setup");
    const row = page.locator(`${root}[data-setup-addons]`).locator("visible=true").first();
    for (let step = 0; step < 8 && !(await row.isVisible()); step += 1) {
      const skip = page.getByRole("button", { name: /^Skip for now/ }).locator("visible=true").first();
      const next = page.getByRole("button", { name: /^(Begin|Continue|Start|Next|Finish)/i }).locator("visible=true").first();
      await eventually(async () => (await skip.isVisible()) || (await next.isVisible()) || (await row.isVisible()), { timeoutMs: 20_000, label: `setup step ${step + 1}` });
      if (await row.isVisible()) break;
      // The storyteller step has no Skip and its Continue waits for a door:
      // on a runner with no model and no key, pick the person at the table.
      const person = page.locator('button, [role="radio"]').filter({ hasText: "A person at the table" }).locator("visible=true").first();
      if (!(await skip.isVisible()) && (await next.getAttribute("aria-disabled")) === "true" && (await person.count())) {
        await t.tap(person);
        await untilStill(page).catch(() => undefined);
      }
      // The Ready step has no Skip either, and its Addons line comes once the
      // catalog has answered: Begin would leave the setup without it.
      if (!(await skip.isVisible())) {
        await eventually(() => row.isVisible(), { timeoutMs: 3_000, label: "the Addons line" }).catch(() => undefined);
        if (await row.isVisible()) break;
      }
      await t.tap((await skip.isVisible()) ? skip : next);
      await untilStill(page).catch(() => undefined);
    }
    await eventually(() => row.isVisible(), { timeoutMs: 30_000, label: "the Ready step's Addons line" });
    check((await row.textContent())?.includes("on the list"), "it says how many are on the list");
    await t.shot("setup-row");
    const browse = row.getByRole("link", { name: "Browse" });
    const browseHeight = (await browse.boundingBox())?.height ?? 0;
    check(browseHeight >= 28, `Browse is as tall as the Change buttons beside it (${Math.round(browseHeight)}px)`);
    await t.tap(browse);
    await eventually(async () => (await tab.getAttribute("aria-checked").catch(() => null)) === "true", { timeoutMs: 30_000, label: "Browse opens Admin > Addons" });
  },
};
