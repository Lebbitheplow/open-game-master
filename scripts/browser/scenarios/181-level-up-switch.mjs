// Issue 1586: the Level Up add-on's switch in the campaign's Rules, beside
// flanking and encumbrance. A hero carries fatigue and strife; switching off
// asks first and names them, Cancel changes nothing, saying yes takes the
// chips off the Party panel and the levels out of play, and switching on
// brings them back as they were. Reachable by a finger on a phone, named for
// a screen reader, legible in the night and day themes. The seed's Clock
// Table, one per viewport, put back as it was for the scenarios after this.
//
// It says the same with a content pack and without one, which is how the
// browser jobs run. With Level Up's books installed the switch stands there
// from the start and is thrown by hand; without them a table that never had
// the add-on is shown none, and one that had it (a world built on Level Up)
// can still switch it back on.
import { axeViolations, check, eventually, openPanelTab, untilStill } from "../lib.mjs";

export default {
  name: "level-up-switch",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const table = ids.clockTables[viewport];
    const campaign = `${base}/api/campaigns/${table.id}`;
    const set = async (levelUp) => {
      const response = await api.patch(`${campaign}/settings`, { data: { levelUp } });
      check(response.ok(), `the setting answered ${response.status()}: ${await response.text()}`);
    };
    const invoke = async (name, args) => {
      const response = await api.post(`${campaign}/dm/invoke`, { data: { name, args } });
      const answer = await response.json().catch(() => ({}));
      check(response.ok() && answer.ok !== false, `${name} answered ${response.status()}: ${JSON.stringify(answer)}`);
    };
    const visible = (locator) => locator.locator("visible=true").first();
    const addOn = () => visible(page.locator(`${root}[data-testid="level-up-switch"]`));
    const toggle = () => visible(page.getByRole("switch", { name: "Level Up add-on" }));
    const chip = (text) => page.locator(root ? `${root} *` : "body *").getByText(text, { exact: false }).locator("visible=true");
    const checked = async () => (await toggle().getAttribute("aria-checked")) === "true";
    const openRules = async () => {
      await openPanelTab(t, "settings");
      await eventually(() => addOn().count(), { timeoutMs: 30_000, label: "the add-on's switch" });
      await addOn().scrollIntoViewIfNeeded();
      await untilStill(page);
    };

    // Whether this server's pack holds a Level Up book, read from the library
    // and not from the answer the panel goes by.
    const library = await api.get(`${base}/api/content/monsters?q=shadow%20dragon%20wyrmling&all=1`);
    const books = library.ok() && /-a5e"/.test(await library.text());

    try {
      await t.open(`/campaigns/${table.id}`);
      await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table's stage" });
      if (books) {
        await openRules();
        check(!(await checked()), "a table that never chose it starts with the add-on on");
        await t.tap(toggle());
        await eventually(checked, { label: "the switch on, by hand" });
      } else {
        await openPanelTab(t, "settings");
        await eventually(() => visible(page.getByRole("switch", { name: "Flanking" })).count(), { timeoutMs: 30_000, label: "the variant rules" });
        await untilStill(page);
        check((await addOn().count()) === 0, "a server with none of Level Up's books shows its switch");
        await set(true);
      }
      for (const condition of ["fatigue", "fatigue", "strife"]) {
        await invoke("set_condition", { characterId: table.hero, condition, reason: "a long march" });
      }
      await t.open(`/campaigns/${table.id}`);
      await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table's stage" });
      await openPanelTab(t, "party");
      await eventually(() => chip("fatigue 2").count(), { label: "the fatigue chip on the Party panel" });
      await chip("fatigue 2").first().scrollIntoViewIfNeeded();
      await untilStill(page);
      await t.shot("chips-night");

      await openRules();
      check(await checked(), "the switch reads off while the add-on is on");
      if (viewport === "phone") {
        const row = await toggle().evaluate((node) => node.parentElement.getBoundingClientRect().height);
        check(row >= 39.5, `the switch's row is one a finger can reach (${row}px)`);
      }
      const night = await axeViolations(page, '[data-testid="level-up-switch"]');
      check(night.length === 0, `night: ${JSON.stringify(night)}`);
      await t.shot("switch-night");
      const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await untilStill(page);
      const day = await axeViolations(page, '[data-testid="level-up-switch"]');
      check(day.length === 0, `day: ${JSON.stringify(day)}`);
      await t.shot("switch-day");
      await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);

      // Cancel changes nothing.
      const ask = () => visible(page.getByRole("dialog").filter({ hasText: "Switch the Level Up add-on off?" }));
      await t.tap(toggle());
      await eventually(() => ask().count(), { label: "the question" });
      check(/Corra Venn: fatigue 2, strife 1/.test(await ask().innerText()), `the question does not name what stops: ${await ask().innerText()}`);
      await untilStill(page);
      await t.shot("ask-night");
      await t.tap(ask().getByRole("button", { name: "Cancel", exact: true }));
      await eventually(async () => (await ask().count()) === 0, { label: "the question closed" });
      check(await checked(), "Cancel switched it off");

      // Yes takes the chips away.
      await t.tap(toggle());
      await eventually(() => ask().count(), { label: "the question again" });
      await t.tap(ask().getByRole("button", { name: "Switch it off", exact: true }));
      await eventually(async () => !(await checked()), { label: "the switch off" });
      await openPanelTab(t, "party");
      await eventually(async () => (await chip("fatigue 2").count()) === 0, { label: "the chips gone" });

      // And on again, as they were.
      await openRules();
      await t.shot("switch-off-night");
      await toggle().focus();
      await page.keyboard.press("Space");
      await eventually(checked, { label: "the switch on, from the keyboard" });
      await openPanelTab(t, "party");
      await eventually(() => chip("fatigue 2").count(), { label: "the fatigue back as it was" });
      check((await chip("strife 1").count()) > 0, "the strife did not come back");
    } finally {
      await set(true);
      for (const condition of ["fatigue", "fatigue", "strife"]) {
        await api.post(`${campaign}/dm/invoke`, { data: { name: "clear_condition", args: { characterId: table.hero, condition, reason: "the scenario is over" } } });
      }
      await set(false);
    }
  },
};
