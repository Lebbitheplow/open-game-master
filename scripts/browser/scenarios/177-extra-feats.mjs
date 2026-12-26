// A feat beyond what the level earned (issue 1542). A player's hero sits down
// with one from their library: it waits on their row in the lobby until the
// lead answers, and comes onto the sheet with what it gives. The lead gives
// another from the Adjust dialog, with its ability point, and takes one back
// with everything it gave; the sheet says who gave what. In the library the
// owner does the same for their own hero, and the build editor says the extra
// feats are not its to change.
import { axeViolations, check, eventually, laidOutBox, untilStill } from "../lib.mjs";

async function axeBothThemes(t, selector, name) {
  const { page } = t;
  const night = await axeViolations(page, selector);
  check(!night.length, `${name} passes axe: ${JSON.stringify(night).slice(0, 500)}`);
  const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
  await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
  await untilStill(page);
  const day = await axeViolations(page, selector);
  await t.shot(`${name.replace(/\W+/g, "-")}-day`);
  await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
  check(!day.length, `${name} passes axe in the day theme: ${JSON.stringify(day).slice(0, 500)}`);
  await untilStill(page);
}

export default {
  name: "extra-feats",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const table = ids.extraFeats[viewport];
    const visible = (locator) => locator.locator("visible=true").first();
    const heroOf = async () => (await (await api.get(`${base}/api/campaigns/${table.id}`)).json()).sheets.find((sheet) => sheet.id === table.hero);
    const moving = (locator) => locator.evaluate((element) => element.getAnimations({ subtree: true }).length);
    const fingerSized = async (locator, what) => {
      const box = await laidOutBox(locator);
      check(box.height >= 40, `${what} is a finger's height (${JSON.stringify(box)})`);
    };
    // Picks a feat from the search in the editor that is open.
    const pick = async (scope, query, name) => {
      await t.tap(visible(scope.getByRole("button", { name: /^(Give an extra feat|Give another feat)$/ })));
      const search = visible(scope.getByPlaceholder("Search feats (e.g. alert, tough)"));
      await eventually(() => search.count(), { label: "the feat search" });
      await search.fill(query);
      const row = visible(scope.locator("li button").filter({ hasText: name }));
      await eventually(() => row.count(), { timeoutMs: 30_000, label: `${name} in the search` });
      await t.tap(row);
      const card = visible(scope.locator(`[data-new-feat="${name}"]`));
      await eventually(() => card.count(), { label: `the card for ${name}` });
      check((await moving(card)) > 0, `the card for ${name} arrives with motion`);
      return card;
    };

    // ---- the lobby: the hero's own feat waits for the lead's word ----
    await t.open(`/campaigns/${table.id}`);
    const ask = visible(page.locator(`${root}[data-extra-feat-ask="Tough"]`));
    await eventually(() => ask.count(), { timeoutMs: 30_000, label: "Orla's extra feat asked about" });
    check(/brings an extra feat: Tough/.test(await ask.innerText()), `the ask names the feat (${await ask.innerText()})`);
    check(!(await heroOf()).feats.includes("Tough"), "a feat that waits is not on the sheet");
    await ask.scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("ask");
    await axeBothThemes(t, `${root}[data-extra-feat-ask="Tough"]`, "ask");
    const allow = visible(ask.getByRole("button", { name: "Allow Tough for Orla Venn" }));
    if (viewport === "phone") await fingerSized(allow, "Allow");
    await t.tap(allow);
    await eventually(async () => (await page.locator("[data-leaving] [data-extra-feat-ask]").count()) || !(await ask.count()), { every: 20, label: "the ask leaving" });
    await eventually(async () => !(await page.locator("[data-extra-feat-ask]").count()), { label: "the ask gone" });
    let hero = await heroOf();
    check(hero.feats.includes("Tough") && hero.maxHp === table.maxHp + 6, `Tough counts, with its hit points (${hero.feats}, ${hero.maxHp} from ${table.maxHp})`);

    // ---- the lead gives another, and takes the first back ----
    await t.tap(visible(page.locator(root ? `${root} button` : "button").filter({ hasText: /adjust hero/i })));
    const dialog = visible(page.getByRole("dialog"));
    const editor = dialog.locator("[data-extra-feats]");
    await eventually(() => editor.count(), { timeoutMs: 30_000, label: "the extra feats in Adjust" });
    await editor.scrollIntoViewIfNeeded();
    const tough = visible(editor.locator('[data-extra-feat="Tough"]'));
    check(new RegExp(`Extra feat from ${ids.player}`).test(await tough.innerText()), `the feat says who gave it (${await tough.innerText()})`);
    const card = await pick(editor, "resilient", "Resilient");
    await untilStill(page);
    await t.tap(visible(card.getByRole("button", { name: "Resilient raises" })));
    await t.tap(visible(page.getByRole("menuitemradio", { name: /^Wisdom/ })));
    await eventually(async () => /Wisdom \d+ → \d+/.test(await card.innerText()), { label: "what Resilient raises" });
    const takeBack = visible(tough.getByRole("button", { name: "Take back Tough" }));
    if (viewport === "phone") await fingerSized(takeBack, "Take back");
    await takeBack.focus();
    await page.keyboard.press("Enter");
    await eventually(async () => /Goes when you save/.test(await tough.innerText()), { label: "Tough marked to go" });
    await untilStill(page);
    await card.scrollIntoViewIfNeeded();
    await t.shot("give");
    await axeBothThemes(t, "[data-extra-feats]", "give");
    const wis = hero.abilities.wis;
    await t.tap(visible(dialog.getByRole("button", { name: "Save", exact: true })));
    await eventually(async () => !(await page.locator("[data-extra-feats]").count()), { timeoutMs: 30_000, label: "Adjust closing on the save" });
    hero = await heroOf();
    check(hero.feats.join() === "Resilient" && hero.maxHp === table.maxHp, `Tough went with its hit points (${hero.feats}, ${hero.maxHp})`);
    check(hero.abilities.wis === wis + 1 && hero.proficiencies.saves.includes("wis"), `Resilient is whole (Wisdom ${hero.abilities.wis}, saves ${hero.proficiencies.saves})`);
    check(hero.extraFeats.some((entry) => entry.feat === "Tough" && entry.state === "out"), "the hero's own feat is left out here, not lost");
    await untilStill(page);

    // ---- the library: the owner gives their own hero one ----
    const mine = async () => (await (await api.get(`${base}/api/characters/${table.library}`)).json()).character.sheet;
    const before = await mine();
    await t.open(`/characters/${table.library}`);
    const give = visible(page.locator(`${root}button`).filter({ hasText: /Give an extra feat/ }));
    await eventually(() => give.count(), { timeoutMs: 30_000, label: "Give an extra feat on the character page" });
    await give.scrollIntoViewIfNeeded();
    await t.tap(give);
    const shelf = visible(page.getByRole("dialog")).locator("[data-extra-feats]");
    await eventually(() => shelf.count(), { label: "the extra feats dialog" });
    await pick(shelf, "tough", "Tough");
    await untilStill(page);
    await t.shot("library");
    await axeBothThemes(t, '[role="dialog"]', "library");
    await t.tap(visible(page.getByRole("dialog").getByRole("button", { name: "Save", exact: true })));
    const chip = visible(page.locator(`${root}.info-chip`).filter({ hasText: "Tough" }));
    await eventually(() => chip.count(), { timeoutMs: 30_000, label: "Tough on the character page" });
    check(/Extra feat from/.test(await chip.innerText()), `the chip says the feat is extra (${await chip.innerText()})`);
    check((await mine()).maxHp === before.maxHp + 6, "the shelf's hero has Tough's hit points");
    await chip.scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("chip");

    // The build editor works on the build alone, and says so.
    await t.tap(visible(page.locator(`${root}a`).filter({ hasText: /^\s*Edit build\s*$/ })));
    const stay = visible(page.locator(`${root}[data-extra-feats-stay]`));
    await eventually(() => stay.count(), { timeoutMs: 30_000, label: "the build editor's word on extra feats" });
    const save = visible(page.locator(`${root}button`).filter({ hasText: /^Save changes$/ }));
    await eventually(async () => (await save.count()) > 0 && (await save.isEnabled()), { timeoutMs: 30_000, label: "Save changes" });
    await t.shot("build");
    await t.tap(save);
    await eventually(async () => !(await stay.count()), { timeoutMs: 30_000, label: "the edit saved" });
    const after = await mine();
    check(after.feats.join() === "Tough" && after.maxHp === before.maxHp + 6 && after.extraFeats.length === 1, `an edit keeps the extra feat whole (${after.feats}, ${after.maxHp})`);
  },
};
