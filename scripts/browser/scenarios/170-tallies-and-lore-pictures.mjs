// The notes wave, P1. On The Counted Road (two sessions played):
//
//   - The Party tab's tallies list both characters with their counts over
//     the campaign, the fighter's damage marked as the party's best, the
//     rows arriving with motion, clean under axe by night and by day.
//   - A name there opens that character's sheet, whose Tallies count up,
//     say what came of this session, and carry the rest on one line.
//   - Under an opened lore entry the lead (who writes the lore here, at an
//     AI-run table with pictures on) is offered "Paint from this entry",
//     told how it is painted, and pressing it shows where the picture is:
//     waiting, painting, ready, or refused with why and Retry.
import { axeViolations, check, eventually, laidOutBox, openPanelTab, untilStill } from "../lib.mjs";

async function axeClean(page, selector, where) {
  const found = await axeViolations(page, selector);
  check(!found.length, `axe on ${where}: ${found.map((entry) => `${entry.id}: ${entry.help}`).join("; ").slice(0, 600)}`);
}

async function inTheme(page, theme) {
  await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
  await untilStill(page);
}

// Counts every animation that plays inside the first element matching the
// selector from the moment it appears, so motion is proven even when it is
// over by the time a check could look.
function watchMotion(page, selector, key) {
  return page.evaluate(
    ({ selector, key }) => {
      window[key] = 0;
      const look = () => {
        const node = document.querySelector(selector);
        if (node) window[key] = Math.max(window[key], node.getAnimations({ subtree: true }).length);
      };
      const observer = new MutationObserver(() => requestAnimationFrame(look));
      observer.observe(document.body, { childList: true, subtree: true });
      window.setTimeout(() => observer.disconnect(), 30_000);
    },
    { selector, key },
  );
}

