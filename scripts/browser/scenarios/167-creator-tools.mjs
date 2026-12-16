// The workshop's creator tools, on desktop and phone, on the website and in
// the app's screens: Adjust on an item fills its rules, rarity and name and
// touches nothing until Apply; an earlier version opens in the editor; two
// variants of one creature sit together; a fight, a person, a table and a
// shop start from a ready-made one, which fills the form, saves nothing and
// can be undone; and a prepared fight is fitted to another party as a copy.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

export default {
  name: "creator-tools",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, api, base } = t;
    const tools = ["bestiary", "homebrew", "encounters", "cast", "tables", "lore", "world"];
    await api.post(`${base}/api/profile/tours`, { data: { finished: tools.map((tool) => ({ id: `workshop-${tool}`, version: 2, how: "ended" })) } });
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Tools ${Date.now().toString(36)}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const id = (await made.json()).workshop.id;
    const shop = `${base}/api/campaigns/${id}`;
    const read = async (url) => (await api.get(url)).json();
    const part = (testid) => page.locator(`${root}[data-testid="${testid}"], [role="dialog"] [data-testid="${testid}"]`).locator("visible=true").last();
    const button = (name, options = {}) => page.getByRole("button", { name, ...options }).locator("visible=true").last();
    const item = (name) => page.getByRole("menuitem", { name }).locator("visible=true").first();
    const clean = async (locator, name) => {
      await locator.evaluate((node, scope) => node.setAttribute("data-axe-scope", scope), name);
      for (const theme of ["light", "dark"]) {
        await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
        await untilStill(page);
        const found = await axeViolations(page, `[data-axe-scope="${name}"]`);
        check(found.length === 0, `axe on ${name} by ${theme === "dark" ? "night" : "day"}: ${found.map((entry) => `${entry.id} (${entry.impact})`).join(", ")}`);
        if (theme === "light") await t.shot(`${name}-day`);
      }
      if (t.viewport !== "phone") return;
      const small = await locator.evaluate((node) => [...node.querySelectorAll("button")].filter((entry) => ((box) => box.height > 0 && box.height < 39.5)((entry.closest(".kit-stepper") ?? entry).getBoundingClientRect())).map((entry) => entry.textContent || entry.getAttribute("aria-label")));
      check(small.length === 0, `every button of ${name} is finger-sized (${small.join(", ")})`);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(over <= 1, `the page does not scroll sideways at ${name} (${over}px)`);
    };
    const starter = async (name, shot) => {
      const picker = part("starters");
      await eventually(() => picker.isVisible(), { timeoutMs: 30_000, label: `the ready-made ones for ${shot}` });
      await t.tap(picker.getByRole("button", { name: "Start from a ready-made one" }));
      const row = picker.locator("li button", { hasText: name }).first();
      await eventually(() => row.isVisible(), { timeoutMs: 15_000, label: `${name} in the list` });
      await untilStill(page);
      await t.shot(`starters-${shot}`);
      await clean(picker, `starters-${shot}`);
      await t.tap(row);
      await eventually(async () => (await picker.innerText()).includes(`Filled in from ${name}`), { label: `${name} in the form` });
      return picker;
    };
    const cleanup = [];
    try {
      // ---- an item, adjusted ----
      const weapon = { name: "Longsword Variant", category: "martial", kind: "melee", damage: "1d8", damageType: "slashing", versatile: "1d10", properties: [] };
      const sword = await api.post(`${base}/api/homebrew`, { data: { kind: "item", name: "Longsword Variant", data: { copiedFrom: { name: "Longsword", slug: "longsword", source: "bundled" }, itemKind: "weapon", desc: "Salt has pitted it.", cost: "15 gp", weapon } } });
      check(sword.ok(), `a sword on the shelf (${sword.status()})`);
      const swordId = (await sword.json()).entry.id;
      cleanup.push(`${base}/api/homebrew/${swordId}?purge=1`);
      const stored = async () => (await read(`${base}/api/homebrew`)).entries.find((entry) => entry.id === swordId);
      await t.open(`/workshop/${id}?system=homebrew`);
      const kinds = page.locator(`${root}[data-tour="homebrew-kinds"]`).locator("visible=true").first();
      await eventually(() => kinds.isVisible(), { timeoutMs: 30_000, label: "the kinds of homebrew" });
      await t.tap(kinds.getByRole("radio", { name: /^Items/ }));
      const row = page.locator(`${root}ul button`, { hasText: "Longsword Variant" }).locator("visible=true").first();
      await eventually(() => row.isVisible(), { timeoutMs: 15_000, label: "the sword in the list" });
      await t.tap(row);
      await eventually(() => part("adjust-open").isVisible(), { timeoutMs: 20_000, label: "Adjust on the sword" });
      await t.tap(part("adjust-open"));
      const panel = part("adjust-panel");
      await t.tap(panel.getByRole("radio", { name: "+1" }));
      await t.tap(panel.getByRole("button", { name: "Property" }));
      await t.tap(page.getByRole("menuitemradio", { name: /Extra damage/ }).or(page.getByRole("menuitem", { name: /Extra damage/ })).first());
      await eventually(async () => /Flaming Longsword/.test(await part("adjust-preview").innerText()), { label: "the name the picks suggest" });
      check(/very rare/i.test(await part("adjust-preview").innerText()), "and the rarity they make it");
      const name = page.getByRole("dialog").getByRole("textbox", { name: "Name", exact: true }).locator("visible=true").first();
      check((await name.inputValue()) === "Longsword Variant", "nothing in the form moved before Apply");
      await untilStill(page);
      await t.shot("item-adjust");
      await clean(panel, "item-adjust");
      await t.tap(part("adjust-apply"));
      await eventually(async () => (await name.inputValue()) === "Flaming Longsword", { label: "the picks in the form" });
      check(!(await stored()).data.weaponRiders, "nothing is saved until it is kept");
      await t.tap(button(/^(Save|Keep it)$/));
      await eventually(async () => (await stored()).data.weaponRiders?.extra?.[0]?.type === "fire", { label: "the flaming sword on the shelf" });

      // ---- and as it was before ----
      await t.open(`/workshop/${id}?system=homebrew`);
      const again = page.locator(`${root}ul button`, { hasText: "Flaming Longsword" }).locator("visible=true").first();
      await eventually(() => again.isVisible(), { timeoutMs: 20_000, label: "the flaming sword in the list" });
      await t.tap(again);
      const versions = part("earlier-versions");
      await eventually(() => versions.isVisible(), { timeoutMs: 20_000, label: "its earlier versions" });
      await t.tap(versions.getByRole("button", { name: "Earlier versions" }));
      const was = versions.getByRole("button", { name: /^Open Longsword Variant as it was on/ });
      await eventually(() => was.isVisible(), { label: "the sword before the fire" });
      await untilStill(page);
      await t.shot("earlier-versions");
      await clean(versions, "earlier-versions");
      await t.tap(was);
      await eventually(async () => (await name.inputValue()) === "Longsword Variant", { label: "the earlier version in the form" });
      check((await stored()).name === "Flaming Longsword", "opening one saves nothing");

      // ---- variants together ----
      const bestiary = `${shop}/dm/bestiary`;
      const toad = (await (await api.post(bestiary, { data: { from: "cr", name: "Pier Toad", cr: 1 } })).json()).monster;
      cleanup.push(`${bestiary}/${toad.id}?purge=1`);
      for (const variant of ["Pier Toad King", "Pier Toad Spawn"]) {
        const { preview } = await (await api.post(bestiary, { data: { from: "monster", preview: true, slug: toad.slug, name: variant } })).json();
        const draft = { name: variant, ...preview.draft.stats, extraDamagePerRound: preview.draft.extraDamagePerRound };
        const kept = (await (await api.post(bestiary, { data: { from: "draft", draft, desc: "", origin: preview.origin } })).json()).monster;
        cleanup.push(`${bestiary}/${kept.id}?purge=1`);
      }
      await t.open(`/workshop/${id}?system=bestiary`);
      const king = page.locator(`${root}li`, { hasText: "Pier Toad King" }).locator("visible=true").last();
      await eventually(() => king.isVisible(), { timeoutMs: 30_000, label: "the variants on the shelf" });
      check(/variant of Pier Toad/.test(await king.innerText()), "a variant says what it is one of");
      await king.scrollIntoViewIfNeeded();
      await untilStill(page);
      await t.shot("variants");

      // ---- a change said in words (a stand-in answers for the text model;
      // website only: the app keeps one page and its capabilities) ----
      if (!t.app) {
        await page.route("**/api/capabilities**", async (route) => {
          const answer = await (await route.fetch()).json();
          await route.fulfill({ json: { ...answer, story: { ...answer.story, configured: true } } });
        });
        await page.route("**/dm/describe-change", (route) =>
          route.fulfill({ json: { suggestions: [{ id: "name", kind: "name", to: "Drowned King" }, { id: "role", kind: "pick", part: "role", recipe: { role: "boss" } }, { id: "desc", kind: "desc", to: "Weed hangs from its crown." }] } }),
        );
        await t.open(`/workshop/${id}?system=bestiary`);
        const toOpen = page.locator(`${root}li button`, { hasText: "Pier Toad King" }).locator("visible=true").first();
        await eventually(() => toOpen.isVisible(), { timeoutMs: 30_000, label: "the king's row" });
        await t.tap(toOpen);
        await eventually(() => part("adjust-open").isVisible(), { timeoutMs: 20_000, label: "Adjust on the king" });
        await t.tap(part("adjust-open"));
        const words = part("describe-change");
        await eventually(() => words.isVisible(), { label: "the box to say it in" });
        await words.getByRole("textbox").fill("make it the drowned king of the pier");
        await t.tap(words.getByRole("button", { name: "Suggest" }));
        await eventually(async () => (await words.getByRole("checkbox", { checked: true }).count()) === 3, { label: "three suggestions, ticked" });
        await t.tap(words.getByRole("checkbox", { name: /Weed hangs/ }));
        check((await words.getByRole("checkbox", { checked: true }).count()) === 2, "one of them can be refused");
        await eventually(async () => /Drowned King/.test(await part("adjust-panel").innerText()), { label: "the new name in the panel" });
        await untilStill(page);
        await t.shot("described");
        await clean(words, "described");
        await t.tap(part("adjust-apply"));
        const named = page.getByRole("textbox", { name: "Name", exact: true }).locator("visible=true").last();
        await eventually(async () => (await named.inputValue()) === "Drowned King", { label: "what was ticked on the block" });
        await page.unroute("**/api/capabilities**");
        await page.unroute("**/dm/describe-change");
      }

      // ---- a fight from a ready-made one, and fitted ----
      await t.open(`/workshop/${id}?system=encounters`);
      await eventually(() => button(/New encounter/).isVisible(), { timeoutMs: 30_000, label: "New encounter" });
      await t.tap(button(/New encounter/));
      const picker = await starter("Hungry pack", "fight");
      const roster = page.getByRole("textbox", { name: "Roster" }).locator("visible=true").last();
      check((await roster.inputValue()) === "wolf x3", `the roster is filled in (${await roster.inputValue()})`);
      await t.tap(picker.getByRole("button", { name: "Undo" }));
      await eventually(async () => (await roster.inputValue()) === "", { label: "the form as it was" });
      await starter("Hungry pack", "fight-again");
      await t.shot("fight-filled");
      const fights = async () => (await read(`${shop}/dm/encounter-templates`)).templates;
      check((await fights()).length === 0, "nothing is prepared until it is asked for");
      await t.tap(button("Prepare it"));
      await eventually(async () => (await fights()).length === 1, { label: "the fight prepared" });
      await t.tap(button(/^(More|Actions) for Hungry pack/));
      await t.tap(item("Fit to a party"));
      const fit = part("fit-fight");
      await eventually(() => fit.locator('[data-testid="fit-rows"]').isVisible(), { timeoutMs: 15_000, label: "the roster it would be" });
      const level = fit.getByRole("button", { name: "Raise Their level" });
      for (let press = 0; press < 5; press += 1) await t.tap(level);
      await eventually(async () => /x3/.test(await fit.innerText()) && !(await part("fit-keep").isDisabled()), { timeoutMs: 15_000, label: "a roster for the higher level" });
      await untilStill(page);
      await t.shot("fit");
      await clean(fit, "fit");
      await t.tap(part("fit-keep"));
      const copy = await eventually(async () => (await fights()).find((fight) => fight.name !== "Hungry pack") ?? null, { label: "the copy beside the first" });
      check(!copy.readout.unknownMonster, `every creature of the copy is known (${copy.readout.unknownMonster})`);
      for (const monster of (await read(bestiary)).monsters.filter((entry) => /wolf/i.test(entry.draft.name))) cleanup.push(`${bestiary}/${monster.id}?purge=1`);

      // ---- a person ----
      await t.open(`/workshop/${id}?system=cast`);
      await eventually(() => button(/Someone new/).isVisible(), { timeoutMs: 30_000, label: "Someone new" });
      await t.tap(button(/Someone new/));
      await starter("The tired guard", "person");
      await page.getByPlaceholder("Their name").locator("visible=true").last().fill("Odo");
      await untilStill(page);
      await t.shot("person-filled");
      await t.tap(button("Save them"));
      await eventually(async () => (await read(`${shop}/dm/npcs`)).npcs.some((npc) => npc.name === "Odo" && npc.role === "guard" && /shortcut/.test(npc.trait)), { label: "the person in the cast" });

      // ---- a table ----
      await t.open(`/workshop/${id}?system=tables`);
      await eventually(() => button(/New table/).isVisible(), { timeoutMs: 30_000, label: "New table" });
      await t.tap(button(/New table/));
      await starter("In their pockets", "table");
      await t.tap(button("Save table"));
      await eventually(async () => (await read(`${shop}/dm/roll-tables`)).tables.some((table) => table.name === "In their pockets" && table.entries.length === 8), { label: "the table saved" });

      // ---- a shop ----
      await t.open(`/workshop/${id}?system=lore`);
      const open = page.locator(`${root}[data-tour="market-open"]`).locator("visible=true").first();
      await eventually(() => open.isVisible(), { timeoutMs: 30_000, label: "Open a shop" });
      await t.tap(open);
      await starter("Salt and Sage", "shop");
      await eventually(() => page.getByText(/On its shelf: Healer's Kit/).locator("visible=true").first().isVisible(), { label: "the shelf before it opens" });
      await untilStill(page);
      await t.shot("shop-filled");
      await t.tap(button("Open it"));
      await eventually(async () => (await read(`${shop}/shops`)).shops.some((entry) => entry.name === "Salt and Sage" && entry.stock.length === 5), { label: "the shop open with its shelf" });
    } finally {
      for (const url of cleanup) await api.delete(url).catch(() => {});
      await api.delete(`${base}/api/workshops/${id}`).catch(() => {});
    }
  },
};
