// A faction's reach and the starter types (the factions design, step 4), on
// desktop and phone: a new type can start from one of seven starters, which
// fills its form and leaves every part editable; an entry made of it starts
// with the type's reach; the Factions shelf puts the widest reach first,
// says each group's reach on its card, shows one reach at a time, and the
// editor sets it beside power. A shelf where nobody has a reach is shown
// none of it.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

export default {
  name: "faction-reach",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, root, api } = t;
    await api.post(`${base}/api/profile/tours`, { data: { finished: ["world", "factions"].flatMap((tool) => [1, 2].map((version) => ({ id: `workshop-${tool}`, version, how: "ended" }))) } });
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Reach ${Date.now().toString(36)}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const id = (await made.json()).workshop.id;
    const shop = `${base}/api/campaigns/${id}`;
    const read = async (url) => (await api.get(url)).json();
    const part = (testid) => page.locator(`${root}[data-testid="${testid}"], [role="dialog"] [data-testid="${testid}"]`).locator("visible=true").last();
    // `own`: every button inside is this step's, so each is held to a finger's size.
    const clean = async (locator, name, own = true) => {
      await locator.evaluate((node, scope) => node.setAttribute("data-axe-scope", scope), name);
      await locator.evaluate((node) => node.scrollIntoView({ block: "center" }));
      for (const theme of ["light", "dark"]) {
        await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
        await untilStill(page);
        const found = await axeViolations(page, `[data-axe-scope="${name}"]`);
        check(found.length === 0, `axe on ${name} by ${theme === "dark" ? "night" : "day"}: ${found.map((entry) => `${entry.id} (${entry.impact})`).join(", ")}`);
        await t.shot(`${name}-${theme === "dark" ? "night" : "day"}`);
      }
      if (t.viewport !== "phone" || !own) return;
      const small = await locator.evaluate((node) => [...node.querySelectorAll("button")].filter((entry) => ((box) => box.height > 0 && box.height < 39.5)(entry.getBoundingClientRect())).map((entry) => entry.textContent || entry.getAttribute("aria-label")));
      check(small.length === 0, `every button of ${name} is finger-sized (${small.join(", ")})`);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(over <= 1, `the page does not scroll sideways at ${name} (${over}px)`);
    };
    const drawn = () =>
      page.locator(`${root}[data-tour="factions-list"]`).locator("visible=true").last().evaluate((list) =>
        [...list.querySelectorAll('[data-testid="faction-row"]')].map((row) => ({
          name: row.querySelector("p span")?.textContent ?? "",
          reach: row.querySelector('[data-testid="faction-reach-word"]')?.textContent ?? "",
        })),
      );
    const names = async () => (await drawn()).map((row) => row.name).join(" | ");
    const option = (name) => page.getByRole("option", { name, exact: true }).or(page.getByRole("menuitemradio", { name, exact: true })).or(page.getByRole("menuitem", { name, exact: true })).locator("visible=true").first();
    const picker = (within, name) => within.getByRole("combobox", { name }).or(within.getByRole("button", { name })).first();
    try {
      // ---- a shelf where nobody has a reach: none of it shows ----
      check((await api.post(`${shop}/factions`, { data: { name: "The Toll Guild", blurb: "They keep the river's tolls.", power: 3 } })).ok(), "a faction nobody sized");
      check((await api.post(`${shop}/factions`, { data: { name: "The Wharf Rats", blurb: "They run the docks.", power: 5 } })).ok(), "a second");
      await t.open(`/workshop/${id}?system=factions`);
      await eventually(async () => (await drawn()).length === 2, { timeoutMs: 30_000, label: "the two on the shelf" });
      check((await page.locator('[data-testid="factions-shelf-controls"]').count()) === 0, "a shelf with no reach and no tree is offered no layout and no filter");
      check((await drawn()).every((row) => !row.reach), "no card says a reach");

      // ---- a new type from a starter ----
      await t.open(`/workshop/${id}?system=world&view=types`);
      const fresh = page.getByRole("button", { name: "New type" }).locator("visible=true").last();
      await eventually(() => fresh.isVisible(), { timeoutMs: 30_000, label: "the types" });
      await t.tap(fresh);
      const starter = part("world-type-preset");
      await eventually(() => starter.isVisible(), { label: "the starter picker" });
      const title = page.getByRole("textbox", { name: "Type name" }).locator("visible=true").last();
      check((await title.inputValue()) === "", "a new type starts blank");
      check((await page.locator('[data-testid="world-type-reach"]').count()) === 0, "a type off the Factions shelf is asked no reach");
      await clean(starter, "type-starter");
      await t.tap(picker(starter, "Start from"));
      for (const name of ["A blank type", "Government", "Armed force", "Guild or company", "House or family", "Order (faith or creed)", "Outlaw band", "Alliance or league"]) {
        check(await option(name).isVisible(), `the picker offers ${name}`);
      }
      await untilStill(page);
      await t.shot("type-starters-open");
      await t.tap(option("House or family"));
      await eventually(async () => (await title.inputValue()) === "House or family", { label: "the form filled" });
      const fields = () => page.getByRole("textbox", { name: "Field name" }).locator("visible=true").evaluateAll((inputs) => inputs.map((input) => input.value).join(" | "));
      check((await fields()) === "Seat | Motto | Arms or sigil", `the starter's fields (${await fields()})`);
      const starts = part("world-type-reach");
      await eventually(() => starts.isVisible(), { label: "the reach its entries start with" });
      check(/A region/.test(await starts.innerText()), `the starter's reach (${await starts.innerText()})`);
      const form = starter.locator("xpath=ancestor::form").first();
      // The whole form for the picture and axe; its colour dots and shelf
      // buttons are older than this step and smaller than a finger.
      await clean(form, "type-from-starter", false);
      await clean(starts, "type-reach");
      // All of it is the author's: a new name, a different reach.
      await title.fill("Great House");
      await t.tap(picker(starts, "Its entries start with the reach"));
      await t.tap(option("A nation"));
      await t.tap(page.getByRole("button", { name: "Save type" }).locator("visible=true").last());
      const kept = async () => (await read(`${shop}/world`)).doc?.types?.find((type) => type.name === "Great House");
      await eventually(async () => Boolean(await kept()), { timeoutMs: 15_000, label: "the type kept" });
      const type = await kept();
      check(type.shelf === "faction" && type.reach === "nation" && type.fields.map((field) => `${field.id}:${field.name}`).join(" | ") === "f_seat:Seat | f_motto:Motto | f_arms:Arms or sigil", `the type as kept (${JSON.stringify(type)})`);

      // ---- an entry of it starts with its reach ----
      const vane = (await (await api.post(`${shop}/world/entities`, { data: { typeId: type.id, name: "House Vane", tagline: "Old money." } })).json()).entity;
      check(vane?.table?.reach === "nation", `the entry starts with the type's reach (${JSON.stringify(vane?.table)})`);
      const sized = async (name, reach) => {
        const row = (await read(`${shop}/factions`)).factions.find((faction) => faction.name === name);
        check((await api.patch(`${shop}/factions/${row.id}`, { data: { reach } })).ok(), `${name} sized`);
      };
      await sized("The Wharf Rats", "local");
      check((await api.post(`${shop}/factions`, { data: { name: "The Amber Empire", blurb: "It claims every shore.", power: 2, reach: "world" } })).ok(), "an empire");

      // ---- the shelf: the widest first, a word on each card, one reach at a time ----
      await t.open(`/workshop/${id}?system=factions`);
      const controls = part("factions-shelf-controls");
      const list = page.locator(`${root}[data-tour="factions-list"]`).locator("visible=true").last();
      await eventually(() => controls.isVisible(), { timeoutMs: 30_000, label: "the shelf's layout and filter" });
      await eventually(async () => (await drawn()).length === 4, { label: "the four on the shelf" });
      check((await names()) === "The Amber Empire | House Vane | The Wharf Rats | The Toll Guild", `the widest reach first, the unsized last (${await names()})`);
      check((await drawn()).map((row) => row.reach).join(" | ") === "Many nations | A nation | A street or village | ", `each card says its reach (${(await drawn()).map((row) => row.reach).join(" | ")})`);
      await untilStill(page);
      await clean(controls, "reach-controls");
      await clean(list, "reach-shelf");
      await t.tap(part("factions-view-az"));
      await eventually(async () => (await names()) === "House Vane | The Amber Empire | The Toll Guild | The Wharf Rats", { label: "A to Z" });
      await t.tap(part("factions-view-tree"));
      const filter = part("factions-reach-filter");
      await t.tap(picker(filter, "Show one reach"));
      check((await option("A city").count()) === 0 && (await option("A region").count()) === 0, "the filter offers only the reaches in use");
      await t.tap(option("A nation"));
      await eventually(async () => (await names()) === "House Vane", { label: "one reach alone" });
      await untilStill(page);
      await t.shot("reach-one");
      await t.tap(picker(filter, "Show one reach"));
      await t.tap(option("Every reach"));
      await eventually(async () => (await drawn()).length === 4, { label: "every reach again" });

      // ---- the editor: reach beside power ----
      const guild = list.locator('[data-testid="faction-row"]').filter({ hasText: "The Toll Guild" }).first();
      await t.tap(guild.getByRole("button", { name: "Edit" }));
      const reach = part("faction-reach");
      await eventually(() => reach.isVisible(), { label: "the reach picker" });
      check(/Not said/.test(await reach.innerText()), "a group nobody sized reads Not said");
      await clean(reach, "reach-picker");
      await t.tap(picker(reach, "Reach"));
      await untilStill(page);
      await t.shot("reach-picker-open");
      await t.tap(option("A city"));
      await t.tap(page.getByRole("button", { name: "Save", exact: true }).locator("visible=true").last());
      await eventually(async () => (await read(`${shop}/factions`)).factions.find((faction) => faction.name === "The Toll Guild")?.reach === "city", { timeoutMs: 15_000, label: "the reach kept" });
      await eventually(async () => (await names()) === "The Amber Empire | House Vane | The Toll Guild | The Wharf Rats", { timeoutMs: 15_000, label: "the guild moved up the shelf" });

      // ---- the entry's own page says it ----
      await t.open(`/workshop/${id}?system=world&entry=${encodeURIComponent(vane.ref)}`);
      await eventually(() => page.getByText(/Reach\s*A nation/).locator("visible=true").count(), { timeoutMs: 30_000, label: "the reach on the entry's page" });
    } finally {
      await api.delete(`${base}/api/workshops/${id}`).catch(() => {});
    }
  },
};
