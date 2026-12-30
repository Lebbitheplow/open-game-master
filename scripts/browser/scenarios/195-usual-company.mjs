// A faction's usual company in the browser (issue 1500, part 2), on desktop
// and phone, on the website and in the app's screens: a faction's page lists
// whom it brings, each creature with the job its stat block gives it until
// the author says otherwise; a new fight's form offers "Fill from faction",
// which writes the roster and names the leader and saves nothing; and a
// table where no faction lists a company is shown no such button. The page
// also keeps how they fight, and a fight filled from them says it is theirs
// until the author says otherwise (issue 1500, "which faction is in a fight").
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

export default {
  name: "usual-company",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api } = t;
    await api.post(`${base}/api/profile/tours`, { data: { finished: ["world", "bestiary", "encounters"].flatMap((tool) => [1, 2].map((version) => ({ id: `workshop-${tool}`, version, how: "ended" }))) } });
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Company ${Date.now().toString(36)}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const id = (await made.json()).workshop.id;
    const shop = `${base}/api/campaigns/${id}`;
    const read = async (url) => (await api.get(url)).json();
    const part = (testid) => page.locator(`${root}[data-testid="${testid}"], [role="dialog"] [data-testid="${testid}"]`).locator("visible=true").last();
    const button = (name, options = {}) => page.getByRole("button", { name, ...options }).locator("visible=true").last();
    const clean = async (locator, name) => {
      await locator.evaluate((node, scope) => node.setAttribute("data-axe-scope", scope), name);
      for (const theme of ["light", "dark"]) {
        await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
        await untilStill(page);
        const found = await axeViolations(page, `[data-axe-scope="${name}"]`);
        check(found.length === 0, `axe on ${name} by ${theme === "dark" ? "night" : "day"}: ${found.map((entry) => `${entry.id} (${entry.impact})`).join(", ")}`);
        await t.shot(`${name}-${theme === "dark" ? "night" : "day"}`);
      }
      if (t.viewport !== "phone") return;
      const small = await locator.evaluate((node) => [...node.querySelectorAll("button")].filter((entry) => ((box) => box.height > 0 && box.height < 39.5)(entry.getBoundingClientRect())).map((entry) => entry.textContent || entry.getAttribute("aria-label")));
      check(small.length === 0, `every button of ${name} is finger-sized (${small.join(", ")})`);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(over <= 1, `the page does not scroll sideways at ${name} (${over}px)`);
    };
    const cleanup = [];
    // The homebrew shelf is the user's, shared by every run: names of this
    // run's own, so a roster's name finds this run's creature alone.
    const run = Date.now().toString(36);
    const bestiary = `${shop}/dm/bestiary`;
    const creature = async (name, cr) => {
      const monster = (await (await api.post(bestiary, { data: { from: "cr", name: `${name} ${run}`, cr } })).json()).monster;
      cleanup.push(`${bestiary}/${monster.id}?purge=1`);
      return monster;
    };
    try {
      const spear = await creature("Reed Spear", 0.25);
      const warden = await creature("Ford Warden", 1);
      const entities = `${shop}/world/entities`;

      // ---- no company anywhere: no button to fill from one ----
      await t.open(`/workshop/${id}?system=encounters`);
      await eventually(() => button(/New encounter/).isVisible(), { timeoutMs: 30_000, label: "New encounter" });
      await t.tap(button(/New encounter/));
      const roster = page.getByRole("textbox", { name: "Roster" }).locator("visible=true").last();
      await eventually(() => roster.isVisible(), { timeoutMs: 20_000, label: "the fight's form" });
      check((await page.locator('[data-testid="fill-from-faction"]').count()) === 0, "a table with no usual company is offered no fill");

      // ---- a faction's page: whom it brings ----
      const clan = (await (await api.post(entities, { data: { typeId: "t_faction", name: "The Reed Clan", tagline: "They hold the river crossings." } })).json()).entity;
      await t.open(`/workshop/${id}?system=world&entry=${encodeURIComponent(clan.ref)}`);
      const section = part("world-company");
      await eventually(() => section.isVisible(), { timeoutMs: 30_000, label: "the usual company on the faction's page" });
      await untilStill(page);
      await clean(section, "company-empty");
      const add = async (monster) => {
        await t.tap(section.getByRole("button", { name: "Add a creature" }));
        const mine = section.getByRole("combobox", { name: "Your creatures" }).or(section.getByRole("button", { name: "Your creatures" })).first();
        await eventually(() => mine.isVisible(), { timeoutMs: 15_000, label: "the author's own creatures" });
        await t.tap(mine);
        await t.tap(page.getByRole("option", { name: monster.draft.name }).or(page.getByRole("menuitemradio", { name: monster.draft.name })).or(page.getByRole("menuitem", { name: monster.draft.name })).locator("visible=true").first());
        await eventually(async () => (await section.innerText()).includes(monster.draft.name), { timeoutMs: 15_000, label: `${monster.draft.name} in the company` });
      };
      await add(spear);
      await add(warden);
      const stored = async () => (await read(`${shop}/world`)).entities.find((entry) => entry.ref === clan.ref);
      const rows = await eventually(async () => ((await stored()).entry.company?.length === 2 ? (await stored()).entry.company : null), { label: "both rows kept" });
      check(rows.every((row) => row.size === "few" && !row.job), `a new row is a few of it, its job left to the stat block (${JSON.stringify(rows)})`);

      // The warden leads, and there is one of it.
      const row = section.locator('[data-testid="world-company-row"]', { hasText: warden.draft.name });
      const pick = async (label, choice) => {
        await t.tap(row.getByRole("combobox", { name: label }).or(row.getByRole("button", { name: label })).first());
        await t.tap(page.getByRole("option", { name: choice, exact: true }).or(page.getByRole("menuitemradio", { name: choice, exact: true })).or(page.getByRole("menuitem", { name: choice, exact: true })).locator("visible=true").first());
      };
      await pick(new RegExp(`^Job of ${warden.draft.name}`), "Leader");
      await eventually(async () => (await stored()).entry.company?.[1]?.job === "leader", { label: "the leader kept" });
      await pick(new RegExp(`^How many of ${warden.draft.name}`), "One");
      await eventually(async () => (await stored()).entry.company?.[1]?.size === "one", { label: "one of it kept" });
      // How they fight: typed under the list, kept when the field is left.
      const how = section.getByRole("textbox", { name: "How they fight" });
      await how.fill("Hold the ford and let the slingers work.");
      await how.blur();
      await eventually(async () => (await stored()).entry.tactics === "Hold the ford and let the slingers work.", { label: "how they fight kept" });
      // Leader and nerve, as this people's default: one answer picked, kept at once.
      const fallsLabel = "When the leader falls";
      await t.tap(section.getByRole("combobox", { name: fallsLabel }).or(section.getByRole("button", { name: fallsLabel })).first());
      // The save is held for a moment: until it lands the other two answers
      // are shut, so a second pick cannot be written over the first.
      const saves = /\/world\/entities\//;
      let letGo = () => {};
      const held = new Promise((resolve) => { letGo = resolve; });
      await page.route(saves, async (route) => {
        if (route.request().method() !== "GET") await held;
        // A page that closed meanwhile has nothing left to send: an error
        // thrown here is nobody's to catch, and ends the whole run.
        await route.continue().catch(() => {});
      });
      await t.tap(page.getByRole("option", { name: /^They fight on/ }).or(page.getByRole("menuitemradio", { name: /^They fight on/ })).or(page.getByRole("menuitem", { name: /^They fight on/ })).locator("visible=true").first());
      const standsPicker = section.getByRole("combobox", { name: "Where does the leader stand?" }).or(section.getByRole("button", { name: "Where does the leader stand?" })).first();
      try {
        await eventually(() => standsPicker.isDisabled(), { label: "the other answers wait while one is saved" });
      } finally {
        letGo();
      }
      await eventually(async () => (await stored()).entry.leadWays?.falls === "hold", { label: "what they do when the leader falls kept" });
      // Only once the save has landed: a route taken away while its request is
      // still held is sent on by the browser, and then a second time here.
      await page.unroute(saves);
      check(Object.keys((await stored()).entry.leadWays).length === 1, "the answers left as usual store nothing");
      await untilStill(page);
      await clean(section, "company-filled");

      // ---- a new fight, filled from it ----
      await t.open(`/workshop/${id}?system=encounters`);
      await eventually(() => button(/New encounter/).isVisible(), { timeoutMs: 30_000, label: "New encounter" });
      await t.tap(button(/New encounter/));
      const fill = part("fill-from-faction");
      await eventually(() => fill.isVisible(), { timeoutMs: 30_000, label: "Fill from faction" });
      await t.tap(fill.getByRole("button", { name: "Fill from faction" }));
      await eventually(() => fill.getByRole("button", { name: "Fill the roster" }).isVisible(), { label: "whose company to fill from" });
      await untilStill(page);
      await clean(fill, "fill-open");
      await t.tap(fill.getByRole("button", { name: "Fill the roster" }));
      const note = part("fill-from-faction-note");
      await eventually(() => note.isVisible(), { timeoutMs: 15_000, label: "what it was filled from" });
      check(/Filled from The Reed Clan/.test(await note.innerText()), `the form says whose company it is (${await note.innerText()})`);
      const written = await page.getByRole("textbox", { name: "Roster" }).locator("visible=true").last().inputValue();
      check(written.includes(spear.draft.name), `the roster names the company's creatures (${JSON.stringify(written)})`);
      check((await read(`${shop}/dm/encounter-templates`)).templates.length === 0, "nothing is prepared until it is asked for");
      // The fight is theirs now, and says so with the way to take it back.
      const whose = part("fight-source");
      await eventually(() => whose.isVisible(), { timeoutMs: 15_000, label: "whose fight it is" });
      check(/This is The Reed Clan's fight/.test(await whose.innerText()), `the form says whose fight it is (${await whose.innerText()})`);
      await untilStill(page);
      await clean(fill, "fill-done");
      await t.tap(whose.getByRole("button", { name: "Not theirs" }));
      await eventually(async () => (await page.locator('[data-testid="fight-source"]').count()) === 0, { label: "the fight is nobody's again" });
      check((await page.getByRole("textbox", { name: "Roster" }).locator("visible=true").last().inputValue()) === written, "taking the name back leaves the roster as it was");
    } finally {
      for (const url of cleanup) await api.delete(url).catch(() => {});
      await api.delete(`${base}/api/workshops/${id}`).catch(() => {});
    }
  },
};
