// Workshop option pools (research report "Option pools give classes their
// maneuvers, invocations and disciplines"), from the Workshop to the
// builder, on desktop and phone, on the website and in the app's screens:
//
//   - made in Homebrew: an Option pools shelf, a pool's noun and three
//     options added by name, one locked behind level 5 with the kit's
//     stepper, an option moved up by its grip's arrow key (desktop) and
//     sliding there, by day and night, clean under axe; kept;
//   - a workshop class teaches it: picked from "Teach an option pool", its
//     level table showing what a character knows at each level, the count
//     popping as a level's picks are raised; kept with its grant;
//   - a species picks a flying speed as its walking speed;
//   - in the character builder, a level 1 character of the class is asked
//     for the pool's picks, the level 5 option shown locked with its reason,
//     and Feint is taken.
import { axeViolations, check, eventually, untilStill, upTo } from "../lib.mjs";

async function themed(t, scope, name) {
  const { page } = t;
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
    await untilStill(page);
    const serious = (await axeViolations(page, scope)).filter((violation) => violation.impact === "serious" || violation.impact === "critical");
    check(!serious.length, `axe finds nothing serious on the ${name} by ${theme === "dark" ? "night" : "day"} (${serious.map((violation) => violation.id).join(", ")})`);
    await t.shot(`${name}-${theme === "dark" ? "night" : "day"}`);
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
}

