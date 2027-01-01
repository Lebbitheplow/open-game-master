// What a spell's material takes is said where the spell is picked: Bren the
// ranger learned Goodberry, which takes a component pouch no ranger starts
// with, and first heard of it when the cast was refused a session later. The
// level-up's spell step names the pouch and its price under the picks, says
// nothing for a spell with no material, and holds the level back for neither.
// Clean under axe by day and night. The level is not taken, so both viewports
// open the same ranger.
import { axeViolations, check, eventually, openPanelTab, untilStill } from "../lib.mjs";

export default {
  name: "component-pouch",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    await t.open(`/campaigns/${ids.pouchTableId}`);
    if (viewport === "phone") await openPanelTab(t, "party").catch(() => {});
    const dialog = page.locator('[role="dialog"]').last();
    const find = dialog.locator('input[aria-label^="Find a"]').locator("visible=true").first();
    // The dialog opens on its first step; Next walks it to the spells.
    await eventually(
      async () => {
        if (await find.count()) return true;
        const next = dialog.locator("button").filter({ hasText: /^\s*Next\s*$/ }).locator("visible=true");
        if (await next.count()) {
          await t.tap(next.first()).catch(() => {});
          return false;
        }
        const button = page.locator(`${root}button`).filter({ hasText: /Level up to 2/ }).locator("visible=true");
        if (await button.count()) await t.tap(button.first()).catch(() => {});
        return false;
      },
      { timeoutMs: 60_000, label: "the spell step" },
    );
    const note = dialog.locator("[data-material-note]");
    const pick = async (name) => {
      await find.fill(name);
      const tile = dialog.locator(`li[data-spell="${name}"] button[aria-pressed]`).first();
      await eventually(async () => (await tile.count()) > 0, { label: `${name} in the list` });
      await t.tap(tile);
      await eventually(async () => (await tile.getAttribute("aria-pressed")) === "true", { label: `${name} chosen` });
    };
    await pick("Cure Wounds");
    check((await note.count()) === 0, "a spell with no material says nothing");
    await pick("Goodberry");
    await eventually(() => note.count(), { label: "the note on the pouch" });
    const said = ((await note.textContent()) ?? "").trim();
    check(said === "Bren has no component pouch, and cannot cast Goodberry without one. A pouch costs 25 gp where adventuring gear is sold.", `the note names the pouch, the spell and the price (${said})`);
    await note.scrollIntoViewIfNeeded();
    for (const theme of ["dark", "light"]) {
      await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
      await untilStill(page);
      const serious = (await axeViolations(page, "[data-material-note]")).filter((violation) => violation.impact === "serious" || violation.impact === "critical");
      check(!serious.length, `axe finds nothing serious on the note by ${theme === "dark" ? "night" : "day"} (${serious.map((violation) => violation.id).join(", ")})`);
      await t.shot(`note-${theme === "dark" ? "night" : "day"}`);
    }
    await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
    // A hint, never a lock: the level goes on with the spell picked.
    const onward = dialog.locator("button").filter({ hasText: /^\s*(Next|Level up|Confirm)/ }).locator("visible=true").first();
    check(await onward.isEnabled(), "the spell picked without its pouch does not hold the level back");
    await page.keyboard.press("Escape");
    await eventually(async () => (await note.count()) === 0, { label: "the level-up dialog closing" });
  },
};
