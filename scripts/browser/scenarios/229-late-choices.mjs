// A choice a level left open is made on the character sheet, whenever the
// player gets to it: Fen Oakapple passed 3rd level with no archetype, and only
// the next level-up, an act later, would have asked again. The sheet's
// "Choices owed" offers the table's own subclasses, one is picked and kept,
// the feature arrives and the block goes. A finger's height on a phone, clean
// under axe by day and night. Answered as a host from before the field (no
// `owedOnSheet`), the sheet only lists the choice, in the older words (website
// only: the app keeps one page and its capabilities for 30 seconds).
import { axeViolations, check, eventually, openPanelTab, untilStill } from "../lib.mjs";

async function openSheet(t) {
  const { page, root, viewport } = t;
  if (viewport === "phone") await openPanelTab(t, "party").catch(() => {});
  const card = page.locator(`${root}button[title="View full character sheet"]`).filter({ hasText: "Fen Oakapple" }).locator("visible=true").first();
  for (const selector of [`${root}[data-tour="tab-party"]`, `${root}.cine-party button`]) {
    if (await card.count()) break;
    const door = page.locator(selector).locator("visible=true").first();
    if (await door.count()) {
      await t.tap(door);
      await eventually(() => card.count(), { timeoutMs: 800 }).catch(() => 0);
    }
  }
  await eventually(() => card.count(), { timeoutMs: 30_000, label: "Fen's party card" });
  await t.tap(card);
  const sheet = page.locator(`${root}[role="dialog"]`).filter({ hasText: "Choices owed" }).first();
  await eventually(() => sheet.count(), { timeoutMs: 20_000, label: "Fen's sheet with the owed choice" });
  return sheet;
}

export default {
  name: "late-choices",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const table = ids.lateTables[viewport];

    if (!t.app) {
      await page.route("**/api/capabilities**", async (route) => {
        const response = await route.fetch();
        const body = await response.json().catch(() => ({}));
        if (body.features) delete body.features.owedOnSheet;
        await route.fulfill({ response, json: body });
      });
      await t.open(`/campaigns/${table.id}`);
      const older = await openSheet(t);
      const text = (await older.textContent()) ?? "";
      check(/The next level-up takes/.test(text), "an older host's sheet says the next level-up takes the archetype");
      check((await older.locator("[data-late-choices]").count()) === 0, "an older host's sheet offers no picker it cannot save");
      await page.unroute("**/api/capabilities**");
    }

    await t.open(`/campaigns/${table.id}`);
    const sheet = await openSheet(t);
    const thief = sheet.locator('[data-owed-subclass="rogue"] button').filter({ hasText: /^Thief$/ }).first();
    await eventually(() => thief.count(), { timeoutMs: 20_000, label: "the archetypes on the sheet" });
    await thief.scrollIntoViewIfNeeded();
    check(!/The next level-up takes/.test((await sheet.textContent()) ?? ""), "the sheet no longer sends the archetype to the next level-up");
    await untilStill(page);
    await t.shot("owed");
    if (viewport === "phone") {
      const measured = await thief.boundingBox();
      check(Boolean(measured && measured.height >= 39.5), `Thief is a finger's height on a phone (${measured?.height})`);
    }
    await t.tap(thief);
    await eventually(async () => (await thief.getAttribute("aria-pressed")) === "true", { label: "the Thief chosen" });
    const keep = sheet.getByRole("button", { name: "Keep these picks" });
    await eventually(() => keep.count(), { label: "the button that keeps the picks" });
    // It arrives, it does not pop: the shared reveal, seen running.
    const entrance = await keep.evaluate((button) => getComputedStyle(button).animationName + button.getAnimations().length);
    check(!/^none0$/.test(entrance), `the button that keeps the picks arrives with a motion (${entrance})`);
    for (const theme of ["dark", "light"]) {
      await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
      await untilStill(page);
      const serious = (await axeViolations(page, `${root}[role="dialog"]`)).filter((violation) => violation.impact === "serious" || violation.impact === "critical");
      check(!serious.length, `axe finds nothing serious on the sheet by ${theme === "dark" ? "night" : "day"} (${serious.map((violation) => violation.id).join(", ")})`);
      await t.shot(`chosen-${theme === "dark" ? "night" : "day"}`);
    }
    await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
    await keep.scrollIntoViewIfNeeded();
    if (viewport === "phone") {
      const measured = await keep.boundingBox();
      check(Boolean(measured && measured.height >= 39.5), `Keep these picks is a finger's height on a phone (${measured?.height})`);
    }
    await t.tap(keep);
    const stored = async () => {
      const snapshot = await (await api.get(`${base}/api/campaigns/${table.id}`)).json();
      return (snapshot.sheets ?? []).find((entry) => entry.id === table.hero);
    };
    await eventually(async () => (await stored())?.subclass === "Thief", { label: "the Thief saved on the sheet" });
    check((await stored()).level === 4, "no level came with the archetype");
    await eventually(async () => (await page.locator(`${root}[data-late-choices]`).count()) === 0, { label: "the block gone once nothing is owed" });
    await t.shot("kept");
  },
};