export default {
  name: "workshop-option-pools",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api } = t;
    const stamp = `${t.viewport[0]}${t.app ? "a" : "w"}${Date.now().toString(36).slice(-4)}`;
    const poolName = `Alley Tricks ${stamp}`;
    const className = `Alleycat ${stamp}`;
    const speciesName = `Reedfolk ${stamp}`;
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Pools ${stamp}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const workshopId = (await made.json()).workshop.id;
    const kept = [];
    const shelfEntry = async (kind, name) =>
      eventually(
        async () => {
          const body = await (await api.get(`${base}/api/homebrew?kind=${kind}`)).json().catch(() => ({ entries: [] }));
          return (body.entries ?? []).find((entry) => entry.name === name) ?? null;
        },
        { timeoutMs: 15_000, label: `the ${kind} on the shelf` },
      );
    const openNew = async (tab, ready) => {
      await t.open(`/workshop/${workshopId}?system=homebrew`);
      const kinds = page.locator(`${root}[data-tour="homebrew-kinds"]`).locator("visible=true").first();
      await eventually(() => kinds.isVisible(), { timeoutMs: 30_000, label: "the kinds of homebrew" });
      await t.tap(kinds.getByRole("radio", { name: tab }));
      const fresh = page.locator(`${root}[data-tour="homebrew-new"]`).locator("visible=true").first();
      await eventually(() => fresh.isVisible(), { timeoutMs: 10_000, label: "New" });
      await t.tap(fresh);
      const editor = page.getByRole("dialog").last();
      await eventually(() => ready(editor).isVisible(), { timeoutMs: 20_000, label: `the ${tab} form` });
      return editor;
    };
    const closeDialogs = async () => {
      for (let attempt = 0; attempt < 3 && (await page.getByRole("dialog").count()); attempt += 1) {
        await page.keyboard.press("Escape");
        await upTo(async () => (await page.getByRole("dialog").count()) === 0, 300);
      }
    };
    try {
      // ---- the pool ----
      const editor = await openNew(/^Option pools/, (scope) => scope.getByLabel("What one option is called"));
      await editor.getByLabel("Name", { exact: true }).fill(poolName);
      await editor.getByLabel("What one option is called").fill("Trick");
      const pool = editor.locator("[data-option-pool]");
      const newName = pool.getByLabel("New option's name");
      const add = pool.getByRole("button", { name: /^Add option$/ });
      for (const name of ["Feint", "Iron Skin", "Gut Punch"]) {
        await newName.fill(name);
        await eventually(() => add.isEnabled(), { timeoutMs: 10_000, label: `Add option, for ${name}` });
        await t.tap(add);
        await eventually(() => pool.locator(`[data-pool-option="${name.toLowerCase().replace(/ /g, "-")}"]`).count(), { timeoutMs: 10_000, label: `the option ${name}` });
      }
      check(/"Trick: Feint"/.test(await pool.innerText()), "the noun's hint shows how a pick reads on a sheet");
      // Gut Punch, the row just added, is open: it needs level 5.
      const punch = pool.locator('[data-pool-option="gut-punch"]');
      const level = punch.getByLabel("Class level it needs", { exact: true });
      await eventually(() => level.isVisible(), { timeoutMs: 10_000, label: "Gut Punch's level prerequisite" });
      await level.fill("5");
      await level.press("Tab");
      await eventually(async () => /needs level 5/.test(await punch.innerText()), { timeoutMs: 10_000, label: "the row says it needs level 5" });
      if (!t.touch) {
        // The grip moves Gut Punch up a place with the keyboard, and it slides.
        const grip = punch.locator("[data-option-grip]");
        await grip.focus();
        await page.keyboard.press("ArrowUp");
        await eventually(
          async () => (await pool.locator("[data-pool-option]").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-pool-option")))).join() === "feint,gut-punch,iron-skin",
          { timeoutMs: 5_000, label: "Gut Punch moved above Iron Skin" },
        );
        const sliding = await pool.locator("[data-pool-option]").evaluateAll((rows) => rows.some((row) => row.getAnimations().length > 0));
        check(sliding, "the moved rows slide to their places");
        check(await page.evaluate(() => document.activeElement?.hasAttribute("data-option-grip") ?? false), "the grip keeps the keyboard's focus");
      }
      await untilStill(page);
      await themed(t, "[data-option-pool]", "pool-editor");
      await t.tap(editor.locator('[data-tour="homebrew-save"]'));
      const keptPool = await shelfEntry("option_pool", poolName);
      kept.push(keptPool.id);
      check(keptPool.data.noun === "Trick", "the noun was kept");
      check(keptPool.data.options.some((option) => option.name === "Gut Punch" && option.req?.level === 5), `Gut Punch keeps its level (${JSON.stringify(keptPool.data.options)})`);
      await closeDialogs();

      // ---- a class teaches it ----
      const classEditor = await openNew(/^Classes/, (scope) => scope.getByRole("button", { name: /Add a feature/ }));
      await classEditor.getByLabel("Name", { exact: true }).fill(className);
      const grants = classEditor.locator("[data-pool-grants]");
      await grants.scrollIntoViewIfNeeded();
      const teach = grants.getByLabel("Teach an option pool");
      await eventually(() => teach.isVisible(), { timeoutMs: 10_000, label: "Teach an option pool" });
      await teach.selectOption({ label: poolName });
      const table = grants.locator("[data-pool-level-table]");
      await eventually(() => table.isVisible(), { timeoutMs: 10_000, label: "the level table" });
      const firstKnown = table.locator("li").first().locator("[data-pool-known]");
      check((await firstKnown.textContent()) === "1", "a new grant teaches one pick at level 1");
      await t.tap(grants.getByRole("button", { name: "Raise New picks at level 1" }));
      await eventually(async () => (await firstKnown.getAttribute("data-pool-known")) === "2", { timeoutMs: 5_000, label: "two picks known at level 1" });
      check(await firstKnown.evaluate((node) => node.getAnimations().length > 0), "the count pops as it changes");
      check((await table.locator("li").nth(19).locator("[data-pool-known]").textContent()) === "2", "level 20 knows what level 1 learned");
      await untilStill(page);
      await themed(t, "[data-pool-grants]", "class-pool-table");
      await t.tap(classEditor.locator('[data-tour="homebrew-save"]'));
      const keptClass = await shelfEntry("class", className);
      kept.push(keptClass.id);
      check(keptClass.data.pools?.[0]?.pool === keptPool.id && keptClass.data.pools[0].gains["1"] === 2, `the class keeps its grant (${JSON.stringify(keptClass.data.pools)})`);
      await closeDialogs();

      // ---- a species' speeds ----
      const species = await openNew(/^Species/, (scope) => scope.locator("[data-species-speeds]"));
      await species.getByLabel("Name", { exact: true }).fill(speciesName);
      const speeds = species.locator("[data-species-speeds]");
      await speeds.scrollIntoViewIfNeeded();
      await t.tap(speeds.getByRole("button", { name: "Flying speed", exact: true }));
      const walking = page.getByRole("menuitemradio", { name: /^Its walking speed/ }).locator("visible=true").first();
      await eventually(() => walking.count(), { timeoutMs: 10_000, label: "the walking speed row" });
      await t.tap(walking);
      await eventually(async () => /walks, and flies at its walking speed/.test(await species.locator("[data-species-moves]").innerText()), { timeoutMs: 10_000, label: "the species says it flies" });
      await untilStill(page);
      await themed(t, "[data-species-speeds]", "species-speeds");
      await t.tap(species.locator('[data-tour="homebrew-save"]'));
      const keptSpecies = await shelfEntry("race", speciesName);
      kept.push(keptSpecies.id);
      check(keptSpecies.data.speed?.fly === "walk", `the species keeps its flying speed (${JSON.stringify(keptSpecies.data.speed)})`);
      await closeDialogs();

      // ---- picked in the builder ----
      await t.open("/characters/new");
      const startFresh = page.locator(`${root}button`).filter({ hasText: /^Start fresh$/ }).locator("visible=true");
      if (await startFresh.count()) await t.tap(startFresh.first());
      await page.locator(`${root}section[data-active] [data-builder-target="class"]`).locator("visible=true").first().waitFor({ state: "visible", timeout: 30_000 });
      const search = page.locator(`${root}section[data-active]`).getByPlaceholder(/^Search \d+ classes/).locator("visible=true").first();
      await eventually(() => search.count(), { timeoutMs: 20_000, label: "the class search" });
      await search.fill(className);
      const card = page.locator(`${root}section[data-active] .creator-card`).filter({ hasText: className }).locator("visible=true").first();
      await eventually(() => card.count(), { timeoutMs: 20_000, label: "the workshop class card" });
      await t.tap(card);
      const punchCard = page.locator(`${root}section[data-active] button`).filter({ hasText: /^Gut Punch/ }).locator("visible=true").first();
      await eventually(() => punchCard.count(), { timeoutMs: 15_000, label: "the pool's options offered" });
      check(await punchCard.isDisabled(), "Gut Punch is locked at level 1");
      check(/Not yet: Gut Punch needs level 5/.test((await punchCard.textContent()) ?? ""), "the locked option says why");
      const feint = page.locator(`${root}section[data-active] button`).filter({ hasText: /^Feint/ }).locator("visible=true").first();
      await t.tap(feint);
      await eventually(async () => (await feint.getAttribute("aria-pressed")) === "true", { label: "Feint chosen" });
      await feint.scrollIntoViewIfNeeded();
      await untilStill(page);
      await t.shot("builder-pool-picks");
    } finally {
      for (const id of kept) await api.delete(`${base}/api/homebrew/${id}?purge=1`).catch(() => {});
      await api.delete(`${base}/api/workshops/${workshopId}`).catch(() => {});
    }
  },
};