export default {
  name: "tallies-and-lore-pictures",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    const table = ids.tallies[viewport];
    await t.open(`/campaigns/${table.id}`);
    await watchMotion(page, '[data-testid="party-tallies"]', "__partyMotion");
    await openPanelTab(t, "party");

    // The party side by side.
    const party = page.locator(`${root}[data-testid="party-tallies"]`).locator("visible=true").first();
    await eventually(() => party.count(), { timeoutMs: 30_000, label: "the party's tallies" });
    const fighterRow = party.locator(`[data-tally-row="${table.fighter}"]`);
    await eventually(async () => /Dorn Vale\s*34\s*1\s*0\s*1/.test(((await fighterRow.textContent()) ?? "").replace(/Party best/g, "")), {
      timeoutMs: 20_000,
      label: "Dorn's counts: 34 dealt, 1 down, 0 healed, 1 critical hit",
    });
    const clericRow = party.locator(`[data-tally-row="${table.cleric}"]`);
    check(/Ilsa Brand\s*0\s*0\s*12\s*0/.test(((await clericRow.textContent()) ?? "").replace(/Party best/g, "")), `Ilsa's counts: ${await clericRow.textContent()}`);
    check((await fighterRow.getByLabel("Party best").count()) >= 1, "the fighter's damage wears the trophy");
    check((await clericRow.getByLabel("Party best").count()) >= 1, "the cleric's healing wears the trophy");
    // A phone mounts the Party tab before it is shown, so its arrival may be
    // over by now: leaving for another Party sub-tab and coming back mounts
    // the card again, and that arrival is the one measured.
    if (!(await page.evaluate(() => window.__partyMotion))) {
      const pill = (name) => page.locator(`${root}[data-pill-group] button`).filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).locator("visible=true").first();
      await t.tap(pill("Factions"));
      await eventually(async () => (await party.count()) === 0, { label: "the roster left" });
      await watchMotion(page, '[data-testid="party-tallies"]', "__partyMotion");
      await t.tap(pill("Roster"));
      await eventually(() => party.count(), { timeoutMs: 20_000, label: "the party's tallies again" });
      await eventually(async () => (await page.evaluate(() => window.__partyMotion)) > 0, { timeoutMs: 5_000, label: "the party's tallies arriving with motion" }).catch(() => undefined);
    }
    const partyMotion = await page.evaluate(() => window.__partyMotion);
    check(partyMotion > 0, `the party's tallies arrived with motion (${partyMotion} animations)`);
    await party.scrollIntoViewIfNeeded();
    await untilStill(page);
    await axeClean(page, `${root}[data-testid="party-tallies"]`, "the party's tallies at night");
    await t.shot("party-tallies");
    await inTheme(page, "light");
    await axeClean(page, `${root}[data-testid="party-tallies"]`, "the party's tallies by day");
    await t.shot("party-tallies-day");
    await inTheme(page, "dark");

    // A name opens the sheet, whose Tallies count up with this session's.
    await watchMotion(page, '[data-testid="sheet-tallies"]', "__sheetMotion");
    await t.tap(fighterRow.getByRole("button", { name: "Dorn Vale" }));
    const sheet = page.locator('[data-testid="sheet-tallies"]').locator("visible=true").first();
    await eventually(() => sheet.count(), { timeoutMs: 20_000, label: "Dorn's sheet tallies" });
    const dealt = sheet.locator('[data-tally="dealt"]').first();
    await eventually(async () => /Damage dealt\s*34/.test((await dealt.textContent()) ?? ""), { timeoutMs: 10_000, label: "the damage counted up to 34" });
    check(/\+11 this session/.test((await dealt.textContent()) ?? ""), `this session's damage: ${await dealt.textContent()}`);
    check(/Damage taken\s*8/.test((await sheet.textContent()) ?? ""), "damage taken on the line beneath");
    check(/Sessions played\s*2/.test((await sheet.textContent()) ?? ""), "both sessions played");
    const sheetMotion = await page.evaluate(() => window.__sheetMotion);
    check(sheetMotion > 0, `the sheet's tallies arrived with motion (${sheetMotion} animations)`);
    await sheet.scrollIntoViewIfNeeded();
    await untilStill(page);
    await axeClean(page, '[data-testid="sheet-tallies"]', "the sheet's tallies at night");
    await t.shot("sheet-tallies");
    await inTheme(page, "light");
    await axeClean(page, '[data-testid="sheet-tallies"]', "the sheet's tallies by day");
    await t.shot("sheet-tallies-day");
    await inTheme(page, "dark");
    await page.keyboard.press("Escape");
    await eventually(async () => (await sheet.count()) === 0, { label: "the sheet closed" });

    // Story > Facts: the lore, and Paint under the opened entry.
    await openPanelTab(t, "story");
    const factsTab = page.locator(`${root}[data-pill-group] button`).filter({ hasText: /^\s*Facts\s*$/ }).locator("visible=true").first();
    await eventually(() => factsTab.count(), { timeoutMs: 20_000, label: "the Facts sub-tab" });
    await t.tap(factsTab);
    const entry = page.locator(`${root}li`).filter({ hasText: "The Drowned Bell" }).locator("visible=true").first();
    await eventually(() => entry.count(), { timeoutMs: 20_000, label: "the lore entry" });
    await t.tap(entry.getByRole("button", { name: /The Drowned Bell/ }).first());
    const start = entry.locator('[data-testid="lore-paint-start"]');
    await eventually(() => start.count(), { label: "Paint from this entry" });
    check(/Paint from this entry/.test((await start.textContent()) ?? ""), "the button says what it does");
    check(/Secret passages are left out/.test((await entry.textContent()) ?? ""), "the hint says secrets stay out");
    const box = await laidOutBox(start);
    check(box && box.height >= 36, `a finger-sized button (${box?.height})`);
    await start.scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("lore-paint-offer");
    await t.tap(start);
    // Whatever this server's pictures can do, the panel says where it is.
    const paint = entry.locator('[data-testid="world-paint"]');
    await eventually(async () => (await paint.locator("[data-paint-state]").count()) > 0, { timeoutMs: 20_000, label: "the picture's state under the entry" });
    const state = await paint.locator("[data-paint-state]").first().getAttribute("data-paint-state");
    if (state === "failed") {
      check(/Not painted\./.test((await paint.textContent()) ?? ""), "a refusal says so");
      check((await paint.getByRole("button", { name: /Retry/ }).count()) === 1, "a refusal offers Retry");
    }
    await paint.scrollIntoViewIfNeeded();
    await untilStill(page);
    await axeClean(page, `${root}[data-testid="lore-paint"]`, "Paint under the entry at night");
    await t.shot("lore-paint-state");
    await inTheme(page, "light");
    await axeClean(page, `${root}[data-testid="lore-paint"]`, "Paint under the entry by day");
    await t.shot("lore-paint-state-day");
    await inTheme(page, "dark");
  },
};
