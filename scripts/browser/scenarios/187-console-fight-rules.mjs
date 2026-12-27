// The GM console's two fields from the fight rules pass, where a person meets
// them:
//   Start a fight: "Ready before it began" (fightReadied), a chip picker like
//   Not at this fight with nobody picked: a hero picked rolls initiative with
//   advantage, as one who had an action readied before the fight would;
//   Cast a buff: "Cast it again" (castRenew), a switch that starts off: a spell
//   still running on its target from the same caster is not cast twice unless
//   the person running the table says so.
// Each is labelled, at its default, a finger's height on a phone, clean under
// axe and legible in the night and day themes. Answered as a host from before
// them (no `features`), each is left out, since that host would strip what it
// asks unread. That pass runs on the website only: the app keeps one page and
// its capabilities for 30 seconds. Nothing is run: the seed's Clock Table, one
// per viewport, stays as it was.
// And the line a table reads when full hands no longer stop a spell: on the
// seed's Fight Rules Table a cleric with hammer and shield cast Guidance on
// his own turn, and the chat says the hammer went away for it.
import { axeViolations, check, eventually, openPanelTab, untilStill, upTo } from "../lib.mjs";

export default {
  name: "console-fight-rules",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, viewport } = t;
    const table = ids.clockTables[viewport];
    const phone = viewport === "phone";
    const formScope = `${root}[data-tour="dm-console-tabs"] + .motion-tab`;

    const openForm = async (plateName) => {
      await t.open(`/campaigns/${table.id}`);
      await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table's stage" });
      await openPanelTab(t, "dm");
      const tab = page.locator(`${root}[data-tour="dm-console-tabs"] button`).filter({ hasText: /^combat$/i }).locator("visible=true").first();
      await eventually(() => tab.count(), { timeoutMs: 30_000, label: "the console's combat tab" });
      await t.tap(tab);
      const plate = page.getByRole("button", { name: new RegExp(`^${plateName}\\b`) }).locator("visible=true").first();
      await eventually(() => plate.count(), { label: `the console's ${plateName}` });
      await t.tap(plate);
      await untilStill(page);
    };
    const bothThemes = async (name) => {
      await untilStill(page);
      const night = await axeViolations(page, formScope);
      check(!night.length, `axe on ${name}: ${night.map((entry) => `${entry.id}: ${entry.help} (${entry.nodes.join(", ")})`).join("; ").slice(0, 600)}`);
      await t.shot(`${name}-night`);
      const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await untilStill(page);
      const day = await axeViolations(page, formScope);
      check(!day.length, `axe on ${name} by day: ${day.map((entry) => `${entry.id}: ${entry.help} (${entry.nodes.join(", ")})`).join("; ").slice(0, 600)}`);
      await t.shot(`${name}-day`);
      await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
      await untilStill(page);
    };

    // ---- the table's line: a weapon put away to cast ----
    const fight = ids.fightRules[viewport];
    await t.open(`/campaigns/${fight.id}`);
    await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the fight rules table's stage" });
    // The fight's title card ("Battle", SceneTitle.tsx) plays over the page
    // as it loads.
    const titleCard = page.locator(".announce").locator("visible=true");
    await upTo(async () => (await titleCard.count()) > 0, 5_000);
    await eventually(async () => (await titleCard.count()) === 0, { timeoutMs: 30_000, label: "the fight's title card gone" });
    // A phone opens a fight on the board; the bar's Table cell brings the
    // chat back. At a desk the Chronicle beside the board carries the line.
    if (phone) {
      const tableTab = page.locator(`${root}nav.cine-bottombar`).getByRole("button", { name: "Table", exact: true }).locator("visible=true").first();
      await eventually(() => tableTab.count(), { timeoutMs: 30_000, label: "the bar's Table cell" });
      await t.tap(tableTab);
      await untilStill(page);
    }
    const stowed = page.getByText(fight.line, { exact: true }).locator("visible=true");
    await eventually(() => stowed.count(), { timeoutMs: 30_000, label: `"${fight.line}" in the chat` });
    check((await stowed.count()) === 1, `one line for the one casting (${await stowed.count()})`);
    await stowed.first().scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("stow-line-night");
    const themeBefore = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
    await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
    await untilStill(page);
    await t.shot("stow-line-day");
    await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), themeBefore);

    const ready = () => page.getByRole("group", { name: "Ready before it began" }).locator("visible=true");
    const again = () => page.getByRole("switch", { name: "Cast it again", exact: true }).locator("visible=true");

    // ---- Start a fight: Ready before it began ----
    await openForm("Start a fight");
    await eventually(() => ready().count(), { label: "Ready before it began, a named group" });
    const hero = ready().first().getByRole("button", { name: new RegExp(table.heroName) });
    await eventually(() => hero.count(), { label: `${table.heroName} offered` });
    check((await hero.getAttribute("aria-pressed")) === "false", "nobody is picked by default: nobody was ready");
    // Its laid-out height: a chip pressed a moment ago is still easing back.
    const chipHeight = await hero.evaluate((node) => node.offsetHeight);
    check(chipHeight >= (phone ? 40 : 36), `a chip a finger can press (${chipHeight}px)`);
    await t.tap(hero);
    check((await hero.getAttribute("aria-pressed")) === "true", `${table.heroName} picked`);
    await hero.focus();
    await ready().first().evaluate((node) => node.scrollIntoView({ block: "center" }));
    await bothThemes("ready-before");

    // ---- Cast a buff: Cast it again ----
    await openForm("Cast a buff");
    await eventually(() => again().count(), { label: "Cast it again, labelled" });
    check((await again().first().getAttribute("aria-checked")) === "false", "Cast it again starts off");
    if (phone) {
      // The kit's switch is drawn 24px high; on a phone its ::before widens
      // the target a finger presses (globals.css .kit-switch::before).
      const reach = await again().first().evaluate((element) => Math.max(element.getBoundingClientRect().height, parseFloat(getComputedStyle(element, "::before").height) || 0));
      check(reach >= 39.5, `Cast it again is a target a finger can reach (${reach}px)`);
    }
    await again().first().evaluate((node) => node.scrollIntoView({ block: "center" }));
    await bothThemes("cast-again");

    if (t.app) return;

    // ---- a host from before these fields ----
    await page.route("**/api/capabilities**", async (route) => {
      const response = await route.fetch();
      const json = await response.json().catch(() => ({}));
      delete json.features;
      await route.fulfill({ response, json });
    });
    await openForm("Start a fight");
    await eventually(() => page.getByLabel("Enemies", { exact: true }).locator("visible=true").count(), { label: "an older host's Start a fight" });
    check((await ready().count()) === 0, "an older host is offered Ready before it began");
    await openForm("Cast a buff");
    await eventually(() => page.getByLabel("Spell", { exact: true }).locator("visible=true").count(), { label: "an older host's Cast a buff" });
    check((await again().count()) === 0, "an older host is offered Cast it again");
  },
};
