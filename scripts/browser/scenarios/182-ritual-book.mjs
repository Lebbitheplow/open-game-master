// Issue #1769: a warlock who swaps an invocation for Book of Ancient Secrets
// as they level is asked for the book's two 1st-level rituals there, one of
// the two may wait, the sheet shows the book apart from the spells known, and
// the one that waited is chosen on the sheet. Before, the swap was saved and
// nothing ever asked for the rituals or showed them.
import { axeViolations, check, eventually, openPanelTab, untilStill } from "../lib.mjs";

async function openSheet(t) {
  const { page, root } = t;
  const card = page.locator(`${root}button[title="View full character sheet"]`).filter({ hasText: "Oriel Marsh" }).locator("visible=true").first();
  for (const selector of [`${root}[data-tour="tab-party"]`, `${root}.cine-party button`]) {
    if (await card.count()) break;
    const door = page.locator(selector).locator("visible=true").first();
    if (await door.count()) {
      await t.tap(door);
      await eventually(() => card.count(), { timeoutMs: 800 }).catch(() => 0);
    }
  }
  await eventually(() => card.count(), { timeoutMs: 30_000, label: "Oriel's party card" });
  await t.tap(card);
  const sheet = page.locator(`${root}[role="dialog"]`).filter({ hasText: "Choices owed" }).first();
  await eventually(() => sheet.count(), { timeoutMs: 20_000, label: "Oriel's sheet with a ritual still owed" });
  return sheet;
}

