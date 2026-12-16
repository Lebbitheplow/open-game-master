// A creature made one's own, on desktop and phone, on the website and in the
// app's screens: read in the Reference, "Make it yours" opens it in the
// Bestiary as a copy nobody has kept yet; Adjust shows its numbers before
// and after and changes nothing until Apply; what changed is listed and one
// change goes back by itself; kept and opened again, the copy still knows
// its original and its adjustments come off. An item read in the Reference
// opens in the Homebrew editor the same way.
import { axeViolations, check, eventually, untilStill } from "../lib.mjs";

export default {
  name: "make-it-yours",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, api, base } = t;
    await api.post(`${base}/api/profile/tours`, { data: { finished: ["bestiary", "homebrew", "world"].map((tool) => ({ id: `workshop-${tool}`, version: 2, how: "ended" })) } });
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Yours ${Date.now().toString(36)}`, description: "" } });
    check(made.ok(), "a workshop for the check");
    const id = (await made.json()).workshop.id;
    const bestiary = `${base}/api/campaigns/${id}/dm/bestiary`;
    const monsters = async () => (await (await api.get(bestiary)).json()).monsters;
    const before = new Set((await monsters()).map((monster) => monster.id));
    const kept = async () => (await monsters()).filter((monster) => !before.has(monster.id));
    const part = (testid) => page.locator(`${root}[data-testid="${testid}"], [role="dialog"] [data-testid="${testid}"]`).locator("visible=true").first();
    const button = (name) => page.getByRole("button", { name }).locator("visible=true").first();
    const hasPack = ((await (await api.get(`${base}/api/content/monsters?q=owlbear&limit=5`)).json()).results ?? []).some((row) => row.name === "Owlbear" && !String(row.slug).startsWith("homebrew:"));
    // A Make it yours link followed from a page already open, as a tap on
    // one is: t.open settles a page by pressing Escape at what greets it,
    // and that Escape closed the copy the link had just opened.
    const follow = async (route) => {
      await t.open(`/workshop/${id}?system=bestiary`);
      await page.evaluate(({ to, app }) => (app ? window.odmShell.navigation.push(to) : window.history.pushState(null, "", to)), { to: route, app: t.app });
    };
    const read = async (tab, query, name) => {
      await t.open("/reference");
      await t.tap(page.getByRole("button", { name: tab, exact: true }).or(page.getByRole("tab", { name: tab, exact: true })).or(page.getByRole("radio", { name: tab, exact: true })).locator("visible=true").first());
      await page.getByRole("textbox", { name: "Search" }).locator("visible=true").first().fill(query);
      const row = page.locator(`${root}button.plate-row`, { hasText: name }).locator("visible=true").first();
      await eventually(() => row.isVisible(), { timeoutMs: 20_000, label: `${name} in the Reference` });
      await t.tap(row);
      const offer = part("make-it-yours");
      await eventually(() => offer.isVisible(), { timeoutMs: 15_000, label: "Make it yours under the write-up" });
      await untilStill(page);
      await t.shot(`reference-${query}`);
      await t.tap(offer.locator("a"));
    };
    try {
      // ---- a creature ----
      if (hasPack) {
        await read("Monsters", "owlbear", "Owlbear");
      } else {
        const own = await api.post(bestiary, { data: { from: "cr", name: "Owlbear", cr: 3 } });
        const monster = (await own.json()).monster;
        before.add(monster.id);
        await follow(`/workshop/${id}?system=bestiary&copy=monster&slug=${encodeURIComponent(monster.slug)}&name=Owlbear`);
      }
      const bar = part("origin-bar");
      await eventually(() => bar.isVisible(), { timeoutMs: 30_000, label: "the copy open in the Bestiary" });
      check(/Owlbear/.test(await bar.innerText()), "the copy says what it was copied from");
      check(!(await t.url()).searchParams.get("copy"), "the address no longer asks for the copy");
      const name = page.getByRole("textbox", { name: "Name", exact: true }).locator("visible=true").last();
      check((await name.inputValue()) === "Owlbear Variant", `the copy has a name of its own (${await name.inputValue()})`);
      check((await kept()).length === 0, "nothing is on the shelf before it is kept");
      await untilStill(page);
      await t.shot("copy-open");

      // ---- Adjust ----
      await t.tap(part("adjust-open"));
      const panel = part("adjust-panel");
      await eventually(() => panel.isVisible(), { label: "the Adjust panel" });
      check(await part("adjust-apply").isDisabled(), "there is nothing to apply yet");
      await t.tap(part("adjust-tougher"));
      await t.tap(part("adjust-tougher"));
      await t.tap(panel.getByRole("radio", { name: "Elite" }));
      await t.tap(panel.getByRole("button", { name: "Theme" }));
      await t.tap(page.getByRole("menuitemradio", { name: /Undead/ }).or(page.getByRole("menuitem", { name: /Undead/ })).first());
      await eventually(async () => /Undead Fortitude/.test(await panel.innerText()), { label: "the trait the theme brings" });
      const preview = (await part("adjust-preview").innerText()).replace(/\s+/g, " ");
      check(/Challenge 3 5/i.test(preview), `the preview shows the rating before and after (${preview})`);
      check((await part("was-maxHp").count()) === 0, "nothing on the block moved before Apply");
      await untilStill(page);
      await t.shot("adjust");
      await panel.evaluate((node) => node.setAttribute("data-axe-scope", "adjust"));
      for (const theme of ["light", "dark"]) {
        await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
        await untilStill(page);
        const found = await axeViolations(page, '[data-axe-scope="adjust"]');
        check(found.length === 0, `axe on the Adjust panel by ${theme === "dark" ? "night" : "day"}: ${found.map((entry) => `${entry.id} (${entry.impact})`).join(", ")}`);
        if (theme === "light") await t.shot("adjust-day");
      }
      if (t.viewport === "phone") {
        const small = await panel.evaluate((node) => [...node.querySelectorAll("button")].filter((entry) => entry.getBoundingClientRect().height > 0 && entry.getBoundingClientRect().height < 40).map((entry) => entry.textContent));
        check(small.length === 0, `every button in the panel is finger-sized (${small.join(", ")})`);
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        check(over <= 1, `the page does not scroll sideways (${over}px)`);
      }
      await t.tap(part("adjust-apply"));

      // ---- what changed, and one of it back ----
      await eventually(() => part("was-maxHp").isVisible(), { label: "the old hit points beside the new" });
      await t.tap(part("changes-open"));
      const list = part("changes-list");
      await eventually(() => list.isVisible(), { label: "what changed" });
      const told = await list.innerText();
      check(/Undead Fortitude/.test(told) && /Hit points/i.test(told), "the list names the trait and the hit points");
      await untilStill(page);
      await t.shot("changes");
      await t.tap(part("was-maxHp"));
      await eventually(async () => (await part("was-maxHp").count()) === 0, { label: "the hit points put back" });

      // ---- kept, and opened again ----
      await t.tap(button("Keep it"));
      const [monster] = await eventually(async () => {
        const rows = await kept();
        return rows.length ? rows : null;
      }, { label: "the copy on the shelf" });
      check(monster.draft.stats.cr === 5 && monster.draft.stats.type === "undead", `the kept block is the adjusted one (CR ${monster.draft.stats.cr}, ${monster.draft.stats.type})`);
      check(monster.draft.stats.maxHp === monster.origin.stats.maxHp, "with the hit points that were put back");
      check(monster.adjust.role === "elite" && monster.adjust.cr === 5, "and its adjustments beside it");
      await t.open(`/workshop/${id}?system=bestiary&open=${monster.id}`);
      const row = page.locator(`${root}li button`, { hasText: "Owlbear Variant" }).locator("visible=true").first();
      if (!(await part("origin-bar").isVisible().catch(() => false))) {
        await eventually(() => row.isVisible(), { timeoutMs: 20_000, label: "the copy's row" });
        await t.tap(row);
      }
      await eventually(() => part("adjust-open").isVisible(), { timeoutMs: 20_000, label: "the kept copy open" });
      await t.tap(part("adjust-open"));
      check((await part("adjust-panel").getByRole("radio", { name: "Elite" }).getAttribute("aria-checked")) === "true", "Adjust remembers what was picked");
      await t.tap(part("adjust-panel").getByRole("button", { name: "Clear these" }));
      await t.tap(part("adjust-apply"));
      await eventually(async () => /Nothing changed from it yet/.test(await part("origin-bar").innerText()), { label: "the creature as it was copied" });

      // ---- a creature that cannot be found says so ----
      await t.open(`/workshop/${id}?system=bestiary&copy=monster&slug=no-such-creature&name=Nothing`);
      await eventually(() => page.getByText("That monster is not in the content pack.").locator("visible=true").first().isVisible(), { timeoutMs: 20_000, label: "the reason no copy opened" });

      // ---- a second copy, under a name not taken ----
      if (hasPack) {
        await read("Monsters", "owlbear", "Owlbear");
        const again = page.getByRole("textbox", { name: "Name", exact: true }).locator("visible=true").last();
        await eventually(async () => (await again.inputValue().catch(() => "")) === "Owlbear Variant 2", { timeoutMs: 30_000, label: "a second copy under a name of its own" });
      }

      // ---- an item, the same way ----
      // Without the pack the Reference lists no items; the workshop's
      // catalog still has the bundled book's, so the link is opened as the
      // Reference would write it.
      if (hasPack) await read("Items", "longsword", "Longsword");
      else await follow(`/workshop/${id}?system=homebrew&copy=item&slug=longsword&name=Longsword`);
      const item = page.getByRole("dialog").getByRole("textbox", { name: "Name", exact: true }).locator("visible=true").first();
      await eventually(async () => (await item.inputValue().catch(() => "")) === "Longsword Variant", { timeoutMs: 30_000, label: "the item's copy in its editor" });
      check((await page.getByTestId("copy-source").locator("visible=true").first().innerText()).includes("Longsword"), "and it says what it was copied from");
    } finally {
      for (const monster of await kept().catch(() => [])) await api.delete(`${bestiary}/${monster.id}?purge=1`).catch(() => {});
      await api.delete(`${base}/api/workshops/${id}`).catch(() => {});
    }
  },
};