export default {
  name: "ritual-book",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const table = ids.ritualTables[viewport];
    const stored = async () => {
      const snapshot = await (await api.get(`${base}/api/campaigns/${table.id}`)).json();
      return (snapshot.sheets ?? []).find((entry) => entry.id === table.hero);
    };
    // By night and by day: clean under axe, and a picture of each.
    const bothThemes = async (scope, name) => {
      for (const theme of ["dark", "light"]) {
        await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
        await untilStill(page);
        const serious = (await axeViolations(page, scope)).filter((violation) => violation.impact === "serious" || violation.impact === "critical");
        check(!serious.length, `axe finds nothing serious on ${name} by ${theme === "dark" ? "night" : "day"} (${serious.map((violation) => violation.id).join(", ")})`);
        await t.shot(`${name}-${theme === "dark" ? "night" : "day"}`);
      }
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
    };

    await t.open(`/campaigns/${table.id}`);
    if (viewport === "phone") await openPanelTab(t, "party").catch(() => {});
    const dialog = page.locator('[role="dialog"]').last();
    const next = dialog.locator("button").filter({ hasText: /^\s*Next\s*$/ }).locator("visible=true");
    const giveUp = dialog.getByRole("button", { name: /^Give up Repelling Blast/ });
    await eventually(
      async () => {
        if (await giveUp.count()) return true;
        if (await next.count()) {
          await t.tap(next.first()).catch(() => {});
          return false;
        }
        const button = page.locator(`${root}button`).filter({ hasText: /Level up to 6/ }).locator("visible=true");
        if (await button.count()) await t.tap(button.first()).catch(() => {});
        return false;
      },
      { timeoutMs: 60_000, label: "the level-up's invocation swap" },
    );
    await t.tap(giveUp);
    const taken = dialog.getByRole("button", { name: /^Book of Ancient Secrets/ });
    await eventually(() => taken.count(), { label: "Book of Ancient Secrets among the invocations to take" });
    await t.tap(taken.first());
    await eventually(async () => (await taken.first().getAttribute("aria-pressed")) === "true", { label: "the book taken" });
    check((await giveUp.count()) === 1, "taking the book leaves the player on the step they are on");
    await untilStill(page);
    await t.shot("swap");

    await t.tap(next.first());
    const rituals = dialog.locator("[data-ritual-picks]");
    await eventually(() => rituals.count(), { label: "the book's rituals, asked for in the level-up" });
    const pill = (name) => rituals.getByRole("button", { name, exact: true });
    await eventually(() => pill("Find Familiar").count(), { label: "Find Familiar among the rituals" });
    check((await pill("Comprehend Languages").count()) === 1, "a ritual of any class's list is offered");
    check((await pill("Magic Missile").count()) === 0, "a spell with no ritual tag is not offered");
    check(/The two may wait/.test((await dialog.textContent()) ?? ""), "the step says the two may wait");
    await t.tap(pill("Find Familiar"));
    await eventually(async () => (await pill("Find Familiar").getAttribute("aria-pressed")) === "true", { label: "Find Familiar chosen" });
    if (viewport === "phone") {
      await untilStill(page);
      const measured = await pill("Comprehend Languages").boundingBox();
      check(Boolean(measured && measured.height >= 39.5), `a ritual's pill is a finger's height on a phone (${measured?.height})`);
    }
    await bothThemes('[role="dialog"]', "level-up-rituals");

    // The other waits. The level's new spell is chosen, and the level taken.
    const confirm = dialog.getByRole("button", { name: /^Confirm level up/ });
    await eventually(
      async () => {
        if ((await confirm.count()) && (await confirm.isEnabled())) return true;
        if ((await next.count()) && (await next.first().isEnabled())) {
          await t.tap(next.first()).catch(() => {});
          return false;
        }
        const spell = dialog.getByRole("button", { name: /^(Invisibility|Fear|Darkness)\b/ }).locator("visible=true");
        if (await spell.count()) await t.tap(spell.first()).catch(() => {});
        return false;
      },
      { timeoutMs: 40_000, every: 400, label: "the level-up ready to confirm" },
    );
    await t.tap(confirm);
    await eventually(async () => (await stored())?.level === 6, { timeoutMs: 20_000, label: "6th level saved" });
    const after = await stored();
    check(JSON.stringify(after.spellcasting.spellbook) === '["Find Familiar"]', `the ritual is written in the book (${JSON.stringify(after.spellcasting.spellbook)})`);
    check(!after.spellcasting.known.includes("Find Familiar"), "and is not counted among the spells known");

    // The sheet: the book in its own section, and the one that waited.
    await t.open(`/campaigns/${table.id}`);
    const sheet = await openSheet(t);
    const group = sheet.locator("[data-ritual-picks]");
    await eventually(() => group.count(), { label: "the owed rituals on the sheet" });
    const owed = group.getByRole("button", { name: "Comprehend Languages", exact: true });
    await eventually(() => owed.count(), { label: "Comprehend Languages among the owed rituals" });
    await owed.scrollIntoViewIfNeeded();
    await t.tap(owed);
    await eventually(async () => (await owed.getAttribute("aria-pressed")) === "true", { label: "Comprehend Languages chosen" });
    await bothThemes(`${root}[role="dialog"]`, "owed-ritual");
    await t.tap(sheet.getByRole("button", { name: /^Keep .*Comprehend Languages/ }));
    await eventually(async () => (await stored())?.spellcasting.spellbook?.length === 2, { label: "both rituals saved" });
    await eventually(async () => (await group.count()) === 0, { label: "the picker gone once both are chosen" });
    const book = sheet.locator("[data-ritual-book]");
    if (!(await book.count())) {
      const tab = sheet.getByRole("tab", { name: /Spells/ }).or(sheet.getByRole("button", { name: /^Spells/ })).locator("visible=true");
      if (await tab.count()) await t.tap(tab.first());
    }
    await eventually(async () => (await book.getAttribute("data-ritual-book")) === "2", { label: "the sheet's ritual book" });
    await book.scrollIntoViewIfNeeded();
    const text = (await book.textContent()) ?? "";
    check(/Ritual book/.test(text) && /Find Familiar/.test(text) && /Comprehend Languages/.test(text), `the ritual book names both (${text.slice(0, 160)})`);
    await bothThemes(`${root}[role="dialog"]`, "sheet-ritual-book");

    // The lead's own editor names the book for what it is.
    await t.open(`/campaigns/${table.id}`);
    const card = page.locator(`${root}[data-party-card="${table.hero}"]`).locator("visible=true").first();
    for (const selector of [`${root}[data-tour="tab-party"]`, `${root}.cine-party button`]) {
      if (await card.count()) break;
      const door = page.locator(selector).locator("visible=true").first();
      if (await door.count()) {
        await t.tap(door);
        await eventually(() => card.count(), { timeoutMs: 800 }).catch(() => 0);
      }
    }
    await eventually(() => card.count(), { timeoutMs: 30_000, label: "Oriel's party card" });
    await t.tap(card.getByRole("button", { name: /^Options for / }));
    await t.tap(page.getByRole("menuitem", { name: "Adjust stats" }));
    const adjust = page.getByRole("dialog", { name: /^Adjust / });
    const list = adjust.getByText("Ritual book", { exact: true });
    await eventually(() => list.count(), { label: "the ritual book in the lead's editor" });
    await list.first().scrollIntoViewIfNeeded();
    await untilStill(page);
    check((await adjust.getByText("Spellbook", { exact: true }).count()) === 0, "a warlock has no spellbook there");
    await t.shot("lead-editor");

    // The builder, opened on a warlock who holds the book: the two are the
    // invocation's picks, and none of them a spell known.
    await t.open(`/characters/${ids.ritualTables.library}/edit`);
    const active = `${root}section[data-active]`;
    const kept = page.locator(`${active} [data-ritual-picks]`).locator("visible=true");
    const calling = page.locator(`${active} [data-summary-edit="calling"]`).locator("visible=true");
    await eventually(
      async () => {
        if (await kept.count()) return true;
        if (await calling.count()) await t.tap(calling.first()).catch(() => {});
        return false;
      },
      { timeoutMs: 45_000, every: 500, label: "the book's rituals in the builder" },
    );
    await eventually(async () => (await kept.locator('[aria-pressed="true"]').count()) === 2, { label: "the two rituals held in the builder" });
    await kept.scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("builder");
  },
};
